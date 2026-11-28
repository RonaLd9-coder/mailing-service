import { UnrecoverableError, Worker, type Job } from 'bullmq';
import type Redis from 'ioredis';
import { logger } from '../config/logger';
import type { InvitationStore } from '../repositories/contracts';
import type { MailDispatcher } from '../services/MailDispatcher';
import type { MessageDeliveryService } from '../services/MessageDeliveryService';
import { buildInvitationEmail } from '../services/mailTemplates';
import { sha256Hex } from '../utils/tokens';
import { escapeHtml } from '../utils/html';
import { EMAIL_QUEUE_NAME, INVITATION_JOB, MESSAGE_JOB, NOTIFICATION_JOB, invitationJobSchema, messageJobSchema, notificationJobSchema } from './emailJobs';

export interface EmailJobProcessorConfig {
  appUrl: string;
  validityDays: number;
}

export interface EmailJobData {
  name: string;
  data: unknown;
}

/** Logique de traitement des jobs, indépendante de BullMQ pour pouvoir être testée directement. */
export class EmailJobProcessor {
  constructor(
    private readonly invitations: Pick<InvitationStore, 'findById'>,
    private readonly dispatcher: Pick<MailDispatcher, 'sendSystemMail'>,
    private readonly config: EmailJobProcessorConfig,
    private readonly delivery: Pick<MessageDeliveryService, 'deliver' | 'handleFinalFailure'>,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /**
   * Une erreur ordinaire provoque une nouvelle tentative (3 au maximum, délai croissant).
   * UnrecoverableError arrête les tentatives : inutile de rejouer un job mal formé.
   */
  async process(job: EmailJobData): Promise<void> {
    switch (job.name) {
      case INVITATION_JOB:
        await this.sendInvitation(job.data);
        return;
      case MESSAGE_JOB:
        await this.deliverMessage(job.data);
        return;
      case NOTIFICATION_JOB:
        await this.sendNotification(job.data);
        return;
      default:
        throw new UnrecoverableError(`Type de job d'e-mail inconnu : ${job.name}`);
    }
  }

  private async sendNotification(data: unknown): Promise<void> {
    const parsed = notificationJobSchema.safeParse(data);
    if (!parsed.success) throw new UnrecoverableError('Données du job de notification invalides');
    await this.dispatcher.sendSystemMail(parsed.data.to, parsed.data.title, `<p>${escapeHtml(parsed.data.body)}</p>`, parsed.data.body);
  }

  private async deliverMessage(data: unknown): Promise<void> {
    const parsed = messageJobSchema.safeParse(data);
    if (!parsed.success) {
      throw new UnrecoverableError('Données du job de message invalides');
    }
    await this.delivery.deliver(parsed.data.messageId);
  }

  /** Appelé quand la file abandonne un job : seul le job de message a une suite (message FAILED, quota restitué). */
  async handleFinalFailure(job: { name: string; data: unknown }): Promise<void> {
    if (job.name !== MESSAGE_JOB) {
      return;
    }
    const parsed = messageJobSchema.safeParse(job.data);
    if (parsed.success) {
      await this.delivery.handleFinalFailure(parsed.data.messageId);
    }
  }

  private async sendInvitation(data: unknown): Promise<void> {
    const parsed = invitationJobSchema.safeParse(data);
    if (!parsed.success) {
      throw new UnrecoverableError("Données du job d'invitation invalides");
    }
    const { invitationId, token } = parsed.data;

    const invitation = await this.invitations.findById(invitationId);
    // Le lien a pu être utilisé, expirer ou être remplacé par une invitation plus récente avant l'envoi.
    const stillUsable =
      invitation !== null &&
      invitation.usedAt === null &&
      invitation.expiresAt > this.clock() &&
      invitation.user.status !== 'DISABLED' &&
      invitation.tokenHash === sha256Hex(token);
    if (!invitation || !stillUsable) {
      logger.info('Invitation ignorée : lien déjà utilisé, expiré ou remplacé', { invitationId });
      return;
    }

    const email = buildInvitationEmail({
      firstName: invitation.user.firstName,
      activationUrl: `${this.config.appUrl}/activate/${token}`,
      validityDays: this.config.validityDays,
    });
    await this.dispatcher.sendSystemMail(invitation.user.email, email.subject, email.html, email.text);
    logger.info('Invitation envoyée', { invitationId });
  }
}

/** Un job est définitivement abandonné quand ses tentatives sont épuisées ou que l'erreur interdit de réessayer. */
export function isFinalFailure(job: Pick<Job, 'attemptsMade' | 'opts'>, error: Error): boolean {
  return error instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
}

/** Démarre l'écoute de la file (processus « worker », séparé du serveur HTTP). */
export function startEmailWorker(connection: Redis, processor: EmailJobProcessor): Worker {
  const worker = new Worker(EMAIL_QUEUE_NAME, (job) => processor.process({ name: job.name, data: job.data }), {
    connection,
    concurrency: 5,
  });

  worker.on('failed', (job, error) => {
    if (job && isFinalFailure(job, error)) {
      processor
        .handleFinalFailure({ name: job.name, data: job.data })
        .catch((cause: unknown) =>
          logger.error("Échec du traitement d'un job définitivement abandonné", {
            jobId: job.id,
            error: cause instanceof Error ? cause.message : String(cause),
          }),
        );
    }
    // Jamais le contenu du job (il contient le jeton d'invitation).
    logger.error("Échec d'un job d'e-mail", {
      jobId: job?.id,
      jobName: job?.name,
      attemptsMade: job?.attemptsMade,
      error: error.message,
    });
  });
  worker.on('error', (error) => logger.error('Erreur du worker d\'e-mails', { error: error.message }));

  return worker;
}
