import { prisma } from './prismaClient';
import type { Prisma } from '@prisma/client';

export class NotificationRepository {
  async list(userId: string, skip: number, take: number) {
    const [items, total, unread] = await prisma.$transaction([
      prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, skip, take }),
      prisma.notification.count({ where: { userId } }),
      prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, total, unread };
  }
  async markRead(userId: string, id: string, at: Date) {
    const result = await prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: at } });
    return result.count === 1;
  }
  async markAllRead(userId: string, at: Date) {
    const result = await prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: at } });
    return result.count;
  }
  async create(userId: string, type: import('@prisma/client').NotificationType, title: string, body: string, data?: Record<string, unknown>) {
    return prisma.notification.create({
      data: { userId, type, title, body, data: data as Prisma.InputJsonValue | undefined },
      include: { user: { select: { email: true } } },
    });
  }
}
