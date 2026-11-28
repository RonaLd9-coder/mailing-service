import type { PublicUser } from '../src/services/AuthService';
import { TEST_PASSWORD, buildAuthKit, type AuthKit } from './helpers/fakes';

function asPublic(user: { id: string; email: string; firstName: string; lastName: string; roles: PublicUser['roles'] }): PublicUser {
  return { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, roles: user.roles };
}

async function setup() {
  const kit = buildAuthKit();
  const admin = asPublic(await kit.addUser({ email: 'admin@test.local', roles: ['ADMIN'] }));
  const administration = asPublic(await kit.addUser({ email: 'adm@test.local', roles: ['ADMINISTRATION'] }));
  const teacher = asPublic(await kit.addUser({ email: 'prof@test.local', roles: ['PROFESSEUR'] }));
  return { kit, admin, administration, teacher };
}

const NEW_STUDENT = { email: 'nouveau@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE' as const], sendInvitation: true };

describe('UserService.create', () => {
  it('crée un compte INVITED, met l\'invitation en file et journalise (RG02, RG03, RG41)', async () => {
    const { kit, admin } = await setup();

    const { user, invitationQueued } = await kit.userService.create(admin, NEW_STUDENT, '10.0.0.1');

    expect(user).toMatchObject({ email: 'nouveau@test.local', status: 'INVITED', roles: ['ELEVE'] });
    expect(JSON.stringify(user)).not.toContain('passwordHash');
    expect(invitationQueued).toBe(true);
    expect(kit.publisher.jobs).toHaveLength(1);
    expect(kit.audit.entries[0]).toMatchObject({
      actorId: admin.id,
      action: 'USER_CREATED',
      entityId: user.id,
      ip: '10.0.0.1',
    });
  });

  it("n'envoie pas d'invitation si sendInvitation est faux", async () => {
    const { kit, admin } = await setup();
    const result = await kit.userService.create(admin, { ...NEW_STUDENT, sendInvitation: false }, null);
    expect(result.invitationQueued).toBe(false);
    expect(kit.publisher.jobs).toHaveLength(0);
  });

  it("l'ADMIN peut créer n'importe quel rôle, y compris plusieurs", async () => {
    const { kit, admin } = await setup();
    const { user } = await kit.userService.create(
      admin,
      { ...NEW_STUDENT, roles: ['PROFESSEUR', 'ADMINISTRATION'] },
      null,
    );
    expect(user.roles).toEqual(['PROFESSEUR', 'ADMINISTRATION']);
  });

  it("l'administration ne crée que des élèves et des professeurs (RG02)", async () => {
    const { kit, administration } = await setup();
    await expect(kit.userService.create(administration, NEW_STUDENT, null)).resolves.toBeDefined();
    for (const roles of [['ADMIN'], ['ADMINISTRATION'], ['ELEVE', 'ADMIN']] as const) {
      await expect(
        kit.userService.create(administration, { ...NEW_STUDENT, email: `x${roles.join('')}@test.local`, roles: [...roles] }, null),
      ).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it('refuse un professeur ou un élève', async () => {
    const { kit, teacher } = await setup();
    await expect(kit.userService.create(teacher, NEW_STUDENT, null)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('refuse une adresse déjà utilisée (RG01)', async () => {
    const { kit, admin } = await setup();
    await expect(
      kit.userService.create(admin, { ...NEW_STUDENT, email: 'prof@test.local' }, null),
    ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_TAKEN' });
  });

  it("le compte est créé même si la file d'e-mails est indisponible", async () => {
    const { kit, admin } = await setup();
    kit.publisher.enqueueInvitation = async () => Promise.reject(new Error('Redis down'));
    const result = await kit.userService.create(admin, NEW_STUDENT, null);
    expect(result.invitationQueued).toBe(false);
    expect(result.user.status).toBe('INVITED');
  });
});

describe('UserService.list / get', () => {
  it("l'ADMIN voit tous les comptes, l'administration seulement les élèves et professeurs", async () => {
    const { kit, admin, administration } = await setup();
    await kit.addUser({ email: 'eleve@test.local', roles: ['ELEVE'] });
    await kit.addUser({ email: 'multi@test.local', roles: ['ELEVE', 'ADMINISTRATION'] });

    const all = await kit.userService.list(admin, { page: 1, pageSize: 50 });
    const scoped = await kit.userService.list(administration, { page: 1, pageSize: 50 });

    expect(all.total).toBe(5);
    expect(scoped.items.map((user) => user.email).sort()).toEqual(['eleve@test.local', 'prof@test.local']);
  });

  it('filtre par texte, statut et rôle, et pagine', async () => {
    const { kit, admin } = await setup();
    await kit.addUser({ email: 'zoe@test.local', firstName: 'Zoé', roles: ['ELEVE'], status: 'INVITED', password: null });
    await kit.addUser({ email: 'yan@test.local', firstName: 'Yan', roles: ['ELEVE'] });

    expect((await kit.userService.list(admin, { q: 'zo', page: 1, pageSize: 50 })).items).toHaveLength(1);
    expect((await kit.userService.list(admin, { status: 'INVITED', page: 1, pageSize: 50 })).total).toBe(1);
    expect((await kit.userService.list(admin, { role: 'ELEVE', page: 1, pageSize: 50 })).total).toBe(2);
    const page2 = await kit.userService.list(admin, { page: 2, pageSize: 2 });
    expect(page2).toMatchObject({ page: 2, pageSize: 2, total: 5 });
    expect(page2.items).toHaveLength(2);
  });

  it('refuse un acteur sans droit de gestion', async () => {
    const { kit, teacher } = await setup();
    await expect(kit.userService.list(teacher, { page: 1, pageSize: 50 })).rejects.toMatchObject({ statusCode: 403 });
  });

  it("l'administration ne peut pas consulter un compte ADMIN (403) ; un compte inconnu donne 404", async () => {
    const { kit, administration, admin } = await setup();
    await expect(kit.userService.get(administration, admin.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(kit.userService.get(administration, '99999999-9999-4999-8999-999999999999')).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('UserService.update', () => {
  async function invitedStudent(kit: AuthKit, admin: PublicUser) {
    const { user } = await kit.userService.create(admin, NEW_STUDENT, null);
    return user;
  }

  it('modifie le prénom et le nom', async () => {
    const { kit, admin } = await setup();
    const user = await invitedStudent(kit, admin);
    const result = await kit.userService.update(admin, user.id, { firstName: 'Aïssa' }, null);
    expect(result.user.firstName).toBe('Aïssa');
    expect(result.invitationQueued).toBe(false);
    expect(kit.audit.actions()).toContain('USER_UPDATED');
  });

  it("changer l'e-mail d'un compte INVITED annule l'ancien lien et en envoie un nouveau à la nouvelle adresse", async () => {
    const { kit, admin } = await setup();
    const user = await invitedStudent(kit, admin);
    const oldToken = kit.publisher.jobs[0]?.token as string;

    const result = await kit.userService.update(admin, user.id, { email: 'corrige@test.local' }, null);

    expect(result.user.email).toBe('corrige@test.local');
    expect(result.invitationQueued).toBe(true);
    await expect(kit.invitationService.validate(oldToken)).rejects.toMatchObject({ code: 'INVITATION_INVALID' });
    const newToken = kit.publisher.jobs[1]?.token as string;
    await expect(kit.invitationService.validate(newToken)).resolves.toMatchObject({ email: 'corrige@test.local' });
  });

  it("sans invitation en attente, changer l'e-mail n'en envoie pas", async () => {
    const { kit, admin } = await setup();
    const { user } = await kit.userService.create(admin, { ...NEW_STUDENT, sendInvitation: false }, null);
    const result = await kit.userService.update(admin, user.id, { email: 'corrige@test.local' }, null);
    expect(result.invitationQueued).toBe(false);
    expect(kit.publisher.jobs).toHaveLength(0);
  });

  it("refuse de changer l'e-mail d'un compte déjà activé (409 EMAIL_LOCKED), mais accepte le même e-mail", async () => {
    const { kit, admin, teacher } = await setup();
    await expect(kit.userService.update(admin, teacher.id, { email: 'autre@test.local' }, null)).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_LOCKED',
    });
    await expect(
      kit.userService.update(admin, teacher.id, { email: teacher.email, lastName: 'Nouveau' }, null),
    ).resolves.toBeDefined();
  });

  it("refuse une adresse prise par un autre compte", async () => {
    const { kit, admin } = await setup();
    const user = await invitedStudent(kit, admin);
    await expect(kit.userService.update(admin, user.id, { email: 'prof@test.local' }, null)).rejects.toMatchObject({
      code: 'EMAIL_TAKEN',
    });
  });

  it("l'administration ne modifie pas un compte ADMIN", async () => {
    const { kit, administration, admin } = await setup();
    await expect(kit.userService.update(administration, admin.id, { firstName: 'X' }, null)).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});

describe('UserService.disable / enable', () => {
  it('désactive un compte : connexion impossible, sessions fermées, audit (RG06)', async () => {
    const { kit, admin, teacher } = await setup();
    const session = await kit.service.login(teacher.email, TEST_PASSWORD, null);

    const result = await kit.userService.disable(admin, teacher.id, '10.0.0.1');

    expect(result.status).toBe('DISABLED');
    await expect(kit.service.refresh(session.refreshToken, null)).rejects.toMatchObject({ statusCode: 401 });
    await expect(kit.service.authenticate(session.accessToken)).rejects.toMatchObject({ statusCode: 401 });
    await expect(kit.service.login(teacher.email, TEST_PASSWORD, null)).rejects.toMatchObject({ code: 'ACCOUNT_DISABLED' });
    expect(kit.audit.entries.at(-1)).toMatchObject({ action: 'USER_DISABLED', entityId: teacher.id });
  });

  it('est sans effet (et sans audit) sur un compte déjà désactivé', async () => {
    const { kit, admin, teacher } = await setup();
    await kit.userService.disable(admin, teacher.id, null);
    const before = kit.audit.entries.length;
    await expect(kit.userService.disable(admin, teacher.id, null)).resolves.toMatchObject({ status: 'DISABLED' });
    expect(kit.audit.entries).toHaveLength(before);
  });

  it('interdit de désactiver son propre compte', async () => {
    const { kit, admin } = await setup();
    await expect(kit.userService.disable(admin, admin.id, null)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CANNOT_DISABLE_SELF',
    });
  });

  it("l'administration ne désactive que les élèves et professeurs", async () => {
    const { kit, administration, admin, teacher } = await setup();
    await expect(kit.userService.disable(administration, admin.id, null)).rejects.toMatchObject({ statusCode: 403 });
    await expect(kit.userService.disable(administration, teacher.id, null)).resolves.toMatchObject({ status: 'DISABLED' });
  });

  it("réactive vers ACTIVE (mot de passe déjà choisi) ou vers INVITED (jamais activé)", async () => {
    const { kit, admin, teacher } = await setup();
    const { user: invited } = await kit.userService.create(admin, NEW_STUDENT, null);
    await kit.userService.disable(admin, teacher.id, null);
    await kit.userService.disable(admin, invited.id, null);

    expect((await kit.userService.enable(admin, teacher.id, null)).status).toBe('ACTIVE');
    expect((await kit.userService.enable(admin, invited.id, null)).status).toBe('INVITED');
    await expect(kit.service.login(teacher.email, TEST_PASSWORD, null)).resolves.toBeDefined();
  });

  it('enable est sans effet sur un compte non désactivé', async () => {
    const { kit, admin, teacher } = await setup();
    const before = kit.audit.entries.length;
    await expect(kit.userService.enable(admin, teacher.id, null)).resolves.toMatchObject({ status: 'ACTIVE' });
    expect(kit.audit.entries).toHaveLength(before);
  });
});

describe('UserService.importCsv', () => {
  const header = 'email,prenom,nom,roles\n';
  const options = { sendInvitations: true, dryRun: false } as const;

  it('crée les lignes valides, rapporte les autres, envoie les invitations et journalise une seule fois', async () => {
    const { kit, admin } = await setup();
    const file = Buffer.from(
      `${header}a@test.local,Ana,Aba,ELEVE\nprof@test.local,Dup,Prof,PROFESSEUR\nb@test.local,Bob,Bea,PROFESSEUR\nmauvais,X,Y,ELEVE\n`,
    );

    const result = await kit.userService.importCsv(admin, file, options, '10.0.0.1');

    expect(result).toMatchObject({
      dryRun: false,
      totalRows: 4,
      validRows: 2,
      createdCount: 2,
      invitationsQueued: 2,
      invitationsFailed: 0,
    });
    expect(result.errors.map((error) => [error.line, error.email])).toEqual([
      [3, 'prof@test.local'],
      [5, 'mauvais'],
    ]);
    expect(result.errors[0]?.message).toMatch(/existe déjà/);
    expect(kit.publisher.jobs).toHaveLength(2);
    const imports = kit.audit.entries.filter((entry) => entry.action === 'USERS_IMPORTED');
    expect(imports).toHaveLength(1);
    expect(imports[0]?.metadata).toMatchObject({ totalRows: 4, created: 2, rejectedRows: 2 });
  });

  it('dryRun : annonce le résultat sans rien créer, envoyer ni journaliser', async () => {
    const { kit, admin } = await setup();
    const before = kit.audit.entries.length;
    const result = await kit.userService.importCsv(
      admin,
      Buffer.from(`${header}a@test.local,Ana,Aba,ELEVE\n`),
      { ...options, dryRun: true },
      null,
    );
    expect(result).toMatchObject({ dryRun: true, validRows: 1, createdCount: 0 });
    expect(await kit.directory.findExistingEmails(['a@test.local'])).toEqual(new Set());
    expect(kit.publisher.jobs).toHaveLength(0);
    expect(kit.audit.entries).toHaveLength(before);
  });

  it('sendInvitations=false : crée sans envoyer', async () => {
    const { kit, admin } = await setup();
    const result = await kit.userService.importCsv(
      admin,
      Buffer.from(`${header}a@test.local,Ana,Aba,ELEVE\n`),
      { ...options, sendInvitations: false },
      null,
    );
    expect(result.createdCount).toBe(1);
    expect(kit.publisher.jobs).toHaveLength(0);
  });

  it('rôle par défaut pour un CSV sans colonne roles', async () => {
    const { kit, admin } = await setup();
    const result = await kit.userService.importCsv(
      admin,
      Buffer.from('email,prenom,nom\na@test.local,Ana,Aba\n'),
      { ...options, defaultRole: 'ELEVE' },
      null,
    );
    expect(result.createdCount).toBe(1);
    expect((await kit.directory.list({ role: 'ELEVE', manageableOnly: false, page: 1, pageSize: 10 })).total).toBe(1);
  });

  it("l'administration ne peut pas importer de compte ADMIN ou ADMINISTRATION (RG02) : ligne refusée, le reste passe", async () => {
    const { kit, administration } = await setup();
    const result = await kit.userService.importCsv(
      administration,
      Buffer.from(`${header}a@test.local,Ana,Aba,ELEVE\nb@test.local,Bob,Bea,ADMIN\nc@test.local,Cy,Cia,ELEVE|ADMINISTRATION\n`),
      options,
      null,
    );
    expect(result.createdCount).toBe(1);
    expect(result.errors.map((error) => error.line)).toEqual([3, 4]);
    expect(result.errors[0]?.message).toMatch(/pas le droit/);
  });

  it("une adresse créée entre-temps par quelqu'un d'autre ne fait échouer que sa ligne", async () => {
    const { kit, admin } = await setup();
    const original = kit.directory.findExistingEmails.bind(kit.directory);
    kit.directory.findExistingEmails = async (emails) => {
      const found = await original(emails);
      await kit.directory.create({ email: 'b@test.local', firstName: 'Race', lastName: 'Condition', roles: ['ELEVE'] });
      return found;
    };
    const result = await kit.userService.importCsv(
      admin,
      Buffer.from(`${header}a@test.local,Ana,Aba,ELEVE\nb@test.local,Bob,Bea,ELEVE\n`),
      options,
      null,
    );
    expect(result.createdCount).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.line).toBe(3);
  });

  it("compte les invitations qui n'ont pas pu être mises en file", async () => {
    const { kit, admin } = await setup();
    kit.publisher.enqueueInvitation = async () => Promise.reject(new Error('Redis down'));
    const result = await kit.userService.importCsv(admin, Buffer.from(`${header}a@test.local,Ana,Aba,ELEVE\n`), options, null);
    expect(result).toMatchObject({ createdCount: 1, invitationsQueued: 0, invitationsFailed: 1 });
  });

  it("refuse l'import à un professeur", async () => {
    const { kit, teacher } = await setup();
    await expect(
      kit.userService.importCsv(teacher, Buffer.from(`${header}a@test.local,Ana,Aba,ELEVE\n`), options, null),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
