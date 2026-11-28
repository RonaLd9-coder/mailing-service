import type { PrismaClient } from '@prisma/client';
import { ROLE_CODES } from '../../src/domain/roles';
import { disconnectPrisma } from '../../src/repositories/prismaClient';
import { AuditRepository } from '../../src/repositories/AuditRepository';
import { UserRepository } from '../../src/repositories/UserRepository';
import { createTestPrisma, resetDatabase } from './helpers';

const NOW = new Date('2026-11-21T08:00:00.000Z');

describe('comptes avec la vraie base PostgreSQL', () => {
  let prisma: PrismaClient;
  const repository = new UserRepository();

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
  });

  const student = { email: 'awa@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE' as const] };

  it('create : compte INVITED avec ses rôles, sans mot de passe', async () => {
    const user = await repository.create({ ...student, roles: ['PROFESSEUR', 'ADMINISTRATION'] });
    expect(user.status).toBe('INVITED');
    expect([...user.roles].sort()).toEqual(['ADMINISTRATION', 'PROFESSEUR']);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).toBeNull();
    expect(JSON.stringify(user)).not.toContain('passwordHash');
  });

  it('create : adresse déjà prise = ConflictError EMAIL_TAKEN, même en cas de création simultanée', async () => {
    await repository.create(student);
    await expect(repository.create(student)).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_TAKEN' });

    const results = await Promise.allSettled([
      repository.create({ ...student, email: 'course@test.local' }),
      repository.create({ ...student, email: 'course@test.local' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: 'EMAIL_TAKEN' });
  });

  it('list : filtres texte, statut, rôle, portée administration, pagination, tri', async () => {
    await repository.create({ ...student, email: 'b@test.local', lastName: 'Zed' });
    await repository.create({ ...student, email: 'a@test.local', lastName: 'Abe', firstName: 'Zoé' });
    await repository.create({ ...student, email: 'p@test.local', lastName: 'Mid', roles: ['PROFESSEUR'] });
    await repository.create({ ...student, email: 'm@test.local', lastName: 'Multi', roles: ['ELEVE', 'ADMINISTRATION'] });
    await repository.create({ ...student, email: 'root@test.local', lastName: 'Root', roles: ['ADMIN'] });
    const base = { manageableOnly: false, page: 1, pageSize: 50 };

    const all = await repository.list(base);
    expect(all.total).toBe(5);
    expect(all.items.map((user) => user.lastName)).toEqual(['Abe', 'Mid', 'Multi', 'Root', 'Zed']);

    expect((await repository.list({ ...base, q: 'ZO' })).items.map((user) => user.email)).toEqual(['a@test.local']);
    expect((await repository.list({ ...base, role: 'PROFESSEUR' })).total).toBe(1);
    expect((await repository.list({ ...base, status: 'ACTIVE' })).total).toBe(0);
    expect((await repository.list({ ...base, manageableOnly: true })).items.map((user) => user.email)).toEqual([
      'a@test.local',
      'p@test.local',
      'b@test.local',
    ]);
    const page = await repository.list({ ...base, page: 2, pageSize: 2 });
    expect(page.total).toBe(5);
    expect(page.items.map((user) => user.lastName)).toEqual(['Multi', 'Root']);
  });

  it('findExistingEmails', async () => {
    await repository.create(student);
    expect(await repository.findExistingEmails(['awa@test.local', 'autre@test.local'])).toEqual(new Set(['awa@test.local']));
    expect(await repository.findExistingEmails([])).toEqual(new Set());
  });

  it("updateProfile : change le nom ; changer l'e-mail expire les invitations en attente ; e-mail pris = conflit", async () => {
    const user = await repository.create(student);
    await repository.create({ ...student, email: 'autre@test.local' });
    await prisma.invitation.create({
      data: { userId: user.id, tokenHash: 'h1', expiresAt: new Date('2026-11-28T08:00:00.000Z') },
    });

    const renamed = await repository.updateProfile(user.id, { lastName: 'Sow' }, NOW);
    expect(renamed?.user.lastName).toBe('Sow');
    expect(renamed?.invalidatedInvitations).toBe(0);

    const moved = await repository.updateProfile(user.id, { email: 'nouveau@test.local' }, NOW);
    expect(moved?.user.email).toBe('nouveau@test.local');
    expect(moved?.invalidatedInvitations).toBe(1);
    const invitation = await prisma.invitation.findFirstOrThrow({ where: { userId: user.id } });
    expect(invitation.expiresAt.getTime()).toBe(NOW.getTime());

    await expect(repository.updateProfile(user.id, { email: 'autre@test.local' }, NOW)).rejects.toMatchObject({
      code: 'EMAIL_TAKEN',
    });
    expect(await repository.updateProfile('99999999-9999-4999-8999-999999999999', { lastName: 'X' }, NOW)).toBeNull();
  });

  it('disable révoque toutes les sessions ; enable renvoie ACTIVE ou INVITED selon le mot de passe', async () => {
    const active = await repository.create({ ...student, email: 'actif@test.local' });
    await prisma.user.update({ where: { id: active.id }, data: { status: 'ACTIVE', passwordHash: 'hash' } });
    await prisma.refreshToken.create({
      data: { userId: active.id, tokenHash: 's1', expiresAt: new Date('2026-11-28T08:00:00.000Z') },
    });
    const invited = await repository.create({ ...student, email: 'invite@test.local' });

    expect((await repository.disable(active.id, NOW))?.status).toBe('DISABLED');
    expect(await prisma.refreshToken.count({ where: { userId: active.id, revokedAt: null } })).toBe(0);
    await repository.disable(invited.id, NOW);

    expect((await repository.enable(active.id))?.status).toBe('ACTIVE');
    expect((await repository.enable(invited.id))?.status).toBe('INVITED');
    expect(await repository.disable('99999999-9999-4999-8999-999999999999', NOW)).toBeNull();
    expect(await repository.enable('99999999-9999-4999-8999-999999999999')).toBeNull();
  });

  it("AuditRepository : enregistre l'action, les métadonnées JSON et l'adresse IP", async () => {
    const admin = await repository.create({ ...student, email: 'admin@test.local', roles: ['ADMIN'] });
    await new AuditRepository().create({
      actorId: admin.id,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: admin.id,
      metadata: { email: 'x@test.local', roles: ['ELEVE'] },
      ip: '10.0.0.1',
    });
    const row = await prisma.auditLog.findFirstOrThrow();
    expect(row).toMatchObject({ actorId: admin.id, action: 'USER_CREATED', entityType: 'User', ip: '10.0.0.1' });
    expect(row.metadata).toEqual({ email: 'x@test.local', roles: ['ELEVE'] });
  });
});
