import { Prisma } from '@prisma/client';
import type { DraftContent, MailboxListFilter, MailboxItemRecord, MessageRecord, MessageStore, SendContent, StoredRecipient } from './contracts';
import { prisma } from './prismaClient';
import { ConflictError } from '../utils/errors';
import { VALIDATION_TTL_MS } from '../domain/validation';

const messageSelect = {
  id: true,
  conversationId: true,
  senderId: true,
  parentMessageId: true,
  subject: true,
  bodyHtml: true,
  bodyText: true,
  status: true,
  draftTargets: true,
  createdAt: true,
  updatedAt: true,
  sentAt: true,
} satisfies Prisma.MessageSelect;

type MessageRow = Prisma.MessageGetPayload<{ select: typeof messageSelect }>;

function toRecord(row: MessageRow): MessageRecord {
  return { ...row };
}

function notEditable(): ConflictError {
  return new ConflictError('MESSAGE_NOT_EDITABLE', "Ce message n'est plus un brouillon : il ne peut plus être modifié.");
}

export class MessageRepository implements MessageStore {
  async createDraft(args: {
    senderId: string;
    parentMessageId: string | null;
    content: DraftContent;
  }): Promise<MessageRecord> {
    return prisma.$transaction(async (tx) => {
      let conversationId: string;
      if (args.parentMessageId) {
        const parent = await tx.message.findUniqueOrThrow({
          where: { id: args.parentMessageId },
          select: { conversationId: true },
        });
        conversationId = parent.conversationId;
      } else {
        conversationId = (await tx.conversation.create({ data: { subject: args.content.subject }, select: { id: true } })).id;
      }
      const row = await tx.message.create({
        data: {
          conversationId,
          senderId: args.senderId,
          parentMessageId: args.parentMessageId,
          subject: args.content.subject,
          bodyHtml: args.content.bodyHtml,
          bodyText: args.content.bodyText,
          status: 'DRAFT',
          draftTargets: args.content.targets as unknown as Prisma.InputJsonValue,
        },
        select: messageSelect,
      });
      await tx.mailboxEntry.create({ data: { userId: args.senderId, messageId: row.id, box: 'DRAFTS' } });
      return toRecord(row);
    });
  }

  async getById(id: string): Promise<MessageRecord | null> {
    const row = await prisma.message.findUnique({ where: { id }, select: messageSelect });
    return row ? toRecord(row) : null;
  }

  async updateDraft(id: string, senderId: string, content: DraftContent): Promise<MessageRecord | null> {
    const result = await prisma.message.updateMany({
      where: { id, senderId, status: 'DRAFT' },
      data: {
        subject: content.subject,
        bodyHtml: content.bodyHtml,
        bodyText: content.bodyText,
        draftTargets: content.targets as unknown as Prisma.InputJsonValue,
      },
    });
    if (result.count !== 1) {
      return null;
    }
    return this.getById(id);
  }

  async deleteDraft(id: string, senderId: string): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const draft = await tx.message.findFirst({
        where: { id, senderId, status: 'DRAFT' },
        select: { conversationId: true },
      });
      if (!draft) {
        return false;
      }
      // Les copies de boîte partent avec le message (suppression en cascade).
      const deleted = await tx.message.deleteMany({ where: { id, senderId, status: 'DRAFT' } });
      if (deleted.count !== 1) {
        return false;
      }
      const remaining = await tx.message.count({ where: { conversationId: draft.conversationId } });
      if (remaining === 0) {
        await tx.conversation.delete({ where: { id: draft.conversationId } });
      }
      return true;
    });
  }

  async send(args: {
    draftId: string | null;
    senderId: string;
    parentMessageId: string | null;
    content: SendContent;
    now: Date;
    initialStatus?: 'SENDING' | 'PENDING_VALIDATION' | 'REJECTED';
    autoFilterReasons?: unknown[];
    isAnnouncement?: boolean;
  }): Promise<MessageRecord> {
    const { content, now, senderId } = args;
    return prisma.$transaction(async (tx) => {
      const messageFields = {
        subject: content.subject,
        bodyHtml: content.bodyHtml,
        bodyText: content.bodyText,
        contentHash: content.contentHash,
        status: (args.initialStatus ?? 'SENDING') as 'SENDING' | 'PENDING_VALIDATION' | 'REJECTED',
        sentAt: args.initialStatus === 'PENDING_VALIDATION' || args.initialStatus === 'REJECTED' ? null : now,
        draftTargets: Prisma.DbNull,
        isAnnouncement: args.isAnnouncement ?? false,
      };

      let messageId: string;
      let conversationId: string;

      if (args.draftId) {
        // Le « updateMany sous condition » empêche un double envoi simultané du même brouillon.
        const claimed = await tx.message.updateMany({
          where: { id: args.draftId, senderId, status: 'DRAFT' },
          data: messageFields,
        });
        if (claimed.count !== 1) {
          throw notEditable();
        }
        const draft = await tx.message.findUniqueOrThrow({
          where: { id: args.draftId },
          select: { id: true, conversationId: true },
        });
        messageId = draft.id;
        conversationId = draft.conversationId;
      } else {
        if (args.parentMessageId) {
          const parent = await tx.message.findUniqueOrThrow({
            where: { id: args.parentMessageId },
            select: { conversationId: true },
          });
          conversationId = parent.conversationId;
        } else {
          conversationId = (await tx.conversation.create({ data: { subject: content.subject }, select: { id: true } })).id;
        }
        const created = await tx.message.create({
          data: { ...messageFields, conversationId, senderId, parentMessageId: args.parentMessageId },
          select: { id: true },
        });
        messageId = created.id;
      }

      if (!args.parentMessageId) {
        // Un nouveau fil prend l'objet définitif du message (le brouillon pouvait en avoir un autre).
        await tx.conversation.update({ where: { id: conversationId }, data: { subject: content.subject } });
      }

      await tx.messageRecipient.createMany({
        data: content.recipients.map((recipient) => ({
          messageId,
          recipientId: recipient.userId,
          type: recipient.type,
          viaTagId: recipient.viaTagId,
        })),
      });

      // Copie de l'expéditeur : le brouillon passe de « Brouillons » à « Envoyés » ; son propre message n'est jamais « non lu ».
      const senderCopy = await tx.mailboxEntry.updateMany({
        where: { userId: senderId, messageId },
        data: { box: 'SENT', readAt: now },
      });
      if (senderCopy.count === 0) {
        await tx.mailboxEntry.create({ data: { userId: senderId, messageId, box: 'SENT', readAt: now } });
      }
      if ((args.initialStatus ?? 'SENDING') === 'SENDING') {
        await tx.mailboxEntry.createMany({
          data: content.recipients.map((recipient) => ({ userId: recipient.userId, messageId, box: 'INBOX' as const })),
        });
      } else {
        await tx.validationRequest.create({
          data: {
            messageId,
            status: args.initialStatus === 'REJECTED' ? 'REJECTED' : 'PENDING',
            autoFilterPassed: args.initialStatus !== 'REJECTED',
            autoFilterReasons: (args.autoFilterReasons ?? []) as Prisma.InputJsonValue,
            expiresAt: new Date(now.getTime() + VALIDATION_TTL_MS),
            decidedAt: args.initialStatus === 'REJECTED' ? now : null,
          },
        });
      }

      const row = await tx.message.findUniqueOrThrow({ where: { id: messageId }, select: messageSelect });
      return toRecord(row);
    });
  }

  async listMailbox(filter: MailboxListFilter): Promise<{ items: MailboxItemRecord[]; total: number }> {
    const q = filter.q?.trim();

    if (q) {
      // Le contenu (objet + corps) utilise la colonne tsvector générée et son index GIN.
      // Le nom de l'expéditeur est aussi interrogeable, sans exposer les copies d'autres utilisateurs.
      const boxCondition = filter.box === 'TRASH'
        ? Prisma.sql`me."box" IN ('INBOX'::"Box", 'SENT'::"Box") AND me."trashedAt" IS NOT NULL`
        : filter.box === 'STARRED'
          ? Prisma.sql`me."box" IN ('INBOX'::"Box", 'SENT'::"Box") AND me."trashedAt" IS NULL AND me."isStarred" = TRUE`
          : Prisma.sql`me."box" = ${filter.box}::"Box" AND me."trashedAt" IS NULL`;
      const statusCondition = filter.box === 'DRAFTS'
        ? Prisma.sql`m."status" = 'DRAFT'::"MessageStatus"`
        : Prisma.sql`m."status" IN ('SENDING'::"MessageStatus", 'SENT'::"MessageStatus", 'FAILED'::"MessageStatus", 'PENDING_VALIDATION'::"MessageStatus", 'PENDING_QUOTA'::"MessageStatus", 'REJECTED'::"MessageStatus", 'CHANGES_REQUESTED'::"MessageStatus", 'EXPIRED'::"MessageStatus")`;
      const inboxVisibleCondition = Prisma.sql`(me."box" <> 'INBOX'::"Box" OR m."status" IN ('SENDING'::"MessageStatus", 'SENT'::"MessageStatus"))`;
      const tsQuery = Prisma.sql`websearch_to_tsquery('french', ${q})`;
      const fromWhere = Prisma.sql`
        FROM "MailboxEntry" me
        INNER JOIN "Message" m ON m."id" = me."messageId"
        INNER JOIN "User" sender ON sender."id" = m."senderId"
        WHERE me."userId" = ${filter.userId}::uuid
          AND ${boxCondition}
          AND ${statusCondition}
          AND ${inboxVisibleCondition}
          AND (
            m."searchVector" @@ ${tsQuery}
            OR to_tsvector('french', concat_ws(' ', sender."firstName", sender."lastName")) @@ ${tsQuery}
          )
      `;

      const [matched, countRows] = await prisma.$transaction([
        prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT me."messageId" AS "id"
          ${fromWhere}
          ORDER BY
            CASE WHEN m."searchVector" @@ ${tsQuery}
              THEN ts_rank(m."searchVector", ${tsQuery})
              ELSE 0
            END DESC,
            me."createdAt" DESC,
            me."id" DESC
          LIMIT ${filter.take} OFFSET ${filter.skip}
        `),
        prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
          SELECT COUNT(*)::int AS "total"
          ${fromWhere}
        `),
      ]);

      const ids = matched.map((row) => row.id);
      if (ids.length === 0) return { items: [], total: countRows[0]?.total ?? 0 };

      const rows = await prisma.mailboxEntry.findMany({
        where: { userId: filter.userId, messageId: { in: ids } },
        select: {
          readAt: true,
          isStarred: true,
          message: {
            select: {
              ...messageSelect,
              sender: { select: { id: true, firstName: true, lastName: true } },
              recipients: {
                select: {
                  recipientId: true,
                  type: true,
                  viaTagId: true,
                  recipient: { select: { firstName: true, lastName: true } },
                },
              },
            },
          },
        },
      });
      const byMessageId = new Map(rows.map((row) => [row.message.id, row]));
      const orderedRows = ids.flatMap((id) => {
        const row = byMessageId.get(id);
        return row ? [row] : [];
      });
      const items: MailboxItemRecord[] = orderedRows.map((row) => ({
        message: { ...row.message },
        sender: row.message.sender,
        recipients: row.message.recipients.map((recipient) => ({
          userId: recipient.recipientId,
          firstName: recipient.recipient.firstName,
          lastName: recipient.recipient.lastName,
          type: recipient.type,
          viaTagId: recipient.viaTagId,
        })),
        readAt: row.readAt,
        isStarred: row.isStarred,
      }));

      return { items, total: countRows[0]?.total ?? 0 };
    }

    const where: Prisma.MailboxEntryWhereInput = {
      userId: filter.userId,
      box: filter.box === 'TRASH' || filter.box === 'STARRED' ? { in: ['INBOX', 'SENT'] } : filter.box,
      trashedAt: filter.box === 'TRASH' ? { not: null } : null,
      ...(filter.box === 'STARRED' ? { isStarred: true } : {}),
      message: {
        status: filter.box === 'DRAFTS' ? 'DRAFT' : { in: ['SENDING', 'SENT', 'FAILED', 'PENDING_VALIDATION', 'PENDING_QUOTA', 'REJECTED', 'CHANGES_REQUESTED', 'EXPIRED'] },
      },
      AND: [{ OR: [{ box: { not: 'INBOX' } }, { message: { status: { in: ['SENDING', 'SENT'] } } }] }],
    };

    const [rows, total] = await prisma.$transaction([
      prisma.mailboxEntry.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filter.skip,
        take: filter.take,
        select: {
          readAt: true,
          isStarred: true,
          message: {
            select: {
              ...messageSelect,
              sender: { select: { id: true, firstName: true, lastName: true } },
              recipients: {
                select: {
                  recipientId: true,
                  type: true,
                  viaTagId: true,
                  recipient: { select: { firstName: true, lastName: true } },
                },
              },
            },
          },
        },
      }),
      prisma.mailboxEntry.count({ where }),
    ]);

    const items: MailboxItemRecord[] = rows.map((row) => ({
      message: { ...row.message },
      sender: row.message.sender,
      recipients: row.message.recipients.map((recipient) => ({
        userId: recipient.recipientId,
        firstName: recipient.recipient.firstName,
        lastName: recipient.recipient.lastName,
        type: recipient.type,
        viaTagId: recipient.viaTagId,
      })),
      readAt: row.readAt,
      isStarred: row.isStarred,
    }));

    return { items, total };
  }

  async listConversation(userId: string, conversationId: string, includeMessageId?: string): Promise<MailboxItemRecord[]> {
    const rows = await prisma.mailboxEntry.findMany({
      where: {
        userId,
        // Un brouillon n'est pas un échange ; la corbeille est exclue sauf pour le message consulté.
        box: { in: ['INBOX', 'SENT'] },
        OR: [{ trashedAt: null }, ...(includeMessageId ? [{ messageId: includeMessageId }] : [])],
        message: { conversationId, status: { not: 'DRAFT' } },
        AND: [{ OR: [{ box: { not: 'INBOX' } }, { message: { status: { in: ['SENDING', 'SENT'] } } }] }],
      },
      orderBy: [{ message: { createdAt: 'asc' } }, { id: 'asc' }],
      select: {
        readAt: true,
        isStarred: true,
        message: {
          select: {
            ...messageSelect,
            sender: { select: { id: true, firstName: true, lastName: true } },
            recipients: {
              select: {
                recipientId: true,
                type: true,
                viaTagId: true,
                recipient: { select: { firstName: true, lastName: true } },
              },
            },
            // Les copies des destinataires donnent les accusés de lecture (RG37) : le service les réserve à l'expéditeur.
            mailboxEntries: { where: { box: 'INBOX' }, select: { userId: true, readAt: true } },
          },
        },
      },
    });

    return rows.map(({ message: { mailboxEntries, ...message }, readAt, isStarred }) => ({
      message: { ...message },
      sender: message.sender,
      recipients: message.recipients.map((recipient) => ({
        userId: recipient.recipientId,
        firstName: recipient.recipient.firstName,
        lastName: recipient.recipient.lastName,
        type: recipient.type,
        viaTagId: recipient.viaTagId,
      })),
      readAt,
      isStarred,
      receipts: mailboxEntries.map((entry) => ({ userId: entry.userId, readAt: entry.readAt })),
    }));
  }

  async markRead(userId: string, messageId: string, at: Date): Promise<Date | null> {
    await prisma.mailboxEntry.updateMany({
      where: { userId, messageId, box: 'INBOX', trashedAt: null, readAt: null },
      data: { readAt: at },
    });
    const entry = await prisma.mailboxEntry.findUnique({
      where: { userId_messageId: { userId, messageId } },
      select: { box: true, readAt: true },
    });
    return entry?.box === 'INBOX' ? entry.readAt : null;
  }

  async setStarred(userId: string, messageId: string, isStarred: boolean): Promise<boolean> {
    const result = await prisma.mailboxEntry.updateMany({
      where: { userId, messageId, box: { in: ['INBOX', 'SENT'] }, trashedAt: null },
      data: { isStarred },
    });
    return result.count === 1;
  }

  async moveToTrash(userId: string, messageId: string, at: Date): Promise<boolean> {
    const result = await prisma.mailboxEntry.updateMany({
      where: { userId, messageId, box: { in: ['INBOX', 'SENT'] }, trashedAt: null },
      data: { trashedAt: at },
    });
    return result.count === 1;
  }

  async restoreFromTrash(userId: string, messageId: string): Promise<boolean> {
    const result = await prisma.mailboxEntry.updateMany({
      where: { userId, messageId, box: { in: ['INBOX', 'SENT'] }, trashedAt: { not: null } },
      data: { trashedAt: null },
    });
    return result.count === 1;
  }

  /** RG35 : la suppression d'une copie ne purge le message que s'il n'existe plus aucune autre copie. */
  async permanentlyDeleteCopy(userId: string, messageId: string): Promise<{ deleted: boolean; purged: boolean }> {
    return prisma.$transaction(async (tx) => {
      // Verrou sur le message : deux dernières copies supprimées en même temps ne doivent pas s'ignorer
      // (chacune verrait l'autre copie et le message ne serait jamais purgé).
      await tx.$queryRaw`SELECT "id" FROM "Message" WHERE "id" = ${messageId}::uuid FOR UPDATE`;
      const copy = await tx.mailboxEntry.findFirst({
        where: { userId, messageId, box: { in: ['INBOX', 'SENT'] }, trashedAt: { not: null } },
        select: { message: { select: { conversationId: true } } },
      });
      if (!copy) return { deleted: false, purged: false };

      const removed = await tx.mailboxEntry.deleteMany({
        where: { userId, messageId, box: { in: ['INBOX', 'SENT'] }, trashedAt: { not: null } },
      });
      if (removed.count !== 1) return { deleted: false, purged: false };

      const remainingCopies = await tx.mailboxEntry.count({ where: { messageId } });
      if (remainingCopies > 0) return { deleted: true, purged: false };

      await tx.message.delete({ where: { id: messageId } });
      const remainingMessages = await tx.message.count({ where: { conversationId: copy.message.conversationId } });
      if (remainingMessages === 0) {
        await tx.conversation.delete({ where: { id: copy.message.conversationId } });
      }
      return { deleted: true, purged: true };
    });
  }


  async moveToFolder(userId: string, messageId: string, folderId: string | null): Promise<boolean> {
    if (folderId) {
      const folder = await prisma.folder.findFirst({ where: { id: folderId, userId }, select: { id: true } });
      if (!folder) return false;
    }
    const result = await prisma.mailboxEntry.updateMany({
      where: { userId, messageId, box: { in: ['INBOX', 'SENT'] }, trashedAt: null },
      data: { folderId },
    });
    return result.count === 1;
  }

  /** Nombre de messages identiques déjà enregistrés depuis `since` (RG19). */
  async countIdenticalSince(senderId: string, hash: string, since: Date, excludeMessageId?: string): Promise<number> {
    return prisma.message.count({
      where: {
        senderId,
        contentHash: hash,
        createdAt: { gte: since },
        status: { not: 'DRAFT' },
        ...(excludeMessageId ? { id: { not: excludeMessageId } } : {}),
      },
    });
  }

  async setStatus(messageId: string, from: import('../domain/messages').MessageStatus[], to: import('../domain/messages').MessageStatus): Promise<boolean> {
    const result = await prisma.message.updateMany({ where: { id: messageId, status: { in: from } }, data: { status: to } });
    return result.count === 1;
  }

  async updateCorrection(messageId: string, senderId: string, content: { subject: string; bodyHtml: string; bodyText: string; contentHash: string }): Promise<MessageRecord | null> {
    const result = await prisma.message.updateMany({
      where: { id: messageId, senderId, status: { in: ['CHANGES_REQUESTED', 'EXPIRED'] } },
      data: { subject: content.subject, bodyHtml: content.bodyHtml, bodyText: content.bodyText, contentHash: content.contentHash },
    });
    return result.count === 1 ? this.getById(messageId) : null;
  }

  async listRecipients(messageId: string): Promise<StoredRecipient[]> {
    const rows = await prisma.messageRecipient.findMany({
      where: { messageId },
      select: {
        recipientId: true,
        type: true,
        viaTagId: true,
        recipient: { select: { firstName: true, lastName: true } },
      },
    });
    return rows.map((row) => ({
      userId: row.recipientId,
      firstName: row.recipient.firstName,
      lastName: row.recipient.lastName,
      type: row.type,
      viaTagId: row.viaTagId,
    }));
  }

  async findCopy(userId: string, messageId: string) {
    const row = await prisma.mailboxEntry.findUnique({
      where: { userId_messageId: { userId, messageId } },
      select: { box: true, trashedAt: true, message: { select: { status: true } } },
    });
    if (!row || row.box === 'DRAFTS') return null;
    if (row.box === 'INBOX' && row.message.status !== 'SENDING' && row.message.status !== 'SENT') return null;
    return { box: row.box, trashedAt: row.trashedAt };
  }
}
