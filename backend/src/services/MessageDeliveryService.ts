import type { Readable } from 'node:stream';
import { logger } from '../config/logger';
import type { AttachmentStore, DeliveryRecipient, DeliveryStore } from '../repositories/contracts';
import type { FileStorage } from '../storage/FileStorage';
import { normalizeSubject } from '../utils/sanitize';
import type { MailAttachment, MailDispatcher } from './MailDispatcher';
import { buildMessageCopyEmail } from './mailTemplates';
import type { NotificationService } from './NotificationService';

export interface MessageDeliveryConfig {
  appUrl: string;
}

/** Branché aux modules 14 à 19 : restitution du quota (RG28) et notification SEND_FAILED à l'expéditeur. */
export type DeliveryFailureHook = (messageId: string) => Promise<void>;

/** Au moins une copie n'a pas pu partir : le job doit être rejoué (seuls les destinataires restants seront retentés). */
export class DeliveryIncompleteError extends Error {
  constructor(
    public readonly messageId: string,
    public readonly failedCount: number,
  ) {
    super(`${failedCount} copie(s) e-mail non envoyée(s) pour le message ${messageId}`);
    this.name = 'DeliveryIncompleteError';
  }
}

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  return Buffer.concat(chunks);
}

/** Nom affiché dans les en-têtes : une seule ligne, sans caractère de contrôle. */
function displayName(person: { firstName: string; lastName: string }): string {
  return normalizeSubject(`${person.firstName} ${person.lastName}`);
}

/**
 * UC25, RG15 : envoie à chaque destinataire sa propre copie e-mail (jamais une copie commune : un destinataire
 * en copie cachée n'apparaît donc dans aucun en-tête). Indépendant de BullMQ pour pouvoir être testé directement.
 */
export class MessageDeliveryService {
  constructor(
    private readonly deliveries: DeliveryStore,
    private readonly attachments: Pick<AttachmentStore, 'list'>,
    private readonly storage: Pick<FileStorage, 'open'>,
    private readonly dispatcher: Pick<MailDispatcher, 'sendCopy'>,
    private readonly config: MessageDeliveryConfig,
    private readonly onFinalFailure: DeliveryFailureHook = async () => {},
    private readonly clock: () => Date = () => new Date(),
    private readonly notifications?: NotificationService,
  ) {}

  /**
   * Idempotent : ne traite que les destinataires encore PENDING, donc un job rejoué ou doublé n'envoie pas deux fois
   * la même copie (hors panne exactement entre l'envoi SMTP et son enregistrement).
   * Lève DeliveryIncompleteError si une copie échoue, pour déclencher la nouvelle tentative de la file.
   */
  async deliver(messageId: string): Promise<void> {
    const message = await this.deliveries.loadForDelivery(messageId);
    if (!message || message.status !== 'SENDING') {
      logger.info('Message ignoré : introuvable ou plus en cours d\'envoi', { messageId });
      return;
    }

    const pending = message.recipients.filter((recipient) => recipient.emailStatus === 'PENDING');
    if (pending.length > 0) {
      const files = await this.loadAttachments(messageId);
      const visible = (type: DeliveryRecipient['type']) =>
        message.recipients.filter((recipient) => recipient.type === type).map(displayName);
      const content = buildMessageCopyEmail({
        senderName: displayName(message.sender),
        subject: message.subject,
        bodyHtml: message.bodyHtml,
        bodyText: message.bodyText,
        toNames: visible('TO'),
        ccNames: visible('CC'),
        appUrl: this.config.appUrl,
        attachmentNames: files.map((file) => file.filename),
      });

      let failed = 0;
      for (const recipient of pending) {
        try {
          await this.dispatcher.sendCopy({
            fromName: `${displayName(message.sender)} (via le service)`,
            replyTo: { name: displayName(message.sender), address: message.sender.email },
            to: { name: displayName(recipient), address: recipient.email },
            subject: content.subject,
            html: content.html,
            text: content.text,
            attachments: files,
            headers: { 'X-Mailing-Message-Id': message.id },
          });
          await this.deliveries.markRecipientSent(recipient.rowId, this.clock());
        } catch (error) {
          failed += 1;
          const reason = error instanceof Error ? error.message : String(error);
          await this.deliveries.recordRecipientFailure(recipient.rowId, reason);
          logger.error("Échec de l'envoi d'une copie e-mail", { messageId, recipientRowId: recipient.rowId, error: reason });
        }
      }
      if (failed > 0) {
        throw new DeliveryIncompleteError(messageId, failed);
      }
    }

    if (await this.deliveries.completeIfAllSent(messageId)) {
      logger.info('Message acheminé : toutes les copies e-mail sont parties', { messageId });
      await Promise.all(message.recipients.map((recipient) => this.notifications?.notify(recipient.userId, 'MESSAGE_RECEIVED', 'Nouveau message', `Vous avez reçu un nouveau message : ${message.subject || '(Sans objet)'}.`, { messageId }, { email: false })));
    }
  }

  /**
   * Appelé quand la file abandonne (tentatives épuisées). RG28 : le message passe à FAILED, ce qui restitue le quota.
   * Sans effet si le message n'est plus en SENDING (appel en double).
   */
  async handleFinalFailure(messageId: string): Promise<void> {
    if (!(await this.deliveries.failMessage(messageId))) {
      return;
    }
    logger.error("Message en échec définitif : les copies e-mail n'ont pas toutes pu partir", { messageId });
    try {
      await this.onFinalFailure(messageId);
    } catch (error) {
      logger.error("Échec du traitement qui suit un message en échec", {
        messageId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Les fichiers sont lus une fois pour tous les destinataires. Un fichier manquant fait échouer l'envoi : jamais de message amputé. */
  private async loadAttachments(messageId: string): Promise<MailAttachment[]> {
    const records = await this.attachments.list(messageId);
    const files: MailAttachment[] = [];
    for (const record of records) {
      const { stream } = await this.storage.open(record.storagePath);
      files.push({ filename: record.fileName, content: await readAll(stream), contentType: record.mimeType });
    }
    return files;
  }
}
