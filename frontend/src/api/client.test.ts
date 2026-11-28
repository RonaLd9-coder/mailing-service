import { beforeEach, describe, expect, it } from 'vitest';
import { sessionStore } from '../store/session';
import { makeSessionUser } from '../test/render';
import { mockApi } from '../test/mockApi';
import { ApiError, apiRequest, refreshSession } from './client';

const user = makeSessionUser(['ADMIN']);
const refreshed = { accessToken: 'new-token', expiresIn: 900, user };

beforeEach(() => {
  sessionStore.setSession(user, 'old-token');
});

describe('apiRequest', () => {
  it('envoie le jeton d\'accès et décode la réponse JSON', async () => {
    const api = mockApi({ 'GET /api/users': { body: { items: [] } } });
    await expect(apiRequest('/users')).resolves.toEqual({ items: [] });
    expect(api.requests[0]?.headers.get('Authorization')).toBe('Bearer old-token');
  });

  it('transforme une erreur de l\'API en ApiError avec code, message et détails', async () => {
    mockApi({ 'POST /api/users': { status: 409, body: { code: 'EMAIL_TAKEN', message: 'Déjà pris', details: null } } });
    const error = await apiRequest('/users', { method: 'POST', json: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'EMAIL_TAKEN', message: 'Déjà pris' });
  });

  it('sur un 401, rafraîchit la session puis rejoue la requête avec le nouveau jeton', async () => {
    let attempt = 0;
    const api = mockApi({
      'GET /api/users': (request) => {
        attempt += 1;
        return request.headers.get('Authorization') === 'Bearer new-token'
          ? { body: { ok: true } }
          : { status: 401, body: { code: 'UNAUTHENTICATED', message: 'Authentification requise.' } };
      },
      'POST /api/auth/refresh': { body: refreshed },
    });

    await expect(apiRequest('/users')).resolves.toEqual({ ok: true });

    expect(attempt).toBe(2);
    expect(api.calls('POST /api/auth/refresh')).toHaveLength(1);
    expect(sessionStore.getState().accessToken).toBe('new-token');
  });

  it('plusieurs requêtes qui expirent en même temps partagent un seul rafraîchissement', async () => {
    const api = mockApi({
      'GET /api/a': (r) => (r.headers.get('Authorization') === 'Bearer new-token' ? { body: 'a' } : { status: 401, body: { code: 'UNAUTHENTICATED', message: '' } }),
      'GET /api/b': (r) => (r.headers.get('Authorization') === 'Bearer new-token' ? { body: 'b' } : { status: 401, body: { code: 'UNAUTHENTICATED', message: '' } }),
      'POST /api/auth/refresh': { body: refreshed },
    });
    await expect(Promise.all([apiRequest('/a'), apiRequest('/b')])).resolves.toEqual(['a', 'b']);
    expect(api.calls('POST /api/auth/refresh')).toHaveLength(1);
  });

  it('si le rafraîchissement échoue, ferme la session et renvoie l\'erreur 401', async () => {
    mockApi({
      'GET /api/users': { status: 401, body: { code: 'UNAUTHENTICATED', message: 'Authentification requise.' } },
      'POST /api/auth/refresh': { status: 401, body: { code: 'SESSION_EXPIRED', message: 'Expirée' } },
    });
    await expect(apiRequest('/users')).rejects.toMatchObject({ status: 401 });
    expect(sessionStore.getState().status).toBe('anonymous');
    expect(sessionStore.getState().accessToken).toBeNull();
  });

  it('auth:false n\'envoie pas de jeton et ne tente pas de rafraîchissement (mauvais mot de passe)', async () => {
    const api = mockApi({
      'POST /api/auth/login': { status: 401, body: { code: 'INVALID_CREDENTIALS', message: 'E-mail ou mot de passe incorrect.' } },
    });
    await expect(apiRequest('/auth/login', { method: 'POST', json: {}, auth: false })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0]?.headers.get('Authorization')).toBeNull();
    expect(sessionStore.getState().status).toBe('authenticated');
  });

  it('un envoi de fichier laisse le navigateur fixer le Content-Type', async () => {
    const api = mockApi({ 'POST /api/users/import': { body: {} } });
    const form = new FormData();
    form.append('file', new File(['a'], 'a.csv'));
    await apiRequest('/users/import', { method: 'POST', form });
    expect(api.requests[0]?.headers.get('Content-Type')).toBeNull();
    expect(api.requests[0]?.body).toBeInstanceOf(FormData);
  });
});

describe('refreshSession', () => {
  it('réussit : installe la session et renvoie true', async () => {
    sessionStore.reset();
    mockApi({ 'POST /api/auth/refresh': { body: refreshed } });
    await expect(refreshSession()).resolves.toBe(true);
    expect(sessionStore.getState()).toMatchObject({ status: 'authenticated', accessToken: 'new-token' });
  });

  it('API injoignable : repasse en anonyme sans lever d\'exception', async () => {
    sessionStore.reset();
    const { vi } = await import('vitest');
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(refreshSession()).resolves.toBe(false);
    expect(sessionStore.getState().status).toBe('anonymous');
  });
});
