import { Router, type RequestHandler } from 'express';
import type { NotificationController } from '../controllers/NotificationController';
import { validateParams } from '../middlewares/validate';
import { z } from 'zod';
export function createNotificationsRouter(controller: NotificationController, authenticate: RequestHandler) {
  const router = Router(); router.use(authenticate);
  router.get('/', controller.list);
  router.post('/read-all', controller.readAll);
  router.patch('/:id/read', validateParams(z.object({ id: z.string().uuid() })), controller.read);
  return router;
}
