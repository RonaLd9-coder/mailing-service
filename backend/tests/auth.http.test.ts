import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { TEST_PASSWORD } from './helpers/fakes';
import { buildTestApp } from './helpers/testApp';

const BCRYPT_PREFIX = /\$2[aby]\$/;

function setCookies(response: Response): string[] {
  return (response.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
}

function refreshCookie(response: Response): string {
  const cookie = setCookies(response).find((item) => item.startsWith('refresh_token='));
  if (!cookie) throw new Error('cookie refresh_token absent');
  return cookie;
}

/** « refresh_token=valeur », prêt à être renvoyé dans l'en-tête Cookie. */
function cookiePair(response: Response): string {
  return refreshCookie(response).split(';')[0] ?? '';
}

function login(app: Express, email: string, password: string = TEST_PASSWORD) {
  return request(app).post('/api/auth/login').send({ email, password });
}

describe('POST /api/auth/login', () => {
  it('renvoie le jeton, le profil et pose un cookie de rafraîchissement sécurisé (RG04)', async () => {
    const { app, addUser } = buildTestApp();
    const user = await addUser({ email: 'awa@test.local', roles: ['ELEVE'] });

    const response = await login(app, 'awa@test.local');

    expect(response.status).toBe(200);
    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.expiresIn).toBe(900);
    expect(response.body.user).toEqual({
      id: user.id,
      email: 'awa@test.local',
      firstName: 'Awa',
      lastName: 'Diallo',
      roles: ['ELEVE'],
    });
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
    expect(JSON.stringify(response.body)).not.toMatch(BCRYPT_PREFIX);
    expect(response.headers['cache-control']).toBe('no-store');

    const cookie = refreshCookie(response);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/auth/);
    expect(cookie).toMatch(/Expires=/);
    expect(cookie).not.toMatch(/Secure/i);
  });

  it('ajoute Secure au cookie quand COOKIE_SECURE est activé (HTTPS)', async () => {
    const { app, addUser } = buildTestApp({ cookieSecure: true });
    await addUser({ email: 'awa@test.local' });

    const response = await login(app, 'awa@test.local');

    expect(refreshCookie(response)).toMatch(/Secure/i);
  });

  it('normalise la casse et les espaces de l\'e-mail', async () => {
    const { app, addUser } = buildTestApp();
    await addUser({ email: 'awa@test.local' });
    const response = await login(app, '  AWA@Test.LOCAL ');
    expect(response.status).toBe(200);
  });

  it('refuse un format invalide avec le détail par champ (400)', async () => {
    const { app } = buildTestApp();
    const response = await request(app).post('/api/auth/login').send({ email: 'pas-un-email', password: '' });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(response.body.details).toEqual(
      expect.arrayContaining([
        { path: 'email', message: 'Adresse e-mail invalide.' },
        { path: 'password', message: 'Le mot de passe est obligatoire.' },
      ]),
    );
  });

  it('refuse un corps vide (400)', async () => {
    const { app } = buildTestApp();
    const response = await request(app).post('/api/auth/login').send({});
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
  });

  it('renvoie 401 au format standard pour de mauvais identifiants', async () => {
    const { app, addUser } = buildTestApp();
    await addUser({ email: 'awa@test.local' });

    const response = await login(app, 'awa@test.local', 'mauvais');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      code: 'INVALID_CREDENTIALS',
      message: 'E-mail ou mot de passe incorrect.',
      details: null,
    });
    expect(setCookies(response)).toHaveLength(0);
  });

  it('renvoie 403 ACCOUNT_DISABLED pour un compte désactivé (RG06)', async () => {
    const { app, addUser } = buildTestApp();
    await addUser({ email: 'awa@test.local', status: 'DISABLED' });

    const response = await login(app, 'awa@test.local');

    expect(response.status).toBe(403);
    expect(response.body.code).toBe('ACCOUNT_DISABLED');
    expect(setCookies(response)).toHaveLength(0);
  });
});

describe('GET /api/me (route protégée)', () => {
  it('refuse une requête sans jeton (401)', async () => {
    const { app } = buildTestApp();
    const response = await request(app).get('/api/me');
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHENTICATED');
  });

  it('refuse un schéma d\'autorisation incorrect et un jeton invalide (401)', async () => {
    const { app } = buildTestApp();
    const wrongScheme = await request(app).get('/api/me').set('Authorization', 'Token abc');
    const garbage = await request(app).get('/api/me').set('Authorization', 'Bearer abc');
    expect(wrongScheme.status).toBe(401);
    expect(wrongScheme.body.code).toBe('UNAUTHENTICATED');
    expect(garbage.status).toBe(401);
    expect(garbage.body.code).toBe('INVALID_TOKEN');
  });

  it('renvoie le profil avec un jeton valide, sans donnée sensible', async () => {
    const { app, addUser } = buildTestApp();
    await addUser({ email: 'awa@test.local', roles: ['PROFESSEUR'] });
    const session = await login(app, 'awa@test.local');

    const response = await request(app).get('/api/me').set('Authorization', `Bearer ${session.body.accessToken}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({ email: 'awa@test.local', roles: ['PROFESSEUR'] });
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
  });

  it("refuse l'accès dès que le compte est désactivé, sans attendre l'expiration du jeton", async () => {
    const { app, addUser, users } = buildTestApp();
    const user = await addUser({ email: 'awa@test.local' });
    const session = await login(app, 'awa@test.local');

    users.setStatus(user.id, 'DISABLED');

    const response = await request(app).get('/api/me').set('Authorization', `Bearer ${session.body.accessToken}`);
    expect(response.status).toBe(401);
  });
});

describe('POST /api/auth/refresh', () => {
  it('renouvelle la session avec le cookie et remplace le cookie (rotation)', async () => {
    const { app, addUser } = buildTestApp();
    await addUser({ email: 'awa@test.local' });
    const loginResponse = await login(app, 'awa@test.local');

    const response = await request(app).post('/api/auth/refresh').set('Cookie', cookiePair(loginResponse));

    expect(response.status).toBe(200);
    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.user.email).toBe('awa@test.local');
    expect(cookiePair(response)).not.toBe(cookiePair(loginResponse));
    expect(refreshCookie(response)).toMatch(/HttpOnly/i);
  });

  it('refuse le rejeu de l\'ancien cookie et supprime le cookie côté navigateur', async () => {
    const { app, addUser } = buildTestApp();
    await addUser({ email: 'awa@test.local' });
    const loginResponse = await login(app, 'awa@test.local');
    const oldCookie = cookiePair(loginResponse);
    await request(app).post('/api/auth/refresh').set('Cookie', oldCookie).expect(200);

    const replay = await request(app).post('/api/auth/refresh').set('Cookie', oldCookie);

    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('SESSION_EXPIRED');
    expect(refreshCookie(replay)).toMatch(/^refresh_token=;/);
    expect(refreshCookie(replay)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('refuse une requête sans cookie (401)', async () => {
    const { app } = buildTestApp();
    const response = await request(app).post('/api/auth/refresh');
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('SESSION_EXPIRED');
  });
});

describe('POST /api/auth/logout', () => {
  it('révoque la session, supprime le cookie et répond 204', async () => {
    const { app, addUser } = buildTestApp();
    await addUser({ email: 'awa@test.local' });
    const loginResponse = await login(app, 'awa@test.local');
    const cookie = cookiePair(loginResponse);

    const response = await request(app).post('/api/auth/logout').set('Cookie', cookie);

    expect(response.status).toBe(204);
    expect(refreshCookie(response)).toMatch(/Expires=Thu, 01 Jan 1970/);
    await request(app).post('/api/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('répond 204 même sans session (opération idempotente)', async () => {
    const { app } = buildTestApp();
    await request(app).post('/api/auth/logout').expect(204);
  });
});

describe('limitation de débit sur la connexion', () => {
  it('bloque après trop d\'échecs (429) sans bloquer les autres comptes', async () => {
    const { app, addUser } = buildTestApp({ loginLimit: 3 });
    await addUser({ email: 'victime@test.local' });
    await addUser({ email: 'autre@test.local' });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await login(app, 'victime@test.local', 'mauvais').expect(401);
    }
    const blocked = await login(app, 'victime@test.local', 'mauvais');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('TOO_MANY_REQUESTS');

    // Même le bon mot de passe est refusé tant que la fenêtre n'est pas écoulée.
    await login(app, 'victime@test.local').expect(429);
    // Un autre compte, depuis la même adresse, n'est pas touché.
    await login(app, 'autre@test.local').expect(200);
  });

  it('ne compte pas les connexions réussies', async () => {
    const { app, addUser } = buildTestApp({ loginLimit: 2 });
    await addUser({ email: 'awa@test.local' });

    for (let attempt = 0; attempt < 6; attempt += 1) {
      await login(app, 'awa@test.local').expect(200);
    }
  });
});

describe('limitation de débit sur le rafraîchissement', () => {
  it('renvoie 429 au-delà de la limite', async () => {
    const { app } = buildTestApp({ refreshLimit: 2 });
    await request(app).post('/api/auth/refresh').expect(401);
    await request(app).post('/api/auth/refresh').expect(401);
    const blocked = await request(app).post('/api/auth/refresh');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('TOO_MANY_REQUESTS');
  });
});
