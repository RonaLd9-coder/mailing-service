import type { PublicUser } from '../src/services/AuthService';
import { buildAuthKit } from './helpers/fakes';

function asPublic(u: { id: string; email: string; firstName: string; lastName: string; roles: PublicUser['roles'] }): PublicUser {
  return { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, roles: u.roles };
}

async function setup() {
  const kit = buildAuthKit();
  const admin = asPublic(await kit.addUser({ email: 'admin@test.local', roles: ['ADMIN'] }));
  const administration = asPublic(await kit.addUser({ email: 'adm@test.local', roles: ['ADMINISTRATION'] }));
  const student = await kit.addUser({ email: 'eleve@test.local', roles: ['ELEVE'] });
  const asp = (await kit.tagService.create(admin, { name: 'Filière ASR', description: null, roleCode: 'ELEVE' }, null));
  const titulaire = await kit.tagService.create(admin, { name: 'Titulaire', description: 'Prof titulaire', roleCode: 'PROFESSEUR' }, null);
  return { kit, admin, administration, student, asr: asp, titulaire };
}

describe('TagService', () => {
  it('crée une étiquette rattachée à un rôle, avec audit (RG08, RG41)', async () => {
    const { kit, admin } = await setup();
    const tag = await kit.tagService.create(admin, { name: 'Groupe 2', description: null, roleCode: 'ELEVE' }, '10.0.0.1');
    expect(tag).toMatchObject({ name: 'Groupe 2', roleCode: 'ELEVE', memberCount: 0 });
    expect(kit.audit.entries.at(-1)).toMatchObject({ action: 'TAG_CREATED', entityId: tag.id, ip: '10.0.0.1' });
  });

  it('refuse un doublon de nom dans le même rôle, sans tenir compte de la casse, mais pas dans un autre rôle', async () => {
    const { kit, admin } = await setup();
    await expect(
      kit.tagService.create(admin, { name: 'filière asr', description: null, roleCode: 'ELEVE' }, null),
    ).rejects.toMatchObject({ statusCode: 409, code: 'TAG_EXISTS' });
    await expect(
      kit.tagService.create(admin, { name: 'Filière ASR', description: null, roleCode: 'PROFESSEUR' }, null),
    ).resolves.toBeDefined();
  });

  it("seul l'ADMIN crée, modifie ou supprime", async () => {
    const { kit, administration, asr } = await setup();
    await expect(
      kit.tagService.create(administration, { name: 'X', description: null, roleCode: 'ELEVE' }, null),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(kit.tagService.update(administration, asr.id, { name: 'Y' }, null)).rejects.toMatchObject({ statusCode: 403 });
    await expect(kit.tagService.delete(administration, asr.id, null)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('modifie le nom et la description ; doublon refusé ; inconnu = 404', async () => {
    const { kit, admin, asr } = await setup();
    await kit.tagService.create(admin, { name: 'Groupe 1', description: null, roleCode: 'ELEVE' }, null);
    const updated = await kit.tagService.update(admin, asr.id, { name: 'ASR', description: 'Réseaux' }, null);
    expect(updated).toMatchObject({ name: 'ASR', description: 'Réseaux', roleCode: 'ELEVE' });
    expect(kit.audit.entries.at(-1)?.metadata).toMatchObject({ previousName: 'Filière ASR', newName: 'ASR' });
    await expect(kit.tagService.update(admin, asr.id, { name: 'groupe 1' }, null)).rejects.toMatchObject({ code: 'TAG_EXISTS' });
    await expect(kit.tagService.update(admin, 'inconnu', { name: 'Z' }, null)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('liste filtrée par rôle avec le nombre de membres', async () => {
    const { kit, admin, student, asr } = await setup();
    await kit.assignmentService.addTag(admin, student.id, asr.id, null);
    const eleves = await kit.tagService.list({ role: 'ELEVE' });
    expect(eleves).toHaveLength(1);
    expect(eleves[0]).toMatchObject({ name: 'Filière ASR', memberCount: 1 });
    expect(await kit.tagService.list({})).toHaveLength(2);
  });

  it('supprimer une étiquette la retire des comptes (et le dit à l\'audit)', async () => {
    const { kit, admin, student, asr } = await setup();
    await kit.assignmentService.addTag(admin, student.id, asr.id, null);
    const result = await kit.tagService.delete(admin, asr.id, null);
    expect(result).toEqual({ removedMemberships: 1 });
    expect((await kit.directory.getById(student.id))?.tags).toEqual([]);
    expect(kit.audit.entries.at(-1)).toMatchObject({ action: 'TAG_DELETED', metadata: { removedMemberships: 1 } });
    await expect(kit.tagService.delete(admin, asr.id, null)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('UserAssignmentService : rôles (RG07)', () => {
  it('ajoute un rôle : un compte peut cumuler plusieurs rôles ; sans effet ni audit si déjà présent', async () => {
    const { kit, admin, student } = await setup();
    const user = await kit.assignmentService.addRole(admin, student.id, 'PROFESSEUR', '10.0.0.1');
    expect(user.roles).toEqual(['ELEVE', 'PROFESSEUR']);
    expect(kit.audit.entries.at(-1)).toMatchObject({ action: 'ROLE_ADDED', metadata: { role: 'PROFESSEUR' } });
    const before = kit.audit.entries.length;
    await kit.assignmentService.addRole(admin, student.id, 'PROFESSEUR', null);
    expect(kit.audit.entries).toHaveLength(before);
  });

  it('le nouveau rôle est pris en compte immédiatement par l\'authentification', async () => {
    const { kit, admin, student } = await setup();
    const session = await kit.service.login(student.email, 'Secret123!', null);
    await kit.assignmentService.addRole(admin, student.id, 'ADMINISTRATION', null);
    const me = await kit.service.authenticate(session.accessToken);
    expect(me.roles).toEqual(['ELEVE', 'ADMINISTRATION']);
  });

  it('retire un rôle ET les étiquettes de ce rôle (RG08), garde les autres', async () => {
    const { kit, admin, student, asr, titulaire } = await setup();
    await kit.assignmentService.addRole(admin, student.id, 'PROFESSEUR', null);
    await kit.assignmentService.addTag(admin, student.id, asr.id, null);
    await kit.assignmentService.addTag(admin, student.id, titulaire.id, null);

    const user = await kit.assignmentService.removeRole(admin, student.id, 'ELEVE', null);

    expect(user.roles).toEqual(['PROFESSEUR']);
    expect(user.tags.map((tag) => tag.name)).toEqual(['Titulaire']);
    expect(kit.audit.entries.at(-1)).toMatchObject({ action: 'ROLE_REMOVED', metadata: { role: 'ELEVE', removedTags: 1 } });
  });

  it('refuse de retirer le dernier rôle (409 LAST_ROLE) sans rien modifier', async () => {
    const { kit, admin, student, asr } = await setup();
    await kit.assignmentService.addTag(admin, student.id, asr.id, null);
    await expect(kit.assignmentService.removeRole(admin, student.id, 'ELEVE', null)).rejects.toMatchObject({
      statusCode: 409,
      code: 'LAST_ROLE',
    });
    const after = await kit.directory.getById(student.id);
    expect(after?.roles).toEqual(['ELEVE']);
    expect(after?.tags).toHaveLength(1);
  });

  it('retirer un rôle que le compte n\'a pas est sans effet', async () => {
    const { kit, admin, student } = await setup();
    const before = kit.audit.entries.length;
    await expect(kit.assignmentService.removeRole(admin, student.id, 'PROFESSEUR', null)).resolves.toMatchObject({
      roles: ['ELEVE'],
    });
    expect(kit.audit.entries).toHaveLength(before);
  });

  it('un ADMIN ne modifie pas ses propres rôles (409)', async () => {
    const { kit, admin } = await setup();
    await expect(kit.assignmentService.addRole(admin, admin.id, 'PROFESSEUR', null)).rejects.toMatchObject({
      code: 'CANNOT_CHANGE_OWN_ROLES',
    });
    await expect(kit.assignmentService.removeRole(admin, admin.id, 'ADMIN', null)).rejects.toMatchObject({
      code: 'CANNOT_CHANGE_OWN_ROLES',
    });
  });

  it("l'administration ne peut ni ajouter ni retirer de rôle ; compte inconnu = 404", async () => {
    const { kit, administration, admin, student } = await setup();
    await expect(kit.assignmentService.addRole(administration, student.id, 'ADMIN', null)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(kit.assignmentService.removeRole(administration, student.id, 'ELEVE', null)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      kit.assignmentService.addRole(admin, '99999999-9999-4999-8999-999999999999', 'ELEVE', null),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('UserAssignmentService : étiquettes (RG08)', () => {
  it('attribue une étiquette d\'un rôle que le compte possède ; idempotent', async () => {
    const { kit, admin, student, asr } = await setup();
    const user = await kit.assignmentService.addTag(admin, student.id, asr.id, null);
    expect(user.tags).toEqual([{ id: asr.id, name: 'Filière ASR', roleCode: 'ELEVE' }]);
    expect(kit.audit.entries.at(-1)).toMatchObject({ action: 'TAG_ASSIGNED', metadata: { tagName: 'Filière ASR' } });
    const before = kit.audit.entries.length;
    await kit.assignmentService.addTag(admin, student.id, asr.id, null);
    expect(kit.audit.entries).toHaveLength(before);
  });

  it("refuse une étiquette d'un rôle que le compte ne possède pas (422 TAG_ROLE_MISMATCH)", async () => {
    const { kit, admin, student, titulaire } = await setup();
    await expect(kit.assignmentService.addTag(admin, student.id, titulaire.id, null)).rejects.toMatchObject({
      statusCode: 422,
      code: 'TAG_ROLE_MISMATCH',
    });
  });

  it('retire une étiquette ; sans effet si absente', async () => {
    const { kit, admin, student, asr } = await setup();
    await kit.assignmentService.addTag(admin, student.id, asr.id, null);
    const user = await kit.assignmentService.removeTag(admin, student.id, asr.id, null);
    expect(user.tags).toEqual([]);
    expect(kit.audit.entries.at(-1)).toMatchObject({ action: 'TAG_UNASSIGNED' });
    const before = kit.audit.entries.length;
    await kit.assignmentService.removeTag(admin, student.id, asr.id, null);
    expect(kit.audit.entries).toHaveLength(before);
  });

  it('404 pour un compte ou une étiquette inconnus ; 403 hors ADMIN', async () => {
    const { kit, admin, administration, student, asr } = await setup();
    await expect(kit.assignmentService.addTag(admin, '99999999-9999-4999-8999-999999999999', asr.id, null)).rejects.toMatchObject({ statusCode: 404 });
    await expect(kit.assignmentService.addTag(admin, student.id, '99999999-9999-4999-8999-999999999999', null)).rejects.toMatchObject({ statusCode: 404 });
    await expect(kit.assignmentService.addTag(administration, student.id, asr.id, null)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('un ADMIN peut s\'attribuer une étiquette à lui-même (seuls les rôles sont protégés)', async () => {
    const { kit, admin } = await setup();
    const own = await kit.tagService.create(admin, { name: 'Direction', description: null, roleCode: 'ADMIN' }, null);
    await expect(kit.assignmentService.addTag(admin, admin.id, own.id, null)).resolves.toBeDefined();
  });
});
