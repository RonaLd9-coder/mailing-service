import { sessionStore } from '../store/session';
import type { SessionResponse } from './types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ErrorBody {
  code?: string;
  message?: string;
}

export interface RequestOptions {
  method?: string;
  /** Corps JSON. */
  json?: unknown;
  /** Corps multipart (import CSV) : le navigateur fixe lui-même le Content-Type. */
  form?: FormData;
  /** false pour les routes publiques (connexion, activation) : pas de jeton, pas de rafraîchissement. */
  auth?: boolean;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function toApiError(response: Response, body: unknown): ApiError {
  const error = (body ?? {}) as ErrorBody;
  return new ApiError(
    response.status,
    error.code ?? 'HTTP_ERROR',
    error.message ?? `Erreur ${response.status}`,
    body,
  );
}

let refreshInFlight: Promise<boolean> | null = null;

/**
 * Obtient un nouveau jeton d'accès grâce au cookie de rafraîchissement.
 * Un seul appel à la fois : le jeton de rafraîchissement est à usage unique, deux appels
 * simultanés (rechargement, React StrictMode, requêtes parallèles) déconnecteraient l'utilisateur.
 */
export function refreshSession(): Promise<boolean> {
  refreshInFlight ??= (async () => {
    try {
      const response = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
      if (!response.ok) {
        sessionStore.clear();
        return false;
      }
      const body = (await readBody(response)) as SessionResponse | null;
      if (!body?.accessToken || !body.user) {
        sessionStore.clear();
        return false;
      }
      sessionStore.setSession(body.user, body.accessToken);
      return true;
    } catch {
      // API injoignable : on ne peut pas prouver la session, on repasse à l'écran de connexion.
      sessionStore.clear();
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const token = sessionStore.getState().accessToken;
  if (options.auth !== false && token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return fetch(`/api${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.form ?? (options.json !== undefined ? JSON.stringify(options.json) : undefined),
    credentials: 'same-origin',
  });
}

/**
 * Couche HTTP centralisée : les pages et composants n'appellent jamais fetch directement.
 * Sur un 401, tente un rafraîchissement de session puis rejoue la requête une seule fois.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response = await send(path, options);

  if (response.status === 401 && options.auth !== false) {
    const refreshed = await refreshSession();
    if (refreshed) {
      response = await send(path, options);
    }
  }

  const body = await readBody(response);
  if (!response.ok) {
    throw toApiError(response, body);
  }
  return body as T;
}

/** Télécharge un fichier privé en réutilisant l'authentification et le renouvellement de session. */
export async function apiRequestBlob(path: string): Promise<Blob> {
  let response = await send(path, {});

  if (response.status === 401) {
    const refreshed = await refreshSession();
    if (refreshed) response = await send(path, {});
  }

  if (!response.ok) {
    const body = await readBody(response);
    throw toApiError(response, body);
  }
  return response.blob();
}
