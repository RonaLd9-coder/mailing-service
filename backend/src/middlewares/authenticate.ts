import type { Request, RequestHandler } from 'express';
import type { AuthService, PublicUser } from '../services/AuthService';
import { AuthError } from '../utils/errors';

export interface AuthenticatedRequest extends Request {
  user: PublicUser;
}

/** Exige l'en-tête « Authorization: Bearer <jeton d'accès> » et place l'utilisateur dans req.user. */
export function createAuthenticate(authService: Pick<AuthService, 'authenticate'>): RequestHandler {
  return (req, _res, next) => {
    const match = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') ?? '');
    const token = match?.[1];
    if (!token) {
      next(new AuthError());
      return;
    }
    authService.authenticate(token).then((user) => {
      (req as AuthenticatedRequest).user = user;
      next();
    }, next);
  };
}

/** À utiliser dans les contrôleurs protégés par `authenticate`. */
export function requireUser(req: Request): PublicUser {
  const user = (req as Partial<AuthenticatedRequest>).user;
  if (!user) {
    throw new AuthError();
  }
  return user;
}
