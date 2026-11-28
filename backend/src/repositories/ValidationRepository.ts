import { prisma } from './prismaClient';
import type { MessageRecord, StoredRecipient } from './contracts';
import { VALIDATION_TTL_MS } from '../domain/validation';

const messageSelect = { id: true, conversationId: true, senderId: true, parentMessageId: true, subject: true, bodyHtml: true, bodyText: true, status: true, draftTargets: true, createdAt: true, updatedAt: true, sentAt: true } as const;

export type ValidationDecision = 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED';

export interface PendingValidationRecord {
  id: string;
  requestedAt: Date;
  expiresAt: Date;
  autoFilterReasons: unknown;
  message: {
    id: string; subject: string; bodyHtml: string; bodyText: string; createdAt: Date;
    sender: { id: string; email: string; firstName: string; lastName: string };
    recipients: Array<{ type: 'TO' | 'CC' | 'BCC'; recipient: { id: string; firstName: string; lastName: string; email: string } }>;
    attachments: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }>;
  };
}

export interface ValidationStore {
  listPending(skip: number, take: number): Promise<{ items: PendingValidationRecord[]; total: number }>;
  decide(args: { messageId: string; reviewerId: string; decision: ValidationDecision; reason: string | null; now: Date }): Promise<string | null>;
  expireOverdue?(now: Date): Promise<Array<{ messageId: string; senderId: string }>>;
  getEditable?(messageId: string, senderId: string): Promise<(MessageRecord & { recipients: StoredRecipient[] }) | null>;
  updateCorrection?(messageId: string, senderId: string, content: { subject: string; bodyHtml: string; bodyText: string; contentHash: string }): Promise<MessageRecord | null>;
  resubmit?(args: { messageId: string; senderId: string; now: Date; passed: boolean; reasons: unknown[] }): Promise<boolean>;
  getEditableForQuota?(messageId: string): Promise<{ recipientCount: number; roles: import('../domain/roles').RoleCode[] } | null>;
  setMessageStatus?(messageId: string, from: string, to: string): Promise<boolean>;
  getLatestDecision?(messageId: string): Promise<{ decisionReason: string | null } | null>;
}

export class ValidationRepository implements ValidationStore {
  async listPending(skip: number, take: number) {
    const where = { status: 'PENDING' as const, message: { status: 'PENDING_VALIDATION' as const } };
    const [rows, total] = await prisma.$transaction([
      prisma.validationRequest.findMany({
        where, orderBy: { requestedAt: 'asc' }, skip, take,
        select: {
          id: true, requestedAt: true, expiresAt: true, autoFilterReasons: true,
          message: {
            select: {
              id: true, subject: true, bodyHtml: true, bodyText: true, createdAt: true,
              sender: { select: { id: true, email: true, firstName: true, lastName: true } },
              recipients: { select: { type: true, recipient: { select: { id: true, firstName: true, lastName: true, email: true } } } },
              attachments: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true } },
            },
          },
        },
      }),
      prisma.validationRequest.count({ where }),
    ]);
    return { items: rows as unknown as PendingValidationRecord[], total };
  }

  async decide(args: { messageId: string; reviewerId: string; decision: ValidationDecision; reason: string | null; now: Date }): Promise<string | null> {
    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await tx.message.findFirst({ where: { id: args.messageId, status: 'PENDING_VALIDATION' }, select: { senderId: true } });
        if (!existing) throw new Error('VALIDATION_RACE');
        const nextMessageStatus = args.decision === 'APPROVED' ? 'PENDING_QUOTA' : args.decision === 'REJECTED' ? 'REJECTED' : 'CHANGES_REQUESTED';
        const changedMessage = await tx.message.updateMany({
          where: { id: args.messageId, status: 'PENDING_VALIDATION' },
          data: { status: nextMessageStatus, sentAt: args.decision === 'APPROVED' ? args.now : null },
        });
        if (changedMessage.count !== 1) throw new Error('VALIDATION_RACE');
        const changedRequest = await tx.validationRequest.updateMany({
          where: { messageId: args.messageId, status: 'PENDING' },
          data: { status: args.decision, reviewerId: args.reviewerId, decisionReason: args.reason, decidedAt: args.now },
        });
        if (changedRequest.count !== 1) throw new Error('VALIDATION_RACE');

        if (args.decision === 'APPROVED') {
          const recipients = await tx.messageRecipient.findMany({ where: { messageId: args.messageId }, select: { recipientId: true } });
          await tx.mailboxEntry.createMany({
            data: recipients.map(({ recipientId }) => ({ userId: recipientId, messageId: args.messageId, box: 'INBOX' as const })),
            skipDuplicates: true,
          });
        }
        return existing.senderId;
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'VALIDATION_RACE') return null;
      throw error;
    }
  }

  async expireOverdue(now: Date): Promise<Array<{ messageId: string; senderId: string }>> {
    const due = await prisma.validationRequest.findMany({
      where: { status: 'PENDING', expiresAt: { lte: now }, message: { status: 'PENDING_VALIDATION' } },
      select: { id: true, messageId: true, message: { select: { senderId: true } } },
      orderBy: { expiresAt: 'asc' },
    });
    const expired: Array<{ messageId: string; senderId: string }> = [];
    for (const item of due) {
      const changed = await prisma.$transaction(async (tx) => {
        const request = await tx.validationRequest.updateMany({ where: { id: item.id, status: 'PENDING', expiresAt: { lte: now } }, data: { status: 'EXPIRED', decidedAt: now } });
        if (request.count !== 1) return false;
        const message = await tx.message.updateMany({ where: { id: item.messageId, status: 'PENDING_VALIDATION' }, data: { status: 'EXPIRED' } });
        return message.count === 1;
      });
      if (changed) expired.push({ messageId: item.messageId, senderId: item.message.senderId });
    }
    return expired;
  }

  async getEditable(messageId: string, senderId: string) {
    const row = await prisma.message.findFirst({
      where: { id: messageId, senderId, status: { in: ['CHANGES_REQUESTED', 'EXPIRED'] } },
      select: { ...messageSelect, recipients: { select: { recipientId: true, type: true, viaTagId: true, recipient: { select: { id: true, firstName: true, lastName: true } } } } },
    });
    if (!row) return null;
    return { ...row, recipients: row.recipients.map((r) => ({ userId: r.recipientId, firstName: r.recipient.firstName, lastName: r.recipient.lastName, type: r.type, viaTagId: r.viaTagId })) };
  }

  async updateCorrection(messageId: string, senderId: string, content: { subject: string; bodyHtml: string; bodyText: string; contentHash: string }) {
    const result = await prisma.message.updateMany({ where: { id: messageId, senderId, status: { in: ['CHANGES_REQUESTED', 'EXPIRED'] } }, data: content });
    if (result.count !== 1) return null;
    const row = await prisma.message.findUnique({ where: { id: messageId }, select: messageSelect });
    return row as unknown as import('./contracts').MessageRecord;
  }

  async resubmit(args: { messageId: string; senderId: string; now: Date; passed: boolean; reasons: unknown[] }): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const status = args.passed ? 'PENDING_VALIDATION' : 'REJECTED';
      const changed = await tx.message.updateMany({ where: { id: args.messageId, senderId: args.senderId, status: { in: ['CHANGES_REQUESTED', 'EXPIRED'] } }, data: { status } });
      if (changed.count !== 1) return false;
      if (args.passed) {
        await tx.validationRequest.create({ data: { messageId: args.messageId, autoFilterPassed: true, autoFilterReasons: args.reasons as never, requestedAt: args.now, expiresAt: new Date(args.now.getTime() + VALIDATION_TTL_MS) } });
      }
      return true;
    });
  }

  async getEditableForQuota(messageId: string) {
    const row = await prisma.message.findUnique({ where: { id: messageId }, select: { recipients: { select: { recipientId: true } }, sender: { select: { roles: { select: { role: { select: { code: true } } } } } } } });
    if (!row) return null;
    return { recipientCount: row.recipients.length, roles: row.sender.roles.map((r) => r.role.code) };
  }

  async setMessageStatus(messageId: string, from: string, to: string) {
    const result = await prisma.message.updateMany({ where: { id: messageId, status: from as never }, data: { status: to as never } });
    return result.count === 1;
  }

  async getLatestDecision(messageId: string) {
    const row = await prisma.validationRequest.findFirst({ where: { messageId }, orderBy: { requestedAt: 'desc' }, select: { decisionReason: true } });
    return row;
  }

}
