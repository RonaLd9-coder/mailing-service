import { Router, type RequestHandler } from 'express';
import type { UserAssignmentController } from '../controllers/UserAssignmentController';
import type { UserController } from '../controllers/UserController';
import { requireRole } from '../middlewares/requireRole';
import { uploadCsv } from '../middlewares/uploadCsv';
import { validateBody, validateParams, validateQuery } from '../middlewares/validate';
import { userIdParamSchema } from '../schemas/auth.schema';
import {
  addRoleSchema,
  addUserTagSchema,
  userRoleParamsSchema,
  userTagParamsSchema,
} from '../schemas/tag.schema';
import {
  createUserSchema,
  importUsersQuerySchema,
  listUsersQuerySchema,
  updateUserSchema,
} from '../schemas/user.schema';

/**
 * Gestion des comptes (UC03) : ADMIN et ADMINISTRATION.
 * Le détail « l'administration ne gère que les élèves et les professeurs » est appliqué dans UserService.
 * Les rôles et étiquettes d'un compte existant (ADMIN seulement) se modifient par /:id/roles et /:id/tags.
 */
export function createUsersRouter(
  controller: UserController,
  assignments: UserAssignmentController,
  authenticate: RequestHandler,
): Router {
  const router = Router();
  const admin = [authenticate, requireRole('ADMIN')];
  const managers = [authenticate, requireRole('ADMIN', 'ADMINISTRATION')];
  const withId = validateParams(userIdParamSchema);

  router.get('/', ...managers, validateQuery(listUsersQuerySchema), controller.list);
  router.post('/', ...managers, validateBody(createUserSchema), controller.create);
  // « /import » doit être déclarée avant « /:id ».
  router.post('/import', ...managers, uploadCsv, validateQuery(importUsersQuerySchema), controller.importUsers);
  router.get('/:id', ...managers, withId, controller.get);
  router.patch('/:id', ...managers, withId, validateBody(updateUserSchema), controller.update);
  router.post('/:id/disable', ...managers, withId, controller.disable);
  router.post('/:id/enable', ...managers, withId, controller.enable);
  router.post('/:id/invitation', ...managers, withId, controller.sendInvitation);

  // Rôles et étiquettes d'un compte (UC04) : ADMIN uniquement.
  router.post('/:id/roles', ...admin, withId, validateBody(addRoleSchema), assignments.addRole);
  router.delete('/:id/roles/:roleCode', ...admin, validateParams(userRoleParamsSchema), assignments.removeRole);
  router.post('/:id/tags', ...admin, withId, validateBody(addUserTagSchema), assignments.addTag);
  router.delete('/:id/tags/:tagId', ...admin, validateParams(userTagParamsSchema), assignments.removeTag);
  return router;
}
