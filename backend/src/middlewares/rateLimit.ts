import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { TooManyRequestsError } from '../utils/errors';

export interface RateLimitOptions {
  windowMs: number;
  limit: number;
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function clientIp(req: Request): string {
  return ipKeyGenerator(req.ip ?? '0.0.0.0');
}

/**
 * Limite les échecs de connexion : 10 par fenêtre de 15 minutes, par couple (adresse IP, e-mail).
 * - Seuls les échecs sont comptés : une connexion réussie ne consomme rien.
 * - Le compteur est propre à chaque e-mail : plusieurs personnes derrière la même adresse
 *   (réseau de l'université) ne se bloquent pas entre elles.
 * - À placer après la validation Zod, pour que l'e-mail soit déjà normalisé.
 * Compteurs en mémoire du processus API (un seul processus en local).
 */
export function createLoginRateLimiter(
  options: RateLimitOptions = { windowMs: FIFTEEN_MINUTES_MS, limit: 10 },
): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
      const email = (req.body as { email?: unknown } | undefined)?.email;
      return `${clientIp(req)}|${typeof email === 'string' ? email : ''}`;
    },
    handler: (_req, _res, next) => next(new TooManyRequestsError()),
  });
}

/** Limite les rafraîchissements de session : 60 par fenêtre de 15 minutes et par adresse IP. */
export function createRefreshRateLimiter(
  options: RateLimitOptions = { windowMs: FIFTEEN_MINUTES_MS, limit: 60 },
): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => clientIp(req),
    handler: (_req, _res, next) => next(new TooManyRequestsError()),
  });
}

/** Limite les consultations et activations d'invitation : 20 par fenêtre de 15 minutes et par adresse IP. */
export function createActivationRateLimiter(
  options: RateLimitOptions = { windowMs: FIFTEEN_MINUTES_MS, limit: 20 },
): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => clientIp(req),
    handler: (_req, _res, next) => next(new TooManyRequestsError()),
  });
}

/** Limite les envois et réponses : 30 par minute et par utilisateur (à placer après `authenticate`). */
export function createMessageSendRateLimiter(
  options: RateLimitOptions = { windowMs: 60 * 1000, limit: 30 },
): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => (req as Request & { user?: { id: string } }).user?.id ?? clientIp(req),
    handler: (_req, _res, next) => next(new TooManyRequestsError()),
  });
}

/** Limite les téléversements de pièces jointes : 60 requêtes par minute et par utilisateur. */
export function createAttachmentRateLimiter(
  options: RateLimitOptions = { windowMs: 60 * 1000, limit: 60 },
): RequestHandler {
  return createMessageSendRateLimiter(options);
}
