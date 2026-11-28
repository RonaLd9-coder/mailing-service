import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { buildAuthKit, TEST_ACCESS_SECRET, TEST_PASSWORD, type AuthKit } from './helpers/fakes';

const BCRYPT_PREFIX = /\$2[aby]\$/;

describe('AuthService.login', () => {
  let kit: AuthKit;

  beforeEach(() => {
    kit = buildAuthKit();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('connecte un utilisateur actif sans jamais exposer le hash du mot de passe', async () => {
    const user = await kit.addUser({ email: 'awa@test.local', roles: ['ELEVE', 'PROFESSEUR'] });

    const session = await kit.service.login(' Awa@Test.Local ', TEST_PASSWORD, 'jest');

    expect(session.user).toEqual({
      id: user.id,
      email: 'awa@test.local',
      firstName: 'Awa',
      lastName: 'Diallo',
      roles: ['ELEVE', 'PROFESSEUR'],
    });
    const serialized = JSON.stringify(session);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toMatch(BCRYPT_PREFIX);
    expect(kit.tokens.verifyAccessToken(session.accessToken)).toBe(user.id);
    expect(session.expiresIn).toBe(900);
    expect(kit.users.lastLogins.get(user.id)).toEqual(kit.clock.now());
  });

  it("stocke uniquement l'empreinte du jeton de rafraîchissement, valable 7 jours (RG04)", async () => {
    const user = await kit.addUser();

    const session = await kit.service.login(user.email, TEST_PASSWORD, 'Mozilla/5.0');

    expect(kit.refreshStore.rows).toHaveLength(1);
    const stored = kit.refreshStore.rows[0];
    expect(stored?.tokenHash).toBe(kit.tokens.hashRefreshToken(session.refreshToken));
    expect(stored?.tokenHash).not.toBe(session.refreshToken);
    expect(stored?.userAgent).toBe('Mozilla/5.0');
    expect(stored?.expiresAt.getTime()).toBe(kit.clock.now().getTime() + 7 * 24 * 60 * 60 * 1000);
    expect(session.refreshExpiresAt).toEqual(stored?.expiresAt);
  });

  it('refuse un mauvais mot de passe', async () => {
    const user = await kit.addUser();
    await expect(kit.service.login(user.email, 'mauvais', 'jest')).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });
    expect(kit.refreshStore.rows).toHaveLength(0);
  });

  it("renvoie exactement la même erreur pour un e-mail inconnu (pas d'énumération des comptes)", async () => {
    const user = await kit.addUser();
    const wrongPassword = await kit.service.login(user.email, 'mauvais', 'jest').catch((error: unknown) => error);
    const unknownEmail = await kit.service.login('inconnu@test.local', 'mauvais', 'jest').catch((error: unknown) => error);

    expect(unknownEmail).toMatchObject({
      statusCode: 401,
      code: (wrongPassword as { code: string }).code,
      message: (wrongPassword as { message: string }).message,
    });
  });

  it("compare quand même un hash lorsque l'e-mail est inconnu (temps de réponse constant)", async () => {
    const compare = jest.spyOn(bcrypt, 'compare');
    await expect(kit.service.login('inconnu@test.local', 'x', 'jest')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(compare).toHaveBeenCalledTimes(1);
  });

  it("refuse un compte invité qui n'a pas encore choisi de mot de passe (RG03)", async () => {
    const user = await kit.addUser({ status: 'INVITED', password: null });
    await expect(kit.service.login(user.email, TEST_PASSWORD, 'jest')).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });
  });

  it('refuse un compte DISABLED avec le bon mot de passe (RG06)', async () => {
    const user = await kit.addUser({ status: 'DISABLED' });
    await expect(kit.service.login(user.email, TEST_PASSWORD, 'jest')).rejects.toMatchObject({
      statusCode: 403,
      code: 'ACCOUNT_DISABLED',
    });
    expect(kit.refreshStore.rows).toHaveLength(0);
  });

  it("ne révèle pas qu'un compte est désactivé si le mot de passe est faux", async () => {
    const user = await kit.addUser({ status: 'DISABLED' });
    await expect(kit.service.login(user.email, 'mauvais', 'jest')).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });
  });
});

describe('AuthService.refresh', () => {
  let kit: AuthKit;

  beforeEach(() => {
    kit = buildAuthKit();
  });

  it('remplace le jeton à chaque rafraîchissement (rotation) et refuse un jeton déjà utilisé', async () => {
    const user = await kit.addUser();
    const first = await kit.service.login(user.email, TEST_PASSWORD, 'jest');

    const second = await kit.service.refresh(first.refreshToken, 'jest');

    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(second.user.id).toBe(user.id);
    expect(kit.tokens.verifyAccessToken(second.accessToken)).toBe(user.id);
    await expect(kit.service.refresh(first.refreshToken, 'jest')).rejects.toMatchObject({
      statusCode: 401,
      code: 'SESSION_EXPIRED',
    });
    await expect(kit.service.refresh(second.refreshToken, 'jest')).resolves.toBeDefined();
  });

  it("n'accepte qu'un seul de deux rafraîchissements simultanés avec le même jeton", async () => {
    const user = await kit.addUser();
    const session = await kit.service.login(user.email, TEST_PASSWORD, 'jest');

    const results = await Promise.allSettled([
      kit.service.refresh(session.refreshToken, 'jest'),
      kit.service.refresh(session.refreshToken, 'jest'),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
  });

  it('refuse un jeton expiré après 7 jours', async () => {
    const user = await kit.addUser();
    const session = await kit.service.login(user.email, TEST_PASSWORD, 'jest');

    kit.clock.advanceDays(8);

    await expect(kit.service.refresh(session.refreshToken, 'jest')).rejects.toMatchObject({
      code: 'SESSION_EXPIRED',
    });
  });

  it('refuse un jeton inconnu ou absent', async () => {
    await expect(kit.service.refresh('jeton-inconnu', 'jest')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    await expect(kit.service.refresh(undefined, 'jest')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
  });

  it('refuse et révoque la session si le compte a été désactivé entre-temps', async () => {
    const user = await kit.addUser();
    const session = await kit.service.login(user.email, TEST_PASSWORD, 'jest');

    kit.users.setStatus(user.id, 'DISABLED');

    await expect(kit.service.refresh(session.refreshToken, 'jest')).rejects.toMatchObject({
      code: 'SESSION_EXPIRED',
    });
    expect(kit.refreshStore.rows.every((row) => row.revokedAt !== null)).toBe(true);
  });
});

describe('AuthService.logout', () => {
  let kit: AuthKit;

  beforeEach(() => {
    kit = buildAuthKit();
  });

  it('révoque uniquement le jeton de cet appareil (RG05)', async () => {
    const user = await kit.addUser();
    const phone = await kit.service.login(user.email, TEST_PASSWORD, 'phone');
    const laptop = await kit.service.login(user.email, TEST_PASSWORD, 'laptop');

    await kit.service.logout(phone.refreshToken);

    await expect(kit.service.refresh(phone.refreshToken, 'phone')).rejects.toMatchObject({
      code: 'SESSION_EXPIRED',
    });
    await expect(kit.service.refresh(laptop.refreshToken, 'laptop')).resolves.toBeDefined();
  });

  it('ne plante pas sans jeton ou avec un jeton inconnu', async () => {
    await expect(kit.service.logout(undefined)).resolves.toBeUndefined();
    await expect(kit.service.logout('inconnu')).resolves.toBeUndefined();
  });
});

describe('AuthService.authenticate', () => {
  let kit: AuthKit;

  beforeEach(() => {
    kit = buildAuthKit();
  });

  it("renvoie l'utilisateur courant et prend en compte un changement de rôle immédiatement", async () => {
    const user = await kit.addUser({ roles: ['ELEVE'] });
    const { token } = kit.tokens.signAccessToken(user.id);

    await expect(kit.service.authenticate(token)).resolves.toMatchObject({ id: user.id, roles: ['ELEVE'] });

    kit.users.setRoles(user.id, ['ELEVE', 'PROFESSEUR']);

    await expect(kit.service.authenticate(token)).resolves.toMatchObject({ roles: ['ELEVE', 'PROFESSEUR'] });
  });

  it("coupe immédiatement l'accès d'un compte désactivé, même avec un jeton encore valide", async () => {
    const user = await kit.addUser();
    const { token } = kit.tokens.signAccessToken(user.id);

    kit.users.setStatus(user.id, 'DISABLED');

    await expect(kit.service.authenticate(token)).rejects.toMatchObject({ statusCode: 401, code: 'UNAUTHENTICATED' });
  });

  it('refuse un jeton expiré avec le code TOKEN_EXPIRED', async () => {
    const user = await kit.addUser();
    const expired = jwt.sign({ exp: Math.floor(Date.now() / 1000) - 60 }, TEST_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: user.id,
      issuer: 'mailing-service',
    });
    await expect(kit.service.authenticate(expired)).rejects.toMatchObject({ statusCode: 401, code: 'TOKEN_EXPIRED' });
  });

  it('refuse les jetons falsifiés ou mal formés avec le code INVALID_TOKEN', async () => {
    const user = await kit.addUser();
    const otherSecret = jwt.sign({}, 'un-autre-secret-un-autre-secret-0123456789', {
      algorithm: 'HS256',
      subject: user.id,
      issuer: 'mailing-service',
    });
    const algNone = jwt.sign({}, '', { algorithm: 'none', subject: user.id, issuer: 'mailing-service' });
    const noSubject = jwt.sign({}, TEST_ACCESS_SECRET, { algorithm: 'HS256', issuer: 'mailing-service' });
    const wrongIssuer = jwt.sign({}, TEST_ACCESS_SECRET, { algorithm: 'HS256', subject: user.id, issuer: 'autre' });

    for (const token of [otherSecret, algNone, noSubject, wrongIssuer, 'pas-un-jeton']) {
      await expect(kit.service.authenticate(token)).rejects.toMatchObject({
        statusCode: 401,
        code: 'INVALID_TOKEN',
      });
    }
  });

  it('refuse un jeton valide dont le compte a été supprimé', async () => {
    const { token } = kit.tokens.signAccessToken('00000000-0000-4000-8000-999999999999');
    await expect(kit.service.authenticate(token)).rejects.toMatchObject({ statusCode: 401 });
  });
});
