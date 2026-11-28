import { Router, type RequestHandler } from 'express';
import type { DirectoryController } from '../controllers/DirectoryController';
import { validateBody, validateQuery } from '../middlewares/validate';
import { directoryUsersQuerySchema, recipientsSchema } from '../schemas/directory.schema';

/** Annuaire de rédaction : tout utilisateur connecté (les droits sont appliqués par les services). */
export function createDirectoryRouter(controller: DirectoryController, authenticate: RequestHandler): Router {
  const router = Router();
  router.get('/users', authenticate, validateQuery(directoryUsersQuerySchema), controller.users);
  router.get('/groups', authenticate, controller.groups);
  router.post('/resolve', authenticate, validateBody(recipientsSchema), controller.resolve);
  return router;
}
