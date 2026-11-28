import type { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';
import { ROLE_CODES, type RoleCode, type UserStatus } from '../../src/domain/roles';
import { disconnectPrisma } from '../../src/repositories/prismaClient';
import { RefreshTokenRepository } from '../../src/repositories/RefreshTokenRepository';
import { UserRepository } from '../../src/repositories/UserRepository';
import { AuthService } from '../../src/services/AuthService';
import { TokenService } from '../../src/services/TokenService';
import { createTestPrisma, resetDatabase } from './helpers';

const PASSWORD = 'Secret123!';

describe('authentification avec la vraie base PostgreSQL', () => {
  let prisma: PrismaClient;
  let service: AuthService;
  let tokens: TokenService;
  let roleIds: Record<string, string>;

  async function createUser(email: string, roles: RoleCode[], status: UserStatus = 'ACTIVE') {
    return prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        firstName: 'Awa',
        lastName: 'Diallo',
        status,
        roles: { create: roles.map((code) => ({ roleId: roleIds[code] as string })) },
      },
    });
  }

  beforeAll(() => {
    prisma = createTestPrisma();
    tokens = new TokenService({
      accessSecret: 'test-access-secret-test-access-secret-0123456789',
      refreshSecret: 'test-refresh-secret-test-refresh-secret-0123456789',
      accessTtlSeconds: 900,
    });
    service = new AuthService(new UserRepository(), new RefreshTokenRepository(), tokens, {
      refreshTtlDays: 7,
      bcryptRounds: 4,
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await disconnectPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await prisma.role.createMany({ data: ROLE_CODES.map((code) => ({ code, label: code })) });
    const roles = await prisma.role.findMany();
    roleIds = Object.fromEntries(roles.map((role) => [role.code, role.id]));
  });

  it('connexion, rotation du jeton puis déconnexion', async () => {
    const user = await createUser('awa@test.local', ['ELEVE']);

    const first = await service.login('awa@test.local', PASSWORD, 'jest');
    const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toBe(tokens.hashRefreshToken(first.refreshToken));
    expect(rows[0]?.tokenHash).not.toBe(first.refreshToken);
    expect(rows[0]?.revokedAt).toBeNull();

    const second = await service.refresh(first.refreshToken, 'jest');
    const afterRotation = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(afterRotation).toHaveLength(2);
    expect(afterRotation.filter((row) => row.revokedAt !== null)).toHaveLength(1);
    await expect(service.refresh(first.refreshToken, 'jest')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });

    await service.logout(second.refreshToken);
    await expect(service.refresh(second.refreshToken, 'jest')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(await prisma.refreshToken.count({ where: { revokedAt: null } })).toBe(0);
  });

  it("n'accepte qu'un seul de deux rafraîchissements simultanés (rotation atomique en SQL)", async () => {
    await createUser('awa@test.local', ['ELEVE']);
    const session = await service.login('awa@test.local', PASSWORD, 'jest');

    const results = await Promise.allSettled([
      service.refresh(session.refreshToken, 'jest'),
      service.refresh(session.refreshToken, 'jest'),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.refreshToken.count({ where: { revokedAt: null } })).toBe(1);
  });

  it('met à jour lastLoginAt et lit les rôles en base (multi-rôles)', async () => {
    const user = await createUser('awa@test.local', ['ELEVE', 'PROFESSEUR']);

    const session = await service.login('awa@test.local', PASSWORD, 'jest');

    expect([...session.user.roles].sort()).toEqual(['ELEVE', 'PROFESSEUR']);
    const reloaded = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(reloaded.lastLoginAt).not.toBeNull();
  });

  it('refuse les comptes DISABLED et INVITED', async () => {
    await createUser('disabled@test.local', ['ELEVE'], 'DISABLED');
    await prisma.user.create({
      data: { email: 'invited@test.local', firstName: 'Karim', lastName: 'Benali', status: 'INVITED' },
    });

    await expect(service.login('disabled@test.local', PASSWORD, 'jest')).rejects.toMatchObject({
      statusCode: 403,
      code: 'ACCOUNT_DISABLED',
    });
    await expect(service.login('invited@test.local', PASSWORD, 'jest')).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    });
  });

  it('coupe immédiatement un jeton d\'accès valide quand le compte est désactivé', async () => {
    const user = await createUser('awa@test.local', ['ELEVE']);
    const session = await service.login('awa@test.local', PASSWORD, 'jest');
    await expect(service.authenticate(session.accessToken)).resolves.toMatchObject({ id: user.id });

    await prisma.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });

    await expect(service.authenticate(session.accessToken)).rejects.toMatchObject({ statusCode: 401 });
    await expect(service.refresh(session.refreshToken, 'jest')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
  });
});
