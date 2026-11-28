import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/AuthController';
import { validateBody } from '../middlewares/validate';
import { activateSchema, loginSchema } from '../schemas/auth.schema';

export interface AuthRouterDeps {
  controller: AuthController;
  loginRateLimiter: RequestHandler;
  refreshRateLimiter: RequestHandler;
  activationRateLimiter: RequestHandler;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();
  router.post('/login', validateBody(loginSchema), deps.loginRateLimiter, deps.controller.login);
  router.post('/refresh', deps.refreshRateLimiter, deps.controller.refresh);
  router.get('/invitations/:token', deps.activationRateLimiter, deps.controller.getInvitation);
  router.post('/activate', deps.activationRateLimiter, validateBody(activateSchema), deps.controller.activate);
  router.post('/logout', deps.controller.logout);
  return router;
}
