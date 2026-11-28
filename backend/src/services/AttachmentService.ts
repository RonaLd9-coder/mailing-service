import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { logger } from '../config/logger';
import { checkAttachment, MAX_MESSAGE_ATTACHMENTS_BYTES } from '../domain/attachments';
import type { AttachmentRecord, AttachmentStore, MessageStore } from '../repositories/contracts';
import type { FileStorage } from '../storage/FileStorage';
import { AppError, ConflictError, NotFoundError } from '../utils/errors';
import type { PublicUser } from './AuthService';

export interface UploadedFile {
  originalName: string;
  declaredMimeType: string;
  buffer: Buffer;
}

export interface AttachmentView {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface AttachmentDownload {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  stream: Readable;
}

function toView(record: AttachmentRecord): AttachmentView {
  return { id: record.id, fileName: record.fileName, mimeType: record.mimeType, sizeBytes: record.sizeBytes };
}

/** Pièces jointes (RG14). Elles se téléversent sur un brouillon ; l'envoi du brouillon les emporte avec lui. */
export class AttachmentService {
  constructor(
    private readonly messages: Pick<MessageStore, 'getById' | 'findCopy'>,
    private readonly attachments: AttachmentStore,
    private readonly storage: FileStorage,
  ) {}

  async upload(actor: PublicUser, messageId: string, files: UploadedFile[]): Promise<AttachmentView[]> {
    await this.requireOwnDraft(actor, messageId);
    if (files.length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Aucun fichier reçu.', [{ path: 'files', message: 'Choisissez au moins un fichier.' }]);
    }

    // Contrôles de chaque fichier avant d'écrire quoi que ce soit.
    const checked = files.map((file) => ({ file, info: checkAttachment(file) }));
    const batchBytes = checked.reduce((sum, entry) => sum + entry.info.sizeBytes, 0);
    if (batchBytes > MAX_MESSAGE_ATTACHMENTS_BYTES) {
      throw new AppError(413, 'ATTACHMENTS_TOTAL_TOO_LARGE', 'Les pièces jointes dépassent 20 Mo au total pour ce message.');
    }

    const prepared = checked.map(({ file, info }) => {
      const id = randomUUID();
      // Sur le disque : jamais le nom donné par l'utilisateur (aucun risque de chemin, de doublon ni de caractère étrange).
      return { id, buffer: file.buffer, ...info, storagePath: `${messageId}/${id}` };
    });

    const written: string[] = [];
    try {
      for (const entry of prepared) {
        await this.storage.save(entry.storagePath, entry.buffer);
        written.push(entry.storagePath);
      }
      const records = await this.attachments.addToDraft({
        messageId,
        senderId: actor.id,
        files: prepared.map(({ id, fileName, mimeType, sizeBytes, storagePath }) => ({ id, fileName, mimeType, sizeBytes, storagePath })),
        maxTotalBytes: MAX_MESSAGE_ATTACHMENTS_BYTES,
      });
      if (!records) {
        // Le brouillon a été envoyé ou supprimé entre-temps.
        throw this.notEditable();
      }
      return records.map(toView);
    } catch (error) {
      await Promise.all(written.map((path) => this.removeQuietly(path)));
      throw error;
    }
  }

  async remove(actor: PublicUser, messageId: string, attachmentId: string): Promise<void> {
    await this.requireOwnDraft(actor, messageId);
    const removed = await this.attachments.removeFromDraft({ messageId, attachmentId, senderId: actor.id });
    if (!removed) {
      throw new NotFoundError('Pièce jointe introuvable');
    }
    await this.removeQuietly(removed.storagePath);
  }

  /** Pièces jointes d'un message (pour l'affichage et pour les copies e-mail). */
  async list(messageId: string): Promise<AttachmentView[]> {
    return (await this.attachments.list(messageId)).map(toView);
  }

  /**
   * Téléchargement réservé à l'auteur (brouillon) ou à un participant qui possède une copie du message,
   * y compris un destinataire en copie cachée. Toute autre personne reçoit « introuvable ».
   */
  async download(actor: PublicUser, messageId: string, attachmentId: string): Promise<AttachmentDownload> {
    const message = await this.messages.getById(messageId);
    if (!message) {
      throw new NotFoundError('Pièce jointe introuvable');
    }
    const allowed =
      message.status === 'DRAFT'
        ? message.senderId === actor.id
        : ((await this.messages.findCopy(actor.id, messageId)) !== null || (actor.roles.includes('ADMIN') && message.status === 'PENDING_VALIDATION'));
    const record = allowed ? await this.attachments.getById(messageId, attachmentId) : null;
    if (!record) {
      throw new NotFoundError('Pièce jointe introuvable');
    }
    const { stream, sizeBytes } = await this.storage.open(record.storagePath);
    return { fileName: record.fileName, mimeType: record.mimeType, sizeBytes, stream };
  }

  /** Supprime tous les fichiers d'un message (brouillon supprimé, message purgé). */
  async purgeFiles(messageId: string): Promise<void> {
    try {
      await this.storage.removeDirectory(messageId);
    } catch (error) {
      logger.error('Impossible de supprimer les pièces jointes d\'un message', {
        messageId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async requireOwnDraft(actor: PublicUser, messageId: string): Promise<void> {
    const message = await this.messages.getById(messageId);
    if (!message || message.senderId !== actor.id) {
      throw new NotFoundError('Brouillon introuvable');
    }
    if (message.status !== 'DRAFT') {
      throw this.notEditable();
    }
  }

  private notEditable(): ConflictError {
    return new ConflictError('MESSAGE_NOT_EDITABLE', "Ce message n'est plus un brouillon : ses pièces jointes ne peuvent plus être modifiées.");
  }

  private async removeQuietly(path: string): Promise<void> {
    try {
      await this.storage.remove(path);
    } catch (error) {
      logger.error('Impossible de supprimer un fichier de pièce jointe', {
        path,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
