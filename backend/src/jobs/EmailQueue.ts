import { Queue } from 'bullmq';
import type Redis from 'ioredis';
import type { MessageRequeuer } from '../services/MessageDeliveryRecovery';
import {
  EMAIL_QUEUE_NAME,
  INVITATION_JOB,
  MESSAGE_JOB,
  emailJobOptions,
  type EmailJobPublisher,
  type InvitationJobPayload,
  type MessageJobPayload,
  NOTIFICATION_JOB,
  type NotificationJobPayload,
} from './emailJobs';

export interface EmailQueueOptions {
  backoffDelayMs?: number;
}

/** Côté API : dépose les jobs d'e-mail dans Redis. L'envoi lui-même est fait par le worker. */
export class EmailQueue implements EmailJobPublisher, MessageRequeuer {
  private readonly queue: Queue;

  constructor(connection: Redis, options: EmailQueueOptions = {}) {
    this.queue = new Queue(EMAIL_QUEUE_NAME, {
      connection,
      defaultJobOptions: emailJobOptions(options.backoffDelayMs),
    });
  }

  async enqueueInvitation(payload: InvitationJobPayload): Promise<void> {
    // Un identifiant déterministe évite d'envoyer deux fois la même invitation.
    await this.queue.add(INVITATION_JOB, payload, { jobId: `invitation-${payload.invitationId}` });
  }

  async enqueueMessage(payload: MessageJobPayload): Promise<void> {
    await this.queue.add(MESSAGE_JOB, payload, { jobId: `message-${payload.messageId}` });
  }

  async enqueueNotification(payload: NotificationJobPayload): Promise<void> {
    await this.queue.add(NOTIFICATION_JOB, payload, { jobId: `notification-${payload.notificationId}` });
  }

  /**
   * Reprise d'un message bloqué. Un job terminé ou définitivement échoué garde son identifiant dans Redis et
   * empêcherait d'en créer un nouveau : on le retire d'abord. Un job encore en attente, actif ou différé
   * (nouvelle tentative programmée) est laissé en place, pour ne jamais envoyer deux fois.
   */
  async requeueMessage(messageId: string): Promise<boolean> {
    const jobId = `message-${messageId}`;
    const existing = await this.queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state !== 'failed' && state !== 'completed') {
        return false;
      }
      await existing.remove();
    }
    await this.queue.add(MESSAGE_JOB, { messageId }, { jobId });
    return true;
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}
