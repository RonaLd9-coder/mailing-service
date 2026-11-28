import { prisma } from './prismaClient';
import type { Prisma } from '@prisma/client';

export class AdminRepository {
  async listAudit(input: { page: number; pageSize: number; action?: string }) {
    const where: Prisma.AuditLogWhereInput = input.action ? { action: { contains: input.action, mode: 'insensitive' } } : {};
    const [items, total] = await prisma.$transaction([
      prisma.auditLog.findMany({ where, include: { actor: { select: { id: true, firstName: true, lastName: true, email: true } } }, orderBy: { createdAt: 'desc' }, skip: (input.page - 1) * input.pageSize, take: input.pageSize }),
      prisma.auditLog.count({ where }),
    ]);
    return { items, total, page: input.page, pageSize: input.pageSize };
  }

  async statistics() {
    const since = new Date(); since.setDate(since.getDate() - 30);
    const [users, activeUsers, messages, sentMessages, pendingMessages, failedMessages, notifications, auditEvents, roles, recentMessages] = await Promise.all([
      prisma.user.count(), prisma.user.count({ where: { status: 'ACTIVE' } }), prisma.message.count(),
      prisma.message.count({ where: { status: 'SENT' } }),
      prisma.message.count({ where: { status: { in: ['PENDING_VALIDATION', 'PENDING_QUOTA'] } } }),
      prisma.message.count({ where: { status: 'FAILED' } }),
      prisma.notification.count({ where: { createdAt: { gte: since } } }),
      prisma.auditLog.count({ where: { createdAt: { gte: since } } }),
      prisma.user.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.message.groupBy({ by: ['status'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    ]);
    return { users, activeUsers, messages, sentMessages, pendingMessages, failedMessages, notificationsLast30Days: notifications, auditEventsLast30Days: auditEvents, usersByStatus: roles.map((r) => ({ status: r.status, count: r._count._all })), messagesLast30DaysByStatus: recentMessages.map((r) => ({ status: r.status, count: r._count._all })) };
  }

  async listAllMessages(input: { page: number; pageSize: number; q?: string }) {
    const where: Prisma.MessageWhereInput = {
      status: { not: 'DRAFT' },
      ...(input.q ? { OR: [{ subject: { contains: input.q, mode: 'insensitive' } }, { sender: { email: { contains: input.q, mode: 'insensitive' } } }] } : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.message.findMany({ where, select: { id: true, subject: true, status: true, isAnnouncement: true, createdAt: true, sentAt: true, sender: { select: { id: true, email: true, firstName: true, lastName: true } }, _count: { select: { recipients: true } } }, orderBy: { createdAt: 'desc' }, skip: (input.page - 1) * input.pageSize, take: input.pageSize }),
      prisma.message.count({ where }),
    ]);
    return { items, total, page: input.page, pageSize: input.pageSize };
  }

  async getAnyMessage(id: string) {
    return prisma.message.findUnique({ where: { id }, include: { sender: { select: { id: true, email: true, firstName: true, lastName: true } }, recipients: { include: { recipient: { select: { id: true, email: true, firstName: true, lastName: true } } } }, attachments: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true } } } });
  }

  async updateSettings(values: Record<string, number>) {
    await prisma.$transaction(Object.entries(values).map(([key, value]) => prisma.systemSetting.upsert({ where: { key }, create: { key, value }, update: { value } })));
    return this.getSettings();
  }

  async getSettings() {
    const rows = await prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }
}
