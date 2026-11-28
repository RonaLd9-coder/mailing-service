import { Router, type RequestHandler } from 'express';
import type { ValidationController } from '../controllers/ValidationController';
import { requireRole } from '../middlewares/requireRole';
import { validateBody, validateParams, validateQuery } from '../middlewares/validate';
import { validationCorrectionSchema, validationDecisionSchema, validationIdParamSchema, validationListQuerySchema } from '../schemas/validation.schema';

export function createValidationsRouter(controller: ValidationController, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate);
  router.get('/pending', requireRole('ADMIN'), validateQuery(validationListQuerySchema), controller.listPending);
  router.get('/:id/correction', validateParams(validationIdParamSchema), controller.getCorrection);
  router.put('/:id/correction', validateParams(validationIdParamSchema), validateBody(validationCorrectionSchema), controller.updateCorrection);
  router.post('/:id/resubmit', validateParams(validationIdParamSchema), controller.resubmit);
  router.post('/:id/decision', requireRole('ADMIN'), validateParams(validationIdParamSchema), validateBody(validationDecisionSchema), controller.decide);
  return router;
}
