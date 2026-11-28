import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';
import { ValidationError } from '../utils/errors';

/** Valide et nettoie req.body avec Zod. En cas d'erreur : 400 VALIDATION_ERROR avec le détail par champ. */
export function validateBody(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(
        new ValidationError(
          result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        ),
      );
      return;
    }
    req.body = result.data;
    next();
  };
}

/** Valide les paramètres d'URL (par exemple un identifiant UUID). */
export function validateParams(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      next(
        new ValidationError(
          result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        ),
      );
      return;
    }
    next();
  };
}

/** Valide et convertit la chaîne de requête (?page=2&q=awa) : la version nettoyée remplace req.query. */
export function validateQuery(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(
        new ValidationError(
          result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        ),
      );
      return;
    }
    req.query = result.data as typeof req.query;
    next();
  };
}
