import type { PrismaClient } from '@prisma/client';
import { ROLE_CODES } from '../../src/domain/roles';
import { BanRepository } from '../../src/repositories/BanRepository';
import { MessageRepository } from '../../src/repositories/MessageRepository';
import { disconnectPrisma } from '../../src/repositories/prismaClient';
import { UserRepository } from '../../src/repositories/UserRepository';
import { createTestPrisma, resetDatabase } from './helpers';

const HOUR = 60 * 60 * 1000;

describe('bannissements avec la vraie base PostgreSQL', () => {
  let prisma: PrismaClient;
  const users = new UserRepository();
  const bans = new BanRepository();
  const messages = new MessageRepository();
  let adminId: string;
  let studentId: string;
  let otherId: string;
  let teacherId: string;
  const now = new Date('2026-11-25T08:00:00.000Z');
  const at = (hours: number) => new Date(now.getTime() + hours * HOUR);

  const newBan = (userId: string, hours: number, kind: 'MANUAL' | 'AUTO' = 'MANUAL') => ({
    userId,
    kind,
    reason: null,
    startsAt: now,
    endsAt: at(hours),
    createdById: kind === 'MANUAL' ? adminId : null,
  });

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
    adminId = (await users.create({ email: 'admin@test.local', firstName: 'Root', lastName: 'Admin', roles: ['ADMIN'] })).id;
    studentId = (await users.create({ email: 'eve@test.local', firstName: 'Eve', lastName: 'Diallo', roles: ['ELEVE'] })).id;
    otherId = (await users.create({ email: 'ben@test.local', firstName: 'Ben', lastName: 'Ba', roles: ['ELEVE'] })).id;
    teacherId = (await users.create({ email: 'prof@test.local', firstName: 'Moussa', lastName: 'Sow', roles: ['PROFESSEUR'] })).id;
  });

  it('createIfNoActive : crée, puis refuse (null) tant que le ban dure ; accepte quand il est terminé ou levé', async () => {
    const first = await bans.createIfNoActive(newBan(studentId, 2), now);
    expect(first).toMatchObject({ kind: 'MANUAL', liftedAt: null, user: { id: studentId, email: 'eve@test.local' } });
    expect(await bans.createIfNoActive(newBan(studentId, 5), now)).toBeNull();
    expect(await bans.createIfNoActive(newBan(otherId, 5), now)).not.toBeNull();

    // Terminé : on peut en recréer un.
    expect(await bans.createIfNoActive(newBan(studentId, 1), at(3))).not.toBeNull();
    // Levé : idem.
    const lifted = await bans.lift((await bans.findActiveByUser(otherId, now))!.id, adminId, now);
    expect(lifted).not.toBeNull();
    expect(await bans.createIfNoActive(newBan(otherId, 4), now)).not.toBeNull();
  });

  it('createIfNoActive : deux créations simultanées pour le même compte, une seule réussit (verrou consultatif)', async () => {
    const results = await Promise.all([bans.createIfNoActive(newBan(studentId, 2), now), bans.createIfNoActive(newBan(studentId, 3), now)]);
    expect(results.filter((result) => result !== null)).toHaveLength(1);
    expect(await prisma.ban.count({ where: { userId: studentId } })).toBe(1);
  });

  it('findActiveByUser : en cours seulement (ni terminé, ni levé, ni d\'un autre compte)', async () => {
    await bans.createIfNoActive(newBan(studentId, 2), now);
    expect(await bans.findActiveByUser(studentId, at(1))).not.toBeNull();
    expect(await bans.findActiveByUser(studentId, at(2))).toBeNull(); // la date de fin est exclue
    expect(await bans.findActiveByUser(studentId, at(5))).toBeNull();
    expect(await bans.findActiveByUser(otherId, at(1))).toBeNull();
  });

  it('lift : une seule levée réussit, même simultanée ; impossible sur un ban terminé ; renseigne liftedAt et liftedById', async () => {
    const ban = (await bans.createIfNoActive(newBan(studentId, 5), now))!;
    const results = await Promise.all([bans.lift(ban.id, adminId, at(1)), bans.lift(ban.id, adminId, at(1))]);
    expect(results.filter((result) => result !== null)).toHaveLength(1);
    const row = await prisma.ban.findUniqueOrThrow({ where: { id: ban.id } });
    expect(row.liftedAt).toEqual(at(1));
    expect(row.liftedById).toBe(adminId);

    const ended = (await bans.createIfNoActive(newBan(otherId, 1), now))!;
    expect(await bans.lift(ended.id, adminId, at(2))).toBeNull();
    expect(await bans.lift('11111111-1111-4111-8111-111111111111', adminId, now)).toBeNull();
  });

  it('list : filtres en cours / historique / tous, filtre par utilisateur, tri récent d\'abord, pagination', async () => {
    const lifted = (await bans.createIfNoActive(newBan(studentId, 10), now))!;
    await bans.lift(lifted.id, adminId, at(1));
    await bans.createIfNoActive({ ...newBan(studentId, 10), startsAt: at(2), endsAt: at(12) }, at(2));
    await bans.createIfNoActive({ ...newBan(otherId, 1), startsAt: at(1), endsAt: at(2) }, at(1));

    const check = at(3);
    const state = async (value: 'active' | 'history' | 'all', userId?: string) =>
      bans.list({ state: value, userId, now: check, page: 1, pageSize: 50 });

    expect((await state('active')).items.map((ban) => ban.user.id)).toEqual([studentId]);
    expect((await state('history')).total).toBe(2);
    expect((await state('all')).total).toBe(3);
    expect((await state('all', studentId)).items.map((ban) => ban.startsAt)).toEqual([at(2), now]);

    const page = await bans.list({ state: 'all', now: check, page: 2, pageSize: 2 });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(3);
  });

  it('lastStartedAt : début du ban le plus récent, tous types, null sans ban', async () => {
    expect(await bans.lastStartedAt(studentId)).toBeNull();
    await bans.createIfNoActive(newBan(studentId, 1), now);
    await bans.createIfNoActive({ ...newBan(studentId, 5, 'AUTO'), startsAt: at(3), endsAt: at(8) }, at(3));
    expect(await bans.lastStartedAt(studentId)).toEqual(at(3));
  });

  it('countRejectedSince : compte les demandes REJECTED (filtre ou admin) des messages de l\'élève, dans la fenêtre seulement', async () => {
    const recipients = [{ userId: teacherId, type: 'TO' as const, viaTagId: null }];
    const content = (n: number) => ({ subject: `S${n}`, bodyHtml: '<p>x</p>', bodyText: 'x', contentHash: String(n).padStart(64, '0'), recipients });
    const rejected = async (senderId: string, n: number, when: Date) => {
      const message = await messages.send({
        draftId: null,
        senderId,
        parentMessageId: null,
        content: content(n),
        now: when,
        initialStatus: 'REJECTED',
        autoFilterReasons: [{ code: 'FORBIDDEN_WORD', message: 'x' }],
      });
      // Le dépôt date le rejet à l'instant d'envoi ; on le place à la date voulue.
      await prisma.validationRequest.updateMany({ where: { messageId: message.id }, data: { decidedAt: when } });
    };

    await rejected(studentId, 1, at(-30));
    await rejected(studentId, 2, at(-2));
    await rejected(studentId, 3, at(-1));
    await rejected(otherId, 4, at(-1));
    // Un message simplement en attente de validation n'est pas un rejet.
    await messages.send({ draftId: null, senderId: studentId, parentMessageId: null, content: content(5), now: at(-1), initialStatus: 'PENDING_VALIDATION', autoFilterReasons: [] });

    expect(await bans.countRejectedSince(studentId, at(-24))).toBe(2);
    expect(await bans.countRejectedSince(studentId, at(-48))).toBe(3);
    expect(await bans.countRejectedSince(studentId, at(-1))).toBe(1);
    expect(await bans.countRejectedSince(otherId, at(-24))).toBe(1);
    expect(await bans.countRejectedSince(teacherId, at(-24))).toBe(0);
  });

  it('la suppression du compte supprime ses bans (onDelete: Cascade)', async () => {
    await bans.createIfNoActive(newBan(studentId, 5), now);
    await prisma.user.delete({ where: { id: studentId } });
    expect(await prisma.ban.count()).toBe(0);
  });
});
