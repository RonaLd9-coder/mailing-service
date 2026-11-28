import { Router, type RequestHandler } from 'express';
import type { FilterRuleController } from '../controllers/FilterRuleController';
import { requireRole } from '../middlewares/requireRole';
import { validateBody, validateParams } from '../middlewares/validate';
import { createFilterRuleSchema, filterRuleIdSchema, updateFilterRuleSchema } from '../schemas/filterRule.schema';
export function createFilterRulesRouter(controller: FilterRuleController, authenticate: RequestHandler) {
  const router = Router();
  router.use(authenticate, requireRole('ADMIN'));
  router.get('/', controller.list);
  router.post('/', validateBody(createFilterRuleSchema), controller.create);
  router.patch('/:id', validateParams(filterRuleIdSchema), validateBody(updateFilterRuleSchema), controller.update);
  router.delete('/:id', validateParams(filterRuleIdSchema), controller.delete);
  return router;
}
