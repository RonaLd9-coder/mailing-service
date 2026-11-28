import type { AppDependencies } from './app';
import type { Env } from './config/env';
import { createRedis } from './config/redis';
import { AttachmentController } from './controllers/AttachmentController';
import { AuthController } from './controllers/AuthController';
import { BanController } from './controllers/BanController';
import { DirectoryController } from './controllers/DirectoryController';
import { FolderController } from './controllers/FolderController';
import { HealthController } from './controllers/HealthController';
import { MessageController } from './controllers/MessageController';
import { TagController } from './controllers/TagController';
import { UserAssignmentController } from './controllers/UserAssignmentController';
import { UserController } from './controllers/UserController';
import { ValidationController } from './controllers/ValidationController';
import { INVITATION_TTL_DAYS } from './domain/invitations';
import { EmailQueue } from './jobs/EmailQueue';
import { createAuthenticate } from './middlewares/authenticate';
import {
  createActivationRateLimiter,
  createAttachmentRateLimiter,
  createLoginRateLimiter,
  createMessageSendRateLimiter,
  createRefreshRateLimiter,
} from './middlewares/rateLimit';
import { AuditRepository } from './repositories/AuditRepository';
import { BanRepository } from './repositories/BanRepository';
import { DirectoryRepository } from './repositories/DirectoryRepository';
import { AttachmentRepository } from './repositories/AttachmentRepository';
import { FolderRepository } from './repositories/FolderRepository';
import { MessageRepository } from './repositories/MessageRepository';
import { InvitationRepository } from './repositories/InvitationRepository';
import { HealthRepository } from './repositories/HealthRepository';
import { disconnectPrisma } from './repositories/prismaClient';
import { RefreshTokenRepository } from './repositories/RefreshTokenRepository';
import { SendRuleRepository } from './repositories/SendRuleRepository';
import { SettingsRepository } from './repositories/SettingsRepository';
import { TagRepository } from './repositories/TagRepository';
import { UserRepository } from './repositories/UserRepository';
import { AuditService } from './services/AuditService';
import { AuthService } from './services/AuthService';
import { DirectoryService } from './services/DirectoryService';
import { HealthService } from './services/HealthService';
import { InvitationService } from './services/InvitationService';
import { AttachmentService } from './services/AttachmentService';
import { FolderService } from './services/FolderService';
import { MessageService } from './services/MessageService';
import { RecipientResolver } from './services/RecipientResolver';
import { BanSendGate } from './services/SendGate';
import { BanService } from './services/BanService';
import { LocalFileStorage } from './storage/LocalFileStorage';
import { TokenService } from './services/TokenService';
import { TagService } from './services/TagService';
import { UserAssignmentService } from './services/UserAssignmentService';
import { UserService } from './services/UserService';
import { AutoFilterService } from './services/AutoFilterService';
import { ValidationService } from './services/ValidationService';
import { FilterRuleRepository } from './repositories/FilterRuleRepository';
import { ValidationRepository } from './repositories/ValidationRepository';
import { QuotaController } from './controllers/QuotaController';
import { QuotaService } from './services/QuotaService';
import { NotificationRepository } from './repositories/NotificationRepository';
import { NotificationService } from './services/NotificationService';
import { FilterRuleService } from './services/FilterRuleService';
import { NotificationController } from './controllers/NotificationController';
import { FilterRuleController } from './controllers/FilterRuleController';
import { AdminController } from './controllers/AdminController';
import { ProfileController } from './controllers/ProfileController';
import { AnnouncementController } from './controllers/AnnouncementController';
import { AdminRepository } from './repositories/AdminRepository';
import { AdminService } from './services/AdminService';
import { NotificationEventBus } from './realtime/NotificationEventBus';

export interface Container extends AppDependencies {
  authService: AuthService;
  notificationEvents: NotificationEventBus;
  dispose(): Promise<void>;
}

/** Assemblage explicite des dépendances (pas de bibliothèque d'injection). */
export function buildContainer(env: Env): Container {
  const redis = createRedis(env.REDIS_URL);

  // Repositories
  const healthRepository = new HealthRepository();
  const userRepository = new UserRepository();
  const refreshTokenRepository = new RefreshTokenRepository();
  const invitationRepository = new InvitationRepository();
  const auditRepository = new AuditRepository();
  const tagRepository = new TagRepository();
  const directoryRepository = new DirectoryRepository();
  const sendRuleRepository = new SendRuleRepository();
  const settingsRepository = new SettingsRepository();
  const filterRuleRepository = new FilterRuleRepository();
  const validationRepository = new ValidationRepository();
  const notificationSubscriber = redis.duplicate();
  const notificationEvents = new NotificationEventBus(redis, notificationSubscriber);
  const banRepository = new BanRepository();
  const messageRepository = new MessageRepository();
  const folderRepository = new FolderRepository();
  const attachmentRepository = new AttachmentRepository();
  const fileStorage = new LocalFileStorage(env.UPLOAD_DIR);

  // File d'e-mails (l'envoi réel est fait par le worker)
  const emailQueue = new EmailQueue(redis);
  const notificationService = new NotificationService(new NotificationRepository(), emailQueue, notificationEvents);

  // Services
  const healthService = new HealthService(healthRepository, redis);
  const tokenService = new TokenService({
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    accessTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
  });
  const authService = new AuthService(userRepository, refreshTokenRepository, tokenService, {
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    bcryptRounds: env.BCRYPT_ROUNDS,
  });
  const invitationService = new InvitationService(invitationRepository, userRepository, emailQueue, {
    ttlDays: INVITATION_TTL_DAYS,
    bcryptRounds: env.BCRYPT_ROUNDS,
  });
  const auditService = new AuditService(auditRepository);
  const quotaService = new QuotaService(notificationService, auditService);
  const userService = new UserService(userRepository, invitationService, auditService);
  const tagService = new TagService(tagRepository, auditService);
  const userAssignmentService = new UserAssignmentService(userRepository, tagRepository, auditService);

  const recipientResolver = new RecipientResolver(directoryRepository, sendRuleRepository, settingsRepository);
  const directoryService = new DirectoryService(directoryRepository, sendRuleRepository, recipientResolver);
  // Modules 15 et 16 : validation, notifications persistées et quotas branchés.
  const banService = new BanService(banRepository, userRepository, settingsRepository, auditService, undefined, notificationService);
  const attachmentService = new AttachmentService(messageRepository, attachmentRepository, fileStorage);
  const autoFilterService = new AutoFilterService(filterRuleRepository, settingsRepository, messageRepository);
  const validationService = new ValidationService(validationRepository, emailQueue, auditService, banService, () => new Date(), autoFilterService, quotaService, notificationService, banService);
  const messageService = new MessageService(
    messageRepository,
    recipientResolver,
    emailQueue,
    new BanSendGate(banService),
    attachmentService,
    () => new Date(),
    autoFilterService,
    banService,
    quotaService,
    notificationService,
  );

  const folderService = new FolderService(folderRepository, messageRepository, messageService);

  // Contrôleurs et middlewares
  const healthController = new HealthController(healthService);
  const userController = new UserController(userService);
  const userAssignmentController = new UserAssignmentController(userAssignmentService);
  const tagController = new TagController(tagService);
  const directoryController = new DirectoryController(directoryService);
  const messageController = new MessageController(messageService);
  const folderController = new FolderController(folderService);
  const banController = new BanController(banService);
  const validationController = new ValidationController(validationService);
  const quotaController = new QuotaController(quotaService);
  const notificationController = new NotificationController(notificationService);
  const filterRuleController = new FilterRuleController(new FilterRuleService(filterRuleRepository, auditService));
  const adminController = new AdminController(new AdminService(new AdminRepository(), auditService));
  const profileController = new ProfileController(auditService);
  const announcementController = new AnnouncementController(messageService, auditService);
  const attachmentController = new AttachmentController(attachmentService);
  const authController = new AuthController(authService, invitationService, { cookieSecure: env.COOKIE_SECURE });

  return {
    healthController,
    authController,
    userController,
    userAssignmentController,
    tagController,
    directoryController,
    messageController,
    folderController,
    banController,
    validationController,
    quotaController,
    notificationController,
    filterRuleController,
    adminController,
    profileController,
    announcementController,
    authService,
    notificationEvents,
    messageSendRateLimiter: createMessageSendRateLimiter(),
    attachmentController,
    attachmentRateLimiter: createAttachmentRateLimiter(),
    authenticate: createAuthenticate(authService),
    loginRateLimiter: createLoginRateLimiter(),
    refreshRateLimiter: createRefreshRateLimiter(),
    activationRateLimiter: createActivationRateLimiter(),
    async dispose() {
      await emailQueue.close();
      await notificationSubscriber.quit();
      await redis.quit();
      await disconnectPrisma();
    },
  };
}
