import type { Prisma } from '@prisma/client';
import type { FolderRecord, FolderStore, MailboxItemRecord } from './contracts';
import { prisma } from './prismaClient';
import { ConflictError } from '../utils/errors';

const select = { id: true, name: true, _count: { select: { entries: { where: { trashedAt: null, box: { in: ['INBOX', 'SENT'] } } } } } } satisfies Prisma.FolderSelect;
type Row = Prisma.FolderGetPayload<{ select: typeof select }>;
const dto = (row: Row): FolderRecord => ({ id: row.id, name: row.name, messageCount: row._count.entries });

export class FolderRepository implements FolderStore {
  async list(userId: string): Promise<FolderRecord[]> {
    const rows = await prisma.folder.findMany({ where: { userId }, select, orderBy: { name: 'asc' } });
    return rows.map(dto);
  }
  async create(userId: string, name: string): Promise<FolderRecord> {
    const duplicate = await prisma.folder.findFirst({ where: { userId, name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
    if (duplicate) throw new ConflictError('FOLDER_EXISTS', 'Un dossier portant ce nom existe déjà.');
    const row = await prisma.folder.create({ data: { userId, name }, select });
    return dto(row);
  }
  async rename(userId: string, id: string, name: string): Promise<FolderRecord | null> {
    const current = await prisma.folder.findFirst({ where: { id, userId }, select: { id: true } });
    if (!current) return null;
    const duplicate = await prisma.folder.findFirst({ where: { userId, id: { not: id }, name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
    if (duplicate) throw new ConflictError('FOLDER_EXISTS', 'Un dossier portant ce nom existe déjà.');
    const row = await prisma.folder.update({ where: { id }, data: { name }, select });
    return dto(row);
  }
  async deleteEmpty(userId: string, id: string): Promise<'deleted' | 'not_found' | 'not_empty'> {
    return prisma.$transaction(async tx => {
      const folder = await tx.folder.findFirst({ where: { id, userId }, select: { id: true } });
      if (!folder) return 'not_found';
      const count = await tx.mailboxEntry.count({ where: { folderId: id, trashedAt: null, box: { in: ['INBOX', 'SENT'] } } });
      if (count > 0) return 'not_empty';
      await tx.folder.delete({ where: { id } });
      return 'deleted';
    });
  }
  async listMessages(userId: string, folderId: string, skip: number, take: number): Promise<{ items: MailboxItemRecord[]; total: number } | null> {
    const folder = await prisma.folder.findFirst({ where: { id: folderId, userId }, select: { id: true } });
    if (!folder) return null;
    const where: Prisma.MailboxEntryWhereInput = { userId, folderId, trashedAt: null, box: { in: ['INBOX', 'SENT'] }, message: { status: { in: ['SENDING', 'SENT', 'FAILED'] } } };
    const [rows, total] = await prisma.$transaction([
      prisma.mailboxEntry.findMany({ where, skip, take, orderBy: { createdAt: 'desc' }, select: {
        readAt: true, isStarred: true,
        message: { select: { id: true, conversationId: true, senderId: true, parentMessageId: true, subject: true, bodyHtml: true, bodyText: true, status: true, draftTargets: true, createdAt: true, updatedAt: true, sentAt: true,
          sender: { select: { id: true, firstName: true, lastName: true } },
          recipients: { select: { recipientId: true, type: true, viaTagId: true, recipient: { select: { firstName: true, lastName: true } } } },
        } },
      } }), prisma.mailboxEntry.count({ where }),
    ]);
    return { items: rows.map(row => ({ message: { ...row.message }, sender: row.message.sender, recipients: row.message.recipients.map(r => ({ userId: r.recipientId, firstName: r.recipient.firstName, lastName: r.recipient.lastName, type: r.type, viaTagId: r.viaTagId })), readAt: row.readAt, isStarred: row.isStarred })), total };
  }
}
