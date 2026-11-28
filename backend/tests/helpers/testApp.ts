import { createApp } from '../../src/app';
import { AuthController } from '../../src/controllers/AuthController';
import { BanController } from '../../src/controllers/BanController';
import { DirectoryController } from '../../src/controllers/DirectoryController';
import { AttachmentController } from '../../src/controllers/AttachmentController';
import { MessageController } from '../../src/controllers/MessageController';
import { HealthController } from '../../src/controllers/HealthController';
import { createAuthenticate } from '../../src/middlewares/authenticate';
import { TagController } from '../../src/controllers/TagController';
import { UserAssignmentController } from '../../src/controllers/UserAssignmentController';
import { UserController } from '../../src/controllers/UserController';
import {
  createActivationRateLimiter,
  createAttachmentRateLimiter,
  createLoginRateLimiter,
  createMessageSendRateLimiter,
  createRefreshRateLimiter,
} from '../../src/middlewares/rateLimit';
import { BanService } from '../../src/services/BanService';
import { HealthService } from '../../src/services/HealthService';
import { BanSendGate } from '../../src/services/SendGate';
import { InMemoryBanStore } from './banFakes';
import { buildRecipientKit } from './directoryFakes';
import { buildAuthKit } from './fakes';
import { buildMessageKit } from './messageFakes';

export interface TestAppOptions {
  health?: HealthService;
  cookieSecure?: boolean;
  loginLimit?: number;
  refreshLimit?: number;
  activationLimit?: number;
  messageSendLimit?: number;
  attachmentLimit?: number;
}

export function buildTestApp(options: TestAppOptions = {}) {
  const kit = buildAuthKit();
  const recipients = buildRecipientKit(kit);
  const messages = buildMessageKit(kit, recipients);
  const banStore = new InMemoryBanStore(kit.users);
  const banService = new BanService(banStore, kit.directory, recipients.settings, kit.audit, kit.clock.now);
  // Le vrai BanSendGate est branché sur le faux hook d'envoi : un banni ne peut plus envoyer ni répondre.
  const banGate = new BanSendGate(banService);
  messages.gate.assertHook = (actor) => banGate.assertCanSend(actor);
  const health =
    options.health ?? new HealthService({ ping: async () => undefined }, { ping: async () => 'PONG' });

  const app = createApp({
    healthController: new HealthController(health),
    authController: new AuthController(kit.service, kit.invitationService, { cookieSecure: options.cookieSecure ?? false }),
    userController: new UserController(kit.userService),
    userAssignmentController: new UserAssignmentController(kit.assignmentService),
    tagController: new TagController(kit.tagService),
    directoryController: new DirectoryController(recipients.directoryService),
    messageController: new MessageController(messages.service),
    banController: new BanController(banService),
    attachmentController: new AttachmentController(messages.attachments),
    attachmentRateLimiter: createAttachmentRateLimiter({ windowMs: 60_000, limit: options.attachmentLimit ?? 1000 }),
    messageSendRateLimiter: createMessageSendRateLimiter({ windowMs: 60_000, limit: options.messageSendLimit ?? 1000 }),
    authenticate: createAuthenticate(kit.service),
    loginRateLimiter: createLoginRateLimiter({ windowMs: 60_000, limit: options.loginLimit ?? 1000 }),
    refreshRateLimiter: createRefreshRateLimiter({ windowMs: 60_000, limit: options.refreshLimit ?? 1000 }),
    activationRateLimiter: createActivationRateLimiter({
      windowMs: 60_000,
      limit: options.activationLimit ?? 1000,
    }),
  });

  return { app, ...kit, recipients, messages, banStore, banService };
}
