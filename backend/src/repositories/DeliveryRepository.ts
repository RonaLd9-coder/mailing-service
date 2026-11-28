import type { DeliveryMessage, DeliveryStore } from './contracts';
import { prisma } from './prismaClient';

const MAX_ERROR_LENGTH = 500;

export class DeliveryRepository implements DeliveryStore {
  async loadForDelivery(messageId: string): Promise<DeliveryMessage | null> {
    const row = await prisma.message.findFirst({
      where: { id: messageId, quotaReservation: { is: { state: 'CONSUMED' } }, sender: { bans: { none: { liftedAt: null, startsAt: { lte: new Date() }, endsAt: { gt: new Date() } } } } },
      select: {
        id: true,
        subject: true,
        bodyHtml: true,
        bodyText: true,
        status: true,
        sender: { select: { id: true, email: true, firstName: true, lastName: true } },
        recipients: {
          select: {
            id: true,
            type: true,
            emailStatus: true,
            attempts: true,
            recipient: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
      },
    });
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      subject: row.subject,
      bodyHtml: row.bodyHtml,
      bodyText: row.bodyText,
      status: row.status,
      sender: row.sender,
      recipients: row.recipients.map((entry) => ({
        rowId: entry.id,
        userId: entry.recipient.id,
        email: entry.recipient.email,
        firstName: entry.recipient.firstName,
        lastName: entry.recipient.lastName,
        type: entry.type,
        emailStatus: entry.emailStatus,
        attempts: entry.attempts,
      })),
    };
  }

  async markRecipientSent(rowId: string, at: Date): Promise<void> {
    await prisma.messageRecipient.update({
      where: { id: rowId },
      data: { emailStatus: 'SENT', emailSentAt: at, attempts: { increment: 1 }, lastError: null },
    });
  }

  async recordRecipientFailure(rowId: string, error: string): Promise<void> {
    await prisma.messageRecipient.update({
      where: { id: rowId },
      data: { attempts: { increment: 1 }, lastError: error.slice(0, MAX_ERROR_LENGTH) },
    });
  }

  async completeIfAllSent(messageId: string): Promise<boolean> {
    const result = await prisma.message.updateMany({
      where: { id: messageId, status: 'SENDING', recipients: { none: { emailStatus: { not: 'SENT' } } } },
      data: { status: 'SENT' },
    });
    return result.count === 1;
  }

  async failMessage(messageId: string): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const result = await tx.message.updateMany({
        where: { id: messageId, status: 'SENDING' },
        data: { status: 'FAILED' },
      });
      if (result.count !== 1) {
        return false;
      }
      await tx.messageRecipient.updateMany({
        where: { messageId, emailStatus: 'PENDING' },
        data: { emailStatus: 'FAILED' },
      });
      return true;
    });
  }

  async findStuckMessageIds(olderThan: Date, limit: number): Promise<string[]> {
    const rows = await prisma.message.findMany({
      where: { status: 'SENDING', sentAt: { lt: olderThan }, quotaReservation: { is: { state: 'CONSUMED' } }, sender: { bans: { none: { liftedAt: null, startsAt: { lte: new Date() }, endsAt: { gt: new Date() } } } } },
      select: { id: true },
      orderBy: { sentAt: 'asc' },
      take: limit,
    });
    return rows.map((row) => row.id);
  }
}
