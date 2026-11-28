import { Router, type RequestHandler } from 'express';
import type { BanController } from '../controllers/BanController';
import { requireRole } from '../middlewares/requireRole';
import { validateBody, validateParams, validateQuery } from '../middlewares/validate';
import { banIdParamSchema, createBanSchema, listBansQuerySchema } from '../schemas/ban.schema';

/** Gestion : ADMIN seulement (RG31). `GET /me` : tout utilisateur connecté, pour afficher sa propre sanction. */
export function createBansRouter(controller: BanController, authenticate: RequestHandler): Router {
  const router = Router();
  const admin = [authenticate, requireRole('ADMIN')];

  // Déclarée avant « /:id » pour ne pas être prise pour un identifiant.
  router.get('/me', authenticate, controller.mine);
  router.get('/', ...admin, validateQuery(listBansQuerySchema), controller.list);
  router.post('/', ...admin, validateBody(createBanSchema), controller.create);
  router.post('/:id/lift', ...admin, validateParams(banIdParamSchema), controller.lift);
  return router;
}
