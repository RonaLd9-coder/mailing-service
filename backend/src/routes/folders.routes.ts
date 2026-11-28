import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { FolderController } from '../controllers/FolderController';
import { validateBody, validateParams, validateQuery } from '../middlewares/validate';
import { createFolderSchema, folderIdParamSchema, folderListQuerySchema, moveMessageFolderSchema, updateFolderSchema } from '../schemas/folder.schema';

const folderMessageParamSchema = z.object({ messageId: z.string().uuid() });
export function createFoldersRouter(controller: FolderController, authenticate: RequestHandler): Router {
  const router = Router();
  router.get('/', authenticate, controller.list);
  router.post('/', authenticate, validateBody(createFolderSchema), controller.create);
  router.patch('/:id', authenticate, validateParams(folderIdParamSchema), validateBody(updateFolderSchema), controller.rename);
  router.delete('/:id', authenticate, validateParams(folderIdParamSchema), controller.delete);
  router.get('/:id/messages', authenticate, validateParams(folderIdParamSchema), validateQuery(folderListQuerySchema), controller.messages);
  router.patch('/messages/:messageId/folder', authenticate, validateParams(folderMessageParamSchema), validateBody(moveMessageFolderSchema), controller.moveMessage);
  return router;
}
