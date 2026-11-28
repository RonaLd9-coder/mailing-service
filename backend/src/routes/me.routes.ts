import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/AuthController';
import type { ProfileController } from '../controllers/ProfileController';
export function createMeRouter(controller: AuthController, authenticate: RequestHandler, profile?: ProfileController): Router {
  const router = Router(); router.get('/', authenticate, controller.me);
  if (profile) { router.get('/profile', authenticate, profile.get); router.patch('/profile', authenticate, profile.update); }
  return router;
}
