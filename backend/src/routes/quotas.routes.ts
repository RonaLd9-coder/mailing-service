import { Router, type RequestHandler } from 'express';
import type { QuotaController } from '../controllers/QuotaController';
import { validateBody, validateParams } from '../middlewares/validate';
import { quotaGlobalSchema, quotaPolicySchema, quotaRoleParams, quotaUserParams } from '../schemas/quota.schema';
export function createQuotasRouter(controller: QuotaController, authenticate: RequestHandler) {
  const router = Router(); router.use(authenticate);
  router.get('/roles', controller.list);
  router.put('/roles/:role', validateParams(quotaRoleParams), validateBody(quotaPolicySchema), controller.setRole);
  router.put('/users/:userId', validateParams(quotaUserParams), validateBody(quotaPolicySchema), controller.setUser);
  router.delete('/users/:userId', validateParams(quotaUserParams), controller.clearUser);
  router.get('/users/:userId/usage', validateParams(quotaUserParams), controller.usage);
  router.get('/global', controller.getGlobal);
  router.put('/global', validateBody(quotaGlobalSchema), controller.setGlobal);
  return router;
}
