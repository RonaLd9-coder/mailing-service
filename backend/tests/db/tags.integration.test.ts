import type { PrismaClient } from '@prisma/client';
import { ROLE_CODES } from '../../src/domain/roles';
import { disconnectPrisma } from '../../src/repositories/prismaClient';
import { TagRepository } from '../../src/repositories/TagRepository';
import { UserRepository } from '../../src/repositories/UserRepository';
import { createTestPrisma, resetDatabase } from './helpers';

describe('rôles et étiquettes avec la vraie base PostgreSQL', () => {
  let prisma: PrismaClient;
  const users = new UserRepository();
  const tags = new TagRepository();
  let adminId: string;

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
    adminId = (await users.create({ email: 'admin@test.local', firstName: 'A', lastName: 'Admin', roles: ['ADMIN'] })).id;
  });

  const newUser = (email: string, roles: ('ELEVE' | 'PROFESSEUR' | 'ADMINISTRATION' | 'ADMIN')[]) =>
    users.create({ email, firstName: 'Awa', lastName: 'Diallo', roles });
  const newTag = (name: string, roleCode: 'ELEVE' | 'PROFESSEUR' | 'ADMINISTRATION' | 'ADMIN') =>
    tags.create({ name, description: null, roleCode, createdById: adminId });

  it('create : doublon refusé sans tenir compte de la casse, autorisé dans un autre rôle', async () => {
    await newTag('Filière ASR', 'ELEVE');
    await expect(newTag('filière asr', 'ELEVE')).rejects.toMatchObject({ statusCode: 409, code: 'TAG_EXISTS' });
    await expect(newTag('Filière ASR', 'PROFESSEUR')).resolves.toBeDefined();
  });

  it('création simultanée du même nom : une seule réussit', async () => {
    const results = await Promise.allSettled([newTag('Course', 'ELEVE'), newTag('Course', 'ELEVE')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'TAG_EXISTS' });
  });

  it('list : tri par rôle puis nom, filtre par rôle, nombre de membres', async () => {
    const a = await newTag('B-tag', 'ELEVE');
    await newTag('A-tag', 'ELEVE');
    await newTag('Titulaire', 'PROFESSEUR');
    const student = await newUser('e@test.local', ['ELEVE']);
    await users.addTag(student.id, a.id);

    const all = await tags.list({});
    // Le tri par rôle suit l'ordre de l'enum PostgreSQL (ADMIN, ADMINISTRATION, PROFESSEUR, ELEVE), pas l'ordre alphabétique.
    expect(all.map((t) => t.name)).toEqual(['Titulaire', 'A-tag', 'B-tag']);
    expect(all.find((t) => t.name === 'B-tag')?.memberCount).toBe(1);
    expect((await tags.list({ roleCode: 'PROFESSEUR' })).map((t) => t.name)).toEqual(['Titulaire']);
  });

  it('update : renomme, doublon refusé, null efface la description, inconnu = null', async () => {
    const one = await newTag('Un', 'ELEVE');
    await newTag('Deux', 'ELEVE');
    expect((await tags.update(one.id, { name: 'Un bis', description: 'd' }))?.name).toBe('Un bis');
    expect((await tags.update(one.id, { description: null }))?.description).toBeNull();
    await expect(tags.update(one.id, { name: 'DEUX' })).rejects.toMatchObject({ code: 'TAG_EXISTS' });
    expect(await tags.update('99999999-9999-4999-8999-999999999999', { name: 'x' })).toBeNull();
  });

  it('addRole / removeRole : cumul de rôles, retrait des étiquettes du rôle, dernier rôle protégé', async () => {
    const user = await newUser('multi@test.local', ['ELEVE']);
    const asr = await newTag('ASR', 'ELEVE');
    const titulaire = await newTag('Titulaire', 'PROFESSEUR');

    expect((await users.addRole(user.id, 'PROFESSEUR'))?.changed).toBe(true);
    expect((await users.addRole(user.id, 'PROFESSEUR'))?.changed).toBe(false);
    await users.addTag(user.id, asr.id);
    await users.addTag(user.id, titulaire.id);

    const removed = await users.removeRole(user.id, 'ELEVE');
    expect(removed).toMatchObject({ changed: true, removedTags: 1 });
    expect(removed?.user.roles).toEqual(['PROFESSEUR']);
    expect(removed?.user.tags.map((t) => t.name)).toEqual(['Titulaire']);

    await expect(users.removeRole(user.id, 'PROFESSEUR')).rejects.toMatchObject({ statusCode: 409, code: 'LAST_ROLE' });
    const after = await users.getById(user.id);
    expect(after?.roles).toEqual(['PROFESSEUR']);
    expect(after?.tags).toHaveLength(1);
    expect(await users.addRole('99999999-9999-4999-8999-999999999999', 'ELEVE')).toBeNull();
  });

  it('addTag : refuse une étiquette d\'un rôle absent (TAG_ROLE_MISMATCH), idempotent ; removeTag', async () => {
    const student = await newUser('e@test.local', ['ELEVE']);
    const asr = await newTag('ASR', 'ELEVE');
    const titulaire = await newTag('Titulaire', 'PROFESSEUR');

    await expect(users.addTag(student.id, titulaire.id)).rejects.toMatchObject({ statusCode: 422, code: 'TAG_ROLE_MISMATCH' });
    expect((await users.addTag(student.id, asr.id))?.changed).toBe(true);
    expect((await users.addTag(student.id, asr.id))?.changed).toBe(false);
    expect(await prisma.userTag.count({ where: { userId: student.id } })).toBe(1);
    expect((await users.removeTag(student.id, asr.id))?.changed).toBe(true);
    expect((await users.removeTag(student.id, asr.id))?.changed).toBe(false);
    expect(await users.addTag(student.id, '99999999-9999-4999-8999-999999999999')).toBeNull();
  });

  it('delete : retire les rattachements et renvoie leur nombre', async () => {
    const student = await newUser('e@test.local', ['ELEVE']);
    const other = await newUser('f@test.local', ['ELEVE']);
    const asr = await newTag('ASR', 'ELEVE');
    await users.addTag(student.id, asr.id);
    await users.addTag(other.id, asr.id);

    expect(await tags.delete(asr.id)).toEqual({ removedMemberships: 2 });
    expect(await prisma.userTag.count()).toBe(0);
    expect((await users.getById(student.id))?.tags).toEqual([]);
    expect(await tags.delete(asr.id)).toBeNull();
  });

  it('les comptes listés portent leurs étiquettes', async () => {
    const student = await newUser('e@test.local', ['ELEVE']);
    const asr = await newTag('ASR', 'ELEVE');
    await users.addTag(student.id, asr.id);
    const { items } = await users.list({ manageableOnly: false, page: 1, pageSize: 10, q: 'e@test' });
    expect(items[0]?.tags).toEqual([{ id: asr.id, name: 'ASR', roleCode: 'ELEVE' }]);
  });
});
