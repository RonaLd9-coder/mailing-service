import type { PrismaClient } from '@prisma/client';
import { ROLE_CODES, type RoleCode } from '../../src/domain/roles';
import { DirectoryRepository } from '../../src/repositories/DirectoryRepository';
import { disconnectPrisma } from '../../src/repositories/prismaClient';
import { SendRuleRepository } from '../../src/repositories/SendRuleRepository';
import { SettingsRepository } from '../../src/repositories/SettingsRepository';
import { TagRepository } from '../../src/repositories/TagRepository';
import { UserRepository } from '../../src/repositories/UserRepository';
import { RecipientResolver } from '../../src/services/RecipientResolver';
import { createTestPrisma, resetDatabase } from './helpers';

describe('annuaire et résolution des destinataires avec la vraie base PostgreSQL', () => {
  let prisma: PrismaClient;
  const users = new UserRepository();
  const tags = new TagRepository();
  const directory = new DirectoryRepository();
  const sendRules = new SendRuleRepository();
  const settings = new SettingsRepository();
  const resolver = new RecipientResolver(directory, sendRules, settings);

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
    const roles = await prisma.role.findMany();
    const id = (code: RoleCode) => roles.find((role) => role.code === code)?.id as string;
    // Même matrice que le seed.
    await prisma.sendRule.createMany({
      data: [
        { fromRoleId: id('ELEVE'), toRoleId: id('ELEVE') },
        { fromRoleId: id('ELEVE'), toRoleId: id('PROFESSEUR') },
        { fromRoleId: id('ELEVE'), toRoleId: id('ADMINISTRATION') },
        ...(['PROFESSEUR', 'ADMINISTRATION', 'ADMIN'] as const).flatMap((from) =>
          ROLE_CODES.map((to) => ({ fromRoleId: id(from), toRoleId: id(to) })),
        ),
      ],
    });
  });

  async function newUser(
    email: string,
    firstName: string,
    lastName: string,
    roles: RoleCode[],
    status: 'ACTIVE' | 'INVITED' | 'DISABLED' = 'ACTIVE',
  ) {
    const user = await users.create({ email, firstName, lastName, roles });
    if (status !== 'INVITED') {
      await prisma.user.update({ where: { id: user.id }, data: { status } });
    }
    return user;
  }

  it('SendRuleRepository : renvoie la matrice avec les codes de rôle', async () => {
    const rules = await sendRules.listRules();
    expect(rules).toHaveLength(3 + 3 * 4);
    expect(rules.filter((rule) => rule.from === 'ELEVE').map((rule) => rule.to).sort()).toEqual([
      'ADMINISTRATION',
      'ELEVE',
      'PROFESSEUR',
    ]);
  });

  it('SettingsRepository : valeur numérique, valeur par défaut si absente ou invalide', async () => {
    await prisma.systemSetting.createMany({
      data: [
        { key: 'studentMaxRecipients', value: 3 },
        { key: 'texte', value: 'abc' },
        { key: 'negatif', value: -1 },
      ],
    });
    expect(await settings.getNumber('studentMaxRecipients', 5)).toBe(3);
    expect(await settings.getNumber('texte', 7)).toBe(7);
    expect(await settings.getNumber('negatif', 7)).toBe(7);
    expect(await settings.getNumber('absent', 9)).toBe(9);
  });

  it('searchActiveUsers : statut, rôles, exclusion, mots multiples, insensible à la casse, limite, tri', async () => {
    const me = await newUser('me@test.local', 'Moi', 'Même', ['ELEVE']);
    await newUser('a@test.local', 'Awa', 'Diallo', ['ELEVE']);
    await newUser('b@test.local', 'Ben', 'Camara', ['PROFESSEUR']);
    await newUser('c@test.local', 'Cheikh', 'Admin', ['ADMIN']);
    await newUser('d@test.local', 'Dina', 'Off', ['ELEVE'], 'DISABLED');
    await newUser('e@test.local', 'Eli', 'Invité', ['ELEVE'], 'INVITED');

    const student = await directory.searchActiveUsers({ roles: ['ELEVE', 'PROFESSEUR', 'ADMINISTRATION'], excludeUserId: me.id, limit: 50 });
    expect(student.map((u) => u.lastName)).toEqual(['Camara', 'Diallo']);

    const all = await directory.searchActiveUsers({ roles: [...ROLE_CODES], excludeUserId: me.id, limit: 50 });
    expect(all.map((u) => u.lastName)).toEqual(['Admin', 'Camara', 'Diallo']);

    expect((await directory.searchActiveUsers({ q: 'AWA dia', roles: [...ROLE_CODES], excludeUserId: me.id, limit: 50 })).map((u) => u.firstName)).toEqual(['Awa']);
    expect(await directory.searchActiveUsers({ q: 'inconnu', roles: [...ROLE_CODES], excludeUserId: me.id, limit: 50 })).toEqual([]);
    expect(await directory.searchActiveUsers({ roles: [], excludeUserId: me.id, limit: 50 })).toEqual([]);
    expect(await directory.searchActiveUsers({ roles: [...ROLE_CODES], excludeUserId: me.id, limit: 1 })).toHaveLength(1);
  });

  it('findUsersByIds, listGroups, findGroupsByIds, listActiveGroupMembers', async () => {
    const admin = await newUser('admin@test.local', 'Root', 'Admin', ['ADMIN']);
    const active = await newUser('a@test.local', 'Awa', 'Diallo', ['ELEVE']);
    const disabled = await newUser('d@test.local', 'Dina', 'Off', ['ELEVE'], 'DISABLED');
    const tag = await tags.create({ name: 'Groupe 2', description: 'Les G2', roleCode: 'ELEVE', createdById: admin.id });
    await users.addTag(active.id, tag.id);
    await users.addTag(disabled.id, tag.id);

    const found = await directory.findUsersByIds([active.id, disabled.id, '99999999-9999-4999-8999-999999999999']);
    expect(found.map((u) => [u.id, u.status])).toEqual(
      expect.arrayContaining([[active.id, 'ACTIVE'], [disabled.id, 'DISABLED']]),
    );
    expect(found).toHaveLength(2);
    expect(found.find((u) => u.id === active.id)?.tags).toEqual([{ id: tag.id, name: 'Groupe 2' }]);
    expect(await directory.findUsersByIds([])).toEqual([]);

    expect(await directory.listGroups()).toEqual([
      { id: tag.id, name: 'Groupe 2', description: 'Les G2', roleCode: 'ELEVE', memberCount: 1 },
    ]);
    expect(await directory.findGroupsByIds([tag.id])).toEqual([{ id: tag.id, name: 'Groupe 2', roleCode: 'ELEVE' }]);
    expect(await directory.findGroupsByIds([])).toEqual([]);

    const members = await directory.listActiveGroupMembers([tag.id]);
    expect(members.map((m) => m.user.id)).toEqual([active.id]);
    expect(await directory.listActiveGroupMembers([])).toEqual([]);
  });

  it('RecipientResolver de bout en bout : groupe développé, désactivés ignorés, élève limité', async () => {
    const admin = await newUser('admin@test.local', 'Root', 'Admin', ['ADMIN']);
    const teacher = await newUser('prof@test.local', 'Moussa', 'Ba', ['PROFESSEUR']);
    const students = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((n) => newUser(`s${n}@test.local`, `Eleve${n}`, `Nom${n}`, ['ELEVE'])),
    );
    const gone = await newUser('gone@test.local', 'Gone', 'Off', ['ELEVE'], 'DISABLED');
    const tag = await tags.create({ name: 'ASR', description: null, roleCode: 'ELEVE', createdById: admin.id });
    for (const member of [...students, gone]) {
      await users.addTag(member.id, tag.id);
    }

    const group = await resolver.resolve({ id: teacher.id, roles: ['PROFESSEUR'] }, { to: [{ tagId: tag.id }], cc: [], bcc: [] });
    expect(group.total).toBe(6);
    expect(group.groups).toEqual([{ tagId: tag.id, name: 'ASR', count: 6 }]);

    const student = students[0]!;
    await expect(
      resolver.resolve({ id: student.id, roles: ['ELEVE'] }, { to: [{ userId: admin.id }], cc: [], bcc: [] }),
    ).rejects.toMatchObject({ code: 'RECIPIENT_FORBIDDEN' });
    await expect(
      resolver.resolve({ id: student.id, roles: ['ELEVE'] }, { to: [{ tagId: tag.id }], cc: [], bcc: [] }),
    ).rejects.toMatchObject({ code: 'GROUP_FORBIDDEN' });
    await expect(
      resolver.resolve(
        { id: student.id, roles: ['ELEVE'] },
        { to: students.slice(1).map((s) => ({ userId: s.id })), cc: [{ userId: teacher.id }], bcc: [] },
      ),
    ).rejects.toMatchObject({ code: 'TOO_MANY_RECIPIENTS' });
    await expect(
      resolver.resolve({ id: student.id, roles: ['ELEVE'] }, { to: [{ userId: gone.id }], cc: [], bcc: [] }),
    ).rejects.toMatchObject({ code: 'RECIPIENT_NOT_FOUND' });
  });
});
