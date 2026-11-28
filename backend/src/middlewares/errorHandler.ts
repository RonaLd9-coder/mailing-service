import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger';
import { AppError, NotFoundError } from '../utils/errors';

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new NotFoundError('Route introuvable'));
}

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      code: err.code,
      message: err.message,
      details: err.details ?? null,
    });
    return;
  }

  if (typeof err === 'object' && err !== null && (err as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ code: 'INVALID_JSON', message: 'Le corps de la requête n\'est pas un JSON valide.', details: null });
    return;
  }

  logger.error('Erreur non gérée', { error: err instanceof Error ? err.stack : String(err) });
  res.status(500).json({
    code: 'INTERNAL_ERROR',
    message: 'Une erreur interne est survenue.',
    details: null,
  });
};