import type { Worker } from 'bullmq';
import { buildMailConfig, createMailTransport } from './config/mail';
import type { Env } from './config/env';
import { logger } from './config/logger';
import { createRedis } from './config/redis';
import { INVITATION_TTL_DAYS } from './domain/invitations';
import { EmailJobProcessor, startEmailWorker } from './jobs/EmailWorker';
import { EmailQueue } from './jobs/EmailQueue';
import { AttachmentRepository } from './repositories/AttachmentRepository';
import { DeliveryRepository } from './repositories/DeliveryRepository';
import { InvitationRepository } from './repositories/InvitationRepository';
import { disconnectPrisma } from './repositories/prismaClient';
import { LocalFileStorage } from './storage/LocalFileStorage';
import { MailDispatcher } from './services/MailDispatcher';
import { MessageDeliveryRecovery } from './services/MessageDeliveryRecovery';
import { MessageDeliveryService } from './services/MessageDeliveryService';
import { QuotaService } from './services/QuotaService';
import { NotificationService } from './services/NotificationService';
import { NotificationRepository } from './repositories/NotificationRepository';
import { ValidationRepository } from './repositories/ValidationRepository';
import { NotificationEventBus } from './realtime/NotificationEventBus';
import { prisma } from './repositories/prismaClient';

const RECOVERY_INTERVAL_MS = 60_000;

export interface WorkerContainer {
  emailWorker: Worker;
  mailProvider: string;
  dispose(): Promise<void>;
}

/** Assemblage du processus worker (séparé de celui du serveur HTTP). */
export function buildWorkerContainer(env: Env): WorkerContainer {
  const redis = createRedis(env.REDIS_URL);

  const mailConfig = buildMailConfig(env);
  const transport = createMailTransport(mailConfig);
  const dispatcher = new MailDispatcher(transport, mailConfig.from);

  const deliveries = new DeliveryRepository();
  const recoveryQueue = new EmailQueue(redis);
  const notifications = new NotificationService(new NotificationRepository(), recoveryQueue, new NotificationEventBus(redis));
  const quotas = new QuotaService(notifications);
  const delivery = new MessageDeliveryService(
    deliveries,
    new AttachmentRepository(),
    new LocalFileStorage(env.UPLOAD_DIR),
    dispatcher,
    { appUrl: env.APP_URL },
    async (messageId) => { await quotas.release(messageId); },
    undefined,
    notifications,
  );
  const processor = new EmailJobProcessor(
    new InvitationRepository(),
    dispatcher,
    { appUrl: env.APP_URL, validityDays: INVITATION_TTL_DAYS },
    delivery,
  );
  const emailWorker = startEmailWorker(redis, processor);

  // Reprise des messages restés en SENDING sans job (remplacée par le SchedulerWorker au module 19).
  const recovery = new MessageDeliveryRecovery(deliveries, recoveryQueue);
  const runRecovery = (): void => {
    recovery.run().catch((error: unknown) =>
      logger.error('Échec de la reprise des messages bloqués', {
        error: error instanceof Error ? error.message : String(error),
      }),
    );
  };
  runRecovery();
  const recoveryTimer = setInterval(runRecovery, RECOVERY_INTERVAL_MS);
  const validationRepository = new ValidationRepository();
  const runSchedulers = async () => {
    try {
      const expired = await validationRepository.expireOverdue(new Date());
      for (const item of expired) await notifications.notify(item.senderId, 'MESSAGE_EXPIRED', 'Demande expirée', 'Votre message n’a pas été examiné dans les 24 heures. Vous pouvez le corriger puis le renvoyer.', { messageId: item.messageId });
      await quotas.reconcileUnreserved((messageId) => recoveryQueue.enqueueMessage({ messageId }));
      await quotas.releasePending((messageId) => recoveryQueue.enqueueMessage({ messageId }));
      const expiredBans = await prisma.ban.findMany({ where: { liftedAt: null, endsAt: { lte: new Date(), gt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } }, select: { id: true, userId: true, endsAt: true }, orderBy: { endsAt: 'asc' }, take: 100 });
      for (const ban of expiredBans) {
        const firstNotice = await redis.set(`mailing:ban-expiry-notified:${ban.id}`, '1', 'EX', 8 * 24 * 60 * 60, 'NX');
        if (firstNotice === 'OK') await notifications.notify(ban.userId, 'UNBANNED', 'Bannissement terminé', 'La durée de votre bannissement est terminée. Vous pouvez de nouveau envoyer des messages.', { banId: ban.id, endsAt: ban.endsAt.toISOString() });
      }
    } catch (error) { logger.error('Échec du scheduler validation/quota', { error: error instanceof Error ? error.message : String(error) }); }
  };
  const schedulerTimer = setInterval(() => { void runSchedulers(); }, RECOVERY_INTERVAL_MS);
  void runSchedulers();

  return {
    emailWorker,
    mailProvider: mailConfig.provider,
    async dispose() {
      clearInterval(recoveryTimer);
      clearInterval(schedulerTimer);
      await emailWorker.close();
      await recoveryQueue.close();
      transport.close();
      await redis.quit();
      await disconnectPrisma();
    },
  };
}
