import type { Prisma } from '@prisma/client';
import { AppError } from '../utils/errors';
import type { AttachmentRecord, AttachmentStore, NewAttachment } from './contracts';
import { prisma } from './prismaClient';

const attachmentSelect = {
  id: true,
  messageId: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  storagePath: true,
  createdAt: true,
} satisfies Prisma.AttachmentSelect;

export class AttachmentRepository implements AttachmentStore {
  async addToDraft(args: {
    messageId: string;
    senderId: string;
    files: NewAttachment[];
    maxTotalBytes: number;
  }): Promise<AttachmentRecord[] | null> {
    return prisma.$transaction(async (tx) => {
      // Verrou sur la ligne du message : deux envois simultanés se placent l'un derrière l'autre,
      // et un envoi du brouillon en cours (qui change son statut) est lui aussi sérialisé.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Message"
        WHERE "id" = ${args.messageId}::uuid AND "senderId" = ${args.senderId}::uuid AND "status" = 'DRAFT'
        FOR UPDATE`;
      if (locked.length === 0) {
        return null;
      }
      const current = await tx.attachment.aggregate({
        where: { messageId: args.messageId },
        _sum: { sizeBytes: true },
      });
      const added = args.files.reduce((sum, file) => sum + file.sizeBytes, 0);
      if ((current._sum.sizeBytes ?? 0) + added > args.maxTotalBytes) {
        throw new AppError(413, 'ATTACHMENTS_TOTAL_TOO_LARGE', 'Les pièces jointes dépassent 20 Mo au total pour ce message.');
      }
      await tx.attachment.createMany({
        data: args.files.map((file) => ({ ...file, messageId: args.messageId })),
      });
      return tx.attachment.findMany({
        where: { id: { in: args.files.map((file) => file.id) } },
        select: attachmentSelect,
        orderBy: { createdAt: 'asc' },
      });
    });
  }

  async list(messageId: string): Promise<AttachmentRecord[]> {
    return prisma.attachment.findMany({
      where: { messageId },
      select: attachmentSelect,
      orderBy: [{ createdAt: 'asc' }, { fileName: 'asc' }],
    });
  }

  async getById(messageId: string, attachmentId: string): Promise<AttachmentRecord | null> {
    return prisma.attachment.findFirst({ where: { id: attachmentId, messageId }, select: attachmentSelect });
  }

  async removeFromDraft(args: {
    messageId: string;
    attachmentId: string;
    senderId: string;
  }): Promise<AttachmentRecord | null> {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Message"
        WHERE "id" = ${args.messageId}::uuid AND "senderId" = ${args.senderId}::uuid AND "status" = 'DRAFT'
        FOR UPDATE`;
      if (locked.length === 0) {
        return null;
      }
      const attachment = await tx.attachment.findFirst({
        where: { id: args.attachmentId, messageId: args.messageId },
        select: attachmentSelect,
      });
      if (!attachment) {
        return null;
      }
      await tx.attachment.delete({ where: { id: attachment.id } });
      return attachment;
    });
  }
}
