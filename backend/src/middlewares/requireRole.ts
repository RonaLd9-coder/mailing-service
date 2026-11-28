import type { RequestHandler } from 'express';
import type { RoleCode } from '../domain/roles';
import { AuthError, ForbiddenError } from '../utils/errors';
import type { AuthenticatedRequest } from './authenticate';

/**
 * Autorise l'accès si l'utilisateur possède AU MOINS UN des rôles listés.
 * Les rôles sont indépendants : ADMIN n'hérite pas des droits de ADMINISTRATION (et inversement).
 * À placer après `authenticate`.
 */
export function requireRole(...allowed: RoleCode[]): RequestHandler {
  return (req, _res, next) => {
    const user = (req as Partial<AuthenticatedRequest>).user;
    if (!user) {
      next(new AuthError());
      return;
    }
    if (!user.roles.some((role) => allowed.includes(role))) {
      next(new ForbiddenError());
      return;
    }
    next();
  };
}
