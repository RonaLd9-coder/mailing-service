import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AttachmentController } from '../controllers/AttachmentController';
import { uploadAttachments } from '../middlewares/uploadAttachments';
import { validateParams } from '../middlewares/validate';

const uuid = z.string().uuid('Identifiant invalide.');
const messageParams = z.object({ id: uuid });
const attachmentParams = z.object({ id: uuid, attachmentId: uuid });

export interface AttachmentsRouterOptions {
  controller: AttachmentController;
  authenticate: RequestHandler;
  uploadRateLimiter: RequestHandler;
}

/** Monté sur /api/messages/:id/attachments. */
export function createAttachmentsRouter({ controller, authenticate, uploadRateLimiter }: AttachmentsRouterOptions): Router {
  const router = Router({ mergeParams: true });
  router.post('/', authenticate, uploadRateLimiter, validateParams(messageParams), uploadAttachments, controller.upload);
  router.get('/:attachmentId', authenticate, validateParams(attachmentParams), controller.download);
  router.delete('/:attachmentId', authenticate, validateParams(attachmentParams), controller.remove);
  return router;
}
