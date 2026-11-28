import cookieParser from 'cookie-parser';
import express, { type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import type { AttachmentController } from './controllers/AttachmentController';
import type { AuthController } from './controllers/AuthController';
import type { BanController } from './controllers/BanController';
import type { DirectoryController } from './controllers/DirectoryController';
import type { FolderController } from './controllers/FolderController';
import type { HealthController } from './controllers/HealthController';
import type { MessageController } from './controllers/MessageController';
import type { TagController } from './controllers/TagController';
import type { UserAssignmentController } from './controllers/UserAssignmentController';
import type { UserController } from './controllers/UserController';
import type { ValidationController } from './controllers/ValidationController';
import type { QuotaController } from './controllers/QuotaController';
import type { NotificationController } from './controllers/NotificationController';
import type { FilterRuleController } from './controllers/FilterRuleController';
import type { AdminController } from './controllers/AdminController';
import type { ProfileController } from './controllers/ProfileController';
import type { AnnouncementController } from './controllers/AnnouncementController';
import { createAdminRouter } from './routes/admin.routes';
import { createAnnouncementsRouter } from './routes/announcements.routes';
import { createFilterRulesRouter } from './routes/filterRules.routes';
import { createNotificationsRouter } from './routes/notifications.routes';
import { createQuotasRouter } from './routes/quotas.routes';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler';
import { createAttachmentsRouter } from './routes/attachments.routes';
import { createAuthRouter } from './routes/auth.routes';
import { createBansRouter } from './routes/bans.routes';
import { createDirectoryRouter } from './routes/directory.routes';
import { createFoldersRouter } from './routes/folders.routes';
import { createHealthRouter } from './routes/health.routes';
import { createDocsRouter } from './routes/docs.routes';
import { createMeRouter } from './routes/me.routes';
import { createMessagesRouter } from './routes/messages.routes';
import { createTagsRouter } from './routes/tags.routes';
import { createUsersRouter } from './routes/users.routes';
import { createValidationsRouter } from './routes/validations.routes';

export interface AppDependencies {
  healthController: HealthController;
  authController: AuthController;
  userController: UserController;
  userAssignmentController: UserAssignmentController;
  tagController: TagController;
  directoryController: DirectoryController;
  messageController: MessageController;
  /** Optionnel dans les tests qui ne montent pas les routes des dossiers. */
  folderController?: FolderController;
  /** Optionnel dans les tests qui ne montent pas les routes des bannissements. */
  banController?: BanController;
  messageSendRateLimiter: RequestHandler;
  attachmentController: AttachmentController;
  attachmentRateLimiter: RequestHandler;
  authenticate: RequestHandler;
  loginRateLimiter: RequestHandler;
  refreshRateLimiter: RequestHandler;
  activationRateLimiter: RequestHandler;
  validationController?: ValidationController;
  quotaController?: QuotaController;
  notificationController?: NotificationController;
  filterRuleController?: FilterRuleController;
  adminController?: AdminController;
  profileController?: ProfileController;
  announcementController?: AnnouncementController;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // derrière nginx
  app.use(helmet());
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api/docs', createDocsRouter());
  app.use('/api/health', createHealthRouter(deps.healthController));
  app.use(
    '/api/auth',
    createAuthRouter({
      controller: deps.authController,
      loginRateLimiter: deps.loginRateLimiter,
      refreshRateLimiter: deps.refreshRateLimiter,
      activationRateLimiter: deps.activationRateLimiter,
    }),
  );
  if (deps.folderController) {
    app.use('/api/folders', createFoldersRouter(deps.folderController, deps.authenticate));
  }
  if (deps.banController) {
    app.use('/api/bans', createBansRouter(deps.banController, deps.authenticate));
  }
  app.use('/api/users', createUsersRouter(deps.userController, deps.userAssignmentController, deps.authenticate));
  app.use('/api/directory', createDirectoryRouter(deps.directoryController, deps.authenticate));
  app.use(
    '/api/messages/:id/attachments',
    createAttachmentsRouter({
      controller: deps.attachmentController,
      authenticate: deps.authenticate,
      uploadRateLimiter: deps.attachmentRateLimiter,
    }),
  );
  app.use(
    '/api/messages',
    createMessagesRouter({
      controller: deps.messageController,
      authenticate: deps.authenticate,
      sendRateLimiter: deps.messageSendRateLimiter,
    }),
  );
  if (deps.validationController) app.use('/api/validations', createValidationsRouter(deps.validationController, deps.authenticate));
  if (deps.quotaController) app.use('/api/quotas', createQuotasRouter(deps.quotaController, deps.authenticate));
  if (deps.notificationController) app.use('/api/notifications', createNotificationsRouter(deps.notificationController, deps.authenticate));
  if (deps.filterRuleController) app.use('/api/filter-rules', createFilterRulesRouter(deps.filterRuleController, deps.authenticate));
  app.use('/api/tags', createTagsRouter(deps.tagController, deps.authenticate));
  app.use('/api/me', createMeRouter(deps.authController, deps.authenticate, deps.profileController));
  if (deps.adminController) app.use('/api/admin', createAdminRouter(deps.adminController, deps.authenticate));
  if (deps.announcementController) app.use('/api/announcements', createAnnouncementsRouter(deps.announcementController, deps.authenticate, deps.messageSendRateLimiter));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
