import { Router, type RequestHandler } from 'express';
import type { TagController } from '../controllers/TagController';
import { requireRole } from '../middlewares/requireRole';
import { validateBody, validateParams, validateQuery } from '../middlewares/validate';
import {
  createTagSchema,
  listTagsQuerySchema,
  tagIdParamSchema,
  updateTagSchema,
} from '../schemas/tag.schema';

/** Lecture : tout utilisateur connecté. Création, modification, suppression : ADMIN. */
export function createTagsRouter(controller: TagController, authenticate: RequestHandler): Router {
  const router = Router();
  const admin = [authenticate, requireRole('ADMIN')];

  router.get('/', authenticate, validateQuery(listTagsQuerySchema), controller.list);
  router.post('/', ...admin, validateBody(createTagSchema), controller.create);
  router.patch('/:id', ...admin, validateParams(tagIdParamSchema), validateBody(updateTagSchema), controller.update);
  router.delete('/:id', ...admin, validateParams(tagIdParamSchema), controller.delete);
  return router;
}
