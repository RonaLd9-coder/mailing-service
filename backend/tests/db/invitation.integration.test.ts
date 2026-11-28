import type { PrismaClient } from '@prisma/client';
import { ROLE_CODES } from '../../src/domain/roles';
import { InvitationRepository } from '../../src/repositories/InvitationRepository';
import { disconnectPrisma } from '../../src/repositories/prismaClient';
import { sha256Hex } from '../../src/utils/tokens';
import { createTestPrisma, resetDatabase } from './helpers';

const NOW = new Date('2026-11-21T08:00:00.000Z');
const IN_7_DAYS = new Date('2026-11-28T08:00:00.000Z');

describe('invitations avec la vraie base PostgreSQL', () => {
  let prisma: PrismaClient;
  const repository = new InvitationRepository();
  let userId: string;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await disconnectPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await prisma.role.createMany({ data: ROLE_CODES.map((code) => ({ code, label: code })) });
    const user = await prisma.user.create({
      data: { email: 'eleve@test.local', firstName: 'Awa', lastName: 'Diallo', status: 'INVITED' },
    });
    userId = user.id;
  });

  async function invite(token: string, expiresAt = IN_7_DAYS, now = NOW) {
    return repository.replacePending({ userId, tokenHash: sha256Hex(token), expiresAt, createdById: null, now });
  }

  it('replacePending expire le lien précédent et crée le nouveau', async () => {
    await invite('premier');
    await invite('second');

    const rows = await prisma.invitation.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows[0]?.expiresAt.getTime()).toBe(NOW.getTime());
    expect(rows[1]?.expiresAt.getTime()).toBe(IN_7_DAYS.getTime());
    expect(rows[1]?.tokenHash).toBe(sha256Hex('second'));
  });

  it('findByTokenHash et findById renvoient le compte lié, sans hash de mot de passe', async () => {
    const { id } = await invite('abc');
    const byHash = await repository.findByTokenHash(sha256Hex('abc'));
    const byId = await repository.findById(id);
    expect(byHash).toEqual(byId);
    expect(byHash?.user).toEqual({
      id: userId,
      email: 'eleve@test.local',
      firstName: 'Awa',
      lastName: 'Diallo',
      status: 'INVITED',
    });
    expect(await repository.findByTokenHash(sha256Hex('inconnu'))).toBeNull();
  });

  it("consume active le compte, enregistre le mot de passe et révoque les sessions", async () => {
    await invite('abc');
    await prisma.refreshToken.create({
      data: { userId, tokenHash: 'session-1', expiresAt: IN_7_DAYS },
    });

    const result = await repository.consume({ tokenHash: sha256Hex('abc'), now: NOW, passwordHash: 'hash-bcrypt' });

    expect(result).toEqual({ userId });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.status).toBe('ACTIVE');
    expect(user.passwordHash).toBe('hash-bcrypt');
    expect(user.emailVerifiedAt?.getTime()).toBe(NOW.getTime());
    const invitation = await prisma.invitation.findFirstOrThrow({ where: { userId } });
    expect(invitation.usedAt?.getTime()).toBe(NOW.getTime());
    expect(await prisma.refreshToken.count({ where: { userId, revokedAt: null } })).toBe(0);
  });

  it('consume refuse un lien déjà utilisé, expiré ou un compte désactivé, sans rien modifier', async () => {
    await invite('utilise');
    await repository.consume({ tokenHash: sha256Hex('utilise'), now: NOW, passwordHash: 'h1' });
    expect(await repository.consume({ tokenHash: sha256Hex('utilise'), now: NOW, passwordHash: 'h2' })).toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash).toBe('h1');

    await invite('expire', new Date('2026-11-22T00:00:00.000Z'));
    const later = new Date('2026-11-23T00:00:00.000Z');
    expect(await repository.consume({ tokenHash: sha256Hex('expire'), now: later, passwordHash: 'h3' })).toBeNull();

    await invite('desactive');
    await prisma.user.update({ where: { id: userId }, data: { status: 'DISABLED' } });
    expect(await repository.consume({ tokenHash: sha256Hex('desactive'), now: NOW, passwordHash: 'h4' })).toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).status).toBe('DISABLED');
  });

  it('deux activations simultanées du même lien : une seule réussit', async () => {
    await invite('course');
    const results = await Promise.all([
      repository.consume({ tokenHash: sha256Hex('course'), now: NOW, passwordHash: 'h-a' }),
      repository.consume({ tokenHash: sha256Hex('course'), now: NOW, passwordHash: 'h-b' }),
    ]);
    expect(results.filter((r) => r !== null)).toHaveLength(1);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(['h-a', 'h-b']).toContain(user.passwordHash);
  });
});
