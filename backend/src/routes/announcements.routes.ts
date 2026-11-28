import { Router, type RequestHandler } from 'express';
import type { AnnouncementController } from '../controllers/AnnouncementController';
import { requireRole } from '../middlewares/requireRole';
import { validateBody } from '../middlewares/validate';
import { sendMessageSchema } from '../schemas/message.schema';
export function createAnnouncementsRouter(controller: AnnouncementController, authenticate: RequestHandler, sendRateLimiter: RequestHandler) { const router = Router(); router.use(authenticate, requireRole('ADMINISTRATION')); router.post('/', sendRateLimiter, validateBody(sendMessageSchema.omit({ draftId: true })), controller.publish); return router; }
