import { logger } from '../config/logger';
import type { NotificationRepository } from '../repositories/NotificationRepository';
import type { EmailJobPublisher } from '../jobs/emailJobs';
import type { NotificationEventBus } from '../realtime/NotificationEventBus';

export class NotificationService {
  constructor(
    private readonly repo: NotificationRepository,
    private readonly publisher?: Pick<EmailJobPublisher, 'enqueueNotification'>,
    private readonly events?: NotificationEventBus,
  ) {}
  async list(userId: string, page = 1, pageSize = 20) { return this.repo.list(userId, (page - 1) * pageSize, pageSize); }
  async markRead(userId: string, id: string) { return this.repo.markRead(userId, id, new Date()); }
  async markAllRead(userId: string) { return this.repo.markAllRead(userId, new Date()); }
  async notifyAdmins(type: import('@prisma/client').NotificationType, title: string, body: string, data?: Record<string, unknown>) {
    try {
      const { prisma } = await import('../repositories/prismaClient');
      const admins = await prisma.user.findMany({ where: { status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } }, select: { id: true } });
      await Promise.all(admins.map((admin) => this.notify(admin.id, type, title, body, data)));
    } catch (error) { logger.error('Impossible de notifier les administrateurs', { type, error: error instanceof Error ? error.message : String(error) }); }
  }
  async notify(userId: string, type: import('@prisma/client').NotificationType, title: string, body: string, data?: Record<string, unknown>, options: { email?: boolean } = {}) {
    try {
      const row = await this.repo.create(userId, type, title, body, data);
      this.events?.publish({ userId, notification: { id: row.id, type: row.type, title: row.title, body: row.body, data: row.data, readAt: row.readAt, createdAt: row.createdAt } });
      if (options.email !== false && this.publisher?.enqueueNotification) {
        try { await this.publisher.enqueueNotification({ notificationId: row.id, to: row.user.email, title, body }); }
        catch (error) { logger.error('Impossible de placer l’e-mail de notification dans la file', { notificationId: row.id, error: error instanceof Error ? error.message : String(error) }); }
      }
    } catch (error) { logger.error('Impossible de créer une notification', { userId, type, error: error instanceof Error ? error.message : String(error) }); }
  }
}
