import { Router, type RequestHandler } from 'express';
import type { MessageController } from '../controllers/MessageController';
import { validateBody, validateParams, validateQuery } from '../middlewares/validate';
import {
  createDraftSchema,
  draftSchema,
  messageIdParamSchema,
  mailboxQuerySchema,
  replySchema,
  replySuggestionQuerySchema,
  sendMessageSchema,
  starMessageSchema,
} from '../schemas/message.schema';

export interface MessagesRouterOptions {
  controller: MessageController;
  authenticate: RequestHandler;
  sendRateLimiter: RequestHandler;
}

/** Brouillons, envoi et réponses. Les droits d'envoi sont appliqués par les services, jamais par l'interface. */
export function createMessagesRouter({ controller, authenticate, sendRateLimiter }: MessagesRouterOptions): Router {
  const router = Router();
  const idParam = validateParams(messageIdParamSchema);

  router.get('/', authenticate, validateQuery(mailboxQuerySchema), controller.listMailbox);
  router.patch('/:id/star', authenticate, idParam, validateBody(starMessageSchema), controller.setStarred);
  router.post('/:id/trash', authenticate, idParam, controller.moveToTrash);
  router.post('/:id/restore', authenticate, idParam, controller.restoreFromTrash);
  router.delete('/:id/trash', authenticate, idParam, controller.permanentlyDeleteFromTrash);
  router.get('/:id', authenticate, idParam, controller.getMessage);
  router.post('/drafts', authenticate, validateBody(createDraftSchema), controller.createDraft);
  router.put('/:id', authenticate, idParam, validateBody(draftSchema), controller.updateDraft);
  router.delete('/:id', authenticate, idParam, controller.deleteDraft);

  router.post('/', authenticate, sendRateLimiter, validateBody(sendMessageSchema), controller.send);

  router.get('/:id/reply-suggestion', authenticate, idParam, validateQuery(replySuggestionQuerySchema), controller.replySuggestion);
  router.post('/:id/reply', authenticate, sendRateLimiter, idParam, validateBody(replySchema), controller.reply);
  return router;
}
