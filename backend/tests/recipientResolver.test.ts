import { RecipientError } from '../src/utils/errors';
import { addTag, buildRecipientKit } from './helpers/directoryFakes';
import { buildAuthKit } from './helpers/fakes';

async function world() {
  const kit = buildAuthKit();
  const recipients = buildRecipientKit(kit);
  const student = await kit.addUser({ firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE'] });
  const student2 = await kit.addUser({ firstName: 'Ben', lastName: 'Camara', roles: ['ELEVE'] });
  const teacher = await kit.addUser({ firstName: 'Moussa', lastName: 'Ba', roles: ['PROFESSEUR'] });
  const staff = await kit.addUser({ firstName: 'Fatou', lastName: 'Sow', roles: ['ADMINISTRATION'] });
  const admin = await kit.addUser({ firstName: 'Root', lastName: 'Admin', roles: ['ADMIN'] });
  return { kit, ...recipients, student, student2, teacher, staff, admin };
}

const noGroups = { to: [], cc: [], bcc: [] };

async function expectError(promise: Promise<unknown>, code: string): Promise<RecipientError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(RecipientError);
  expect((error as RecipientError).code).toBe(code);
  expect((error as RecipientError).statusCode).toBe(422);
  return error as RecipientError;
}

describe('RecipientResolver : destinataires individuels', () => {
  it('résout TO, CC et BCC dans cet ordre', async () => {
    const w = await world();
    const result = await w.resolver.resolve(w.teacher, {
      to: [{ userId: w.student.id }],
      cc: [{ userId: w.staff.id }],
      bcc: [{ userId: w.student2.id }],
    });
    expect(result.recipients.map((r) => [r.userId, r.type, r.viaTag])).toEqual([
      [w.student.id, 'TO', null],
      [w.staff.id, 'CC', null],
      [w.student2.id, 'BCC', null],
    ]);
    expect(result.total).toBe(3);
    expect(result.groups).toEqual([]);
  });

  it('refuse un message sans destinataire', async () => {
    const w = await world();
    await expectError(w.resolver.resolve(w.teacher, noGroups), 'NO_RECIPIENT');
  });

  it('refuse un destinataire inconnu, désactivé ou invité (RG09)', async () => {
    const w = await world();
    const disabled = await w.kit.addUser({ status: 'DISABLED', roles: ['ELEVE'] });
    const invited = await w.kit.addUser({ status: 'INVITED', roles: ['ELEVE'], password: null });
    const unknownId = '99999999-9999-4999-8999-999999999999';
    const error = await expectError(
      w.resolver.resolve(w.teacher, {
        to: [{ userId: disabled.id }, { userId: invited.id }, { userId: unknownId }, { userId: w.student.id }],
        cc: [],
        bcc: [],
      }),
      'RECIPIENT_NOT_FOUND',
    );
    expect((error.details as { userIds: string[] }).userIds.sort()).toEqual([disabled.id, invited.id, unknownId].sort());
  });

  it('refuse de s\'écrire à soi-même', async () => {
    const w = await world();
    await expectError(w.resolver.resolve(w.teacher, { to: [{ userId: w.teacher.id }], cc: [], bcc: [] }), 'SELF_RECIPIENT');
  });

  it('dédoublonne : la mention la plus visible l\'emporte', async () => {
    const w = await world();
    const result = await w.resolver.resolve(w.teacher, {
      to: [{ userId: w.student.id }],
      cc: [],
      bcc: [{ userId: w.student.id }, { userId: w.staff.id }],
    });
    expect(result.recipients.map((r) => [r.userId, r.type])).toEqual([
      [w.student.id, 'TO'],
      [w.staff.id, 'BCC'],
    ]);
    expect(result.total).toBe(2);
  });
});

describe('RecipientResolver : matrice d\'envoi (RG10)', () => {
  it('un élève ne peut pas écrire à l\'ADMIN', async () => {
    const w = await world();
    const error = await expectError(
      w.resolver.resolve(w.student, { to: [{ userId: w.student2.id }, { userId: w.admin.id }], cc: [], bcc: [] }),
      'RECIPIENT_FORBIDDEN',
    );
    expect(error.details).toEqual({ recipients: [{ userId: w.admin.id, name: 'Root Admin' }] });
  });

  it('un élève écrit aux élèves, professeurs et à l\'administration', async () => {
    const w = await world();
    const result = await w.resolver.resolve(w.student, {
      to: [{ userId: w.student2.id }, { userId: w.teacher.id }, { userId: w.staff.id }],
      cc: [],
      bcc: [],
    });
    expect(result.total).toBe(3);
  });

  it('un élève peut écrire à quelqu\'un qui est PROFESSEUR et ADMIN (un rôle autorisé suffit)', async () => {
    const w = await world();
    const both = await w.kit.addUser({ roles: ['PROFESSEUR', 'ADMIN'] });
    const result = await w.resolver.resolve(w.student, { to: [{ userId: both.id }], cc: [], bcc: [] });
    expect(result.total).toBe(1);
  });

  it('un compte ELEVE + PROFESSEUR cumule les droits (union)', async () => {
    const w = await world();
    const mixed = await w.kit.addUser({ roles: ['ELEVE', 'PROFESSEUR'] });
    const result = await w.resolver.resolve(mixed, { to: [{ userId: w.admin.id }], cc: [], bcc: [] });
    expect(result.total).toBe(1);
  });

  it('la matrice lue en base est celle qui s\'applique', async () => {
    const w = await world();
    w.sendRules.rules = [{ from: 'PROFESSEUR', to: 'ELEVE' }];
    await expectError(w.resolver.resolve(w.teacher, { to: [{ userId: w.staff.id }], cc: [], bcc: [] }), 'RECIPIENT_FORBIDDEN');
    expect((await w.resolver.resolve(w.teacher, { to: [{ userId: w.student.id }], cc: [], bcc: [] })).total).toBe(1);
  });
});

describe('RecipientResolver : élèves (RG11, RG12)', () => {
  it('un élève ne peut écrire à aucun groupe', async () => {
    const w = await world();
    const tag = addTag(w.kit, 'Groupe 2', 'ELEVE', [w.student2.id]);
    await expectError(w.resolver.resolve(w.student, { to: [{ tagId: tag }], cc: [], bcc: [] }), 'GROUP_FORBIDDEN');
    await expectError(w.resolver.resolve(w.student, { to: [], cc: [], bcc: [{ tagId: tag }] }), 'GROUP_FORBIDDEN');
  });

  it('cinq destinataires individuels au maximum, tous champs confondus', async () => {
    const w = await world();
    const others = await Promise.all([1, 2, 3, 4, 5].map(() => w.kit.addUser({ roles: ['ELEVE'] })));
    const five = others.slice(0, 5).map((user) => ({ userId: user.id }));
    expect((await w.resolver.resolve(w.student, { to: five, cc: [], bcc: [] })).total).toBe(5);

    const error = await expectError(
      w.resolver.resolve(w.student, { to: five.slice(0, 3), cc: [{ userId: w.teacher.id }], bcc: [{ userId: w.staff.id }, { userId: w.student2.id }] }),
      'TOO_MANY_RECIPIENTS',
    );
    expect(error.details).toEqual({ max: 5, count: 6 });
  });

  it('la même personne citée deux fois ne compte qu\'une fois', async () => {
    const w = await world();
    const result = await w.resolver.resolve(w.student, {
      to: [{ userId: w.student2.id }, { userId: w.student2.id }],
      cc: [{ userId: w.student2.id }],
      bcc: [],
    });
    expect(result.total).toBe(1);
  });

  it('le plafond est un paramètre (studentMaxRecipients)', async () => {
    const w = await world();
    w.settings.values.set('studentMaxRecipients', 1);
    await expectError(
      w.resolver.resolve(w.student, { to: [{ userId: w.student2.id }, { userId: w.teacher.id }], cc: [], bcc: [] }),
      'TOO_MANY_RECIPIENTS',
    );
  });

  it('un professeur n\'a pas de plafond individuel', async () => {
    const w = await world();
    const many = await Promise.all(Array.from({ length: 8 }, () => w.kit.addUser({ roles: ['ELEVE'] })));
    const result = await w.resolver.resolve(w.teacher, { to: many.map((user) => ({ userId: user.id })), cc: [], bcc: [] });
    expect(result.total).toBe(8);
  });
});

describe('RecipientResolver : étiquettes (RG11, RG27)', () => {
  it('développe une étiquette en destinataires individuels et compte le nombre réel', async () => {
    const w = await world();
    const members = await Promise.all([1, 2, 3].map(() => w.kit.addUser({ roles: ['ELEVE'] })));
    const tag = addTag(w.kit, 'Filière ASR', 'ELEVE', members.map((m) => m.id));
    const result = await w.resolver.resolve(w.teacher, { to: [{ tagId: tag }], cc: [], bcc: [] });
    expect(result.total).toBe(3);
    expect(result.recipients.every((r) => r.viaTag?.id === tag && r.type === 'TO')).toBe(true);
    expect(result.groups).toEqual([{ tagId: tag, name: 'Filière ASR', count: 3 }]);
  });

  it('ignore les membres désactivés ou invités, et l\'expéditeur lui-même', async () => {
    const w = await world();
    const active = await w.kit.addUser({ roles: ['PROFESSEUR'] });
    const disabled = await w.kit.addUser({ roles: ['PROFESSEUR'], status: 'DISABLED' });
    const invited = await w.kit.addUser({ roles: ['PROFESSEUR'], status: 'INVITED', password: null });
    const tag = addTag(w.kit, 'Titulaire', 'PROFESSEUR', [active.id, disabled.id, invited.id, w.teacher.id]);
    const result = await w.resolver.resolve(w.teacher, { to: [{ tagId: tag }], cc: [], bcc: [] });
    expect(result.recipients.map((r) => r.userId)).toEqual([active.id]);
  });

  it('un membre déjà désigné directement garde sa désignation directe', async () => {
    const w = await world();
    const tag = addTag(w.kit, 'Groupe 2', 'ELEVE', [w.student.id, w.student2.id]);
    const result = await w.resolver.resolve(w.teacher, {
      to: [{ tagId: tag }],
      cc: [{ userId: w.student.id }],
      bcc: [],
    });
    const direct = result.recipients.find((r) => r.userId === w.student.id);
    expect(direct).toMatchObject({ type: 'TO', viaTag: null });
    expect(result.groups[0]?.count).toBe(1);
    expect(result.total).toBe(2);
  });

  it('une personne présente dans deux étiquettes n\'est comptée qu\'une fois', async () => {
    const w = await world();
    const a = addTag(w.kit, 'A', 'ELEVE', [w.student.id, w.student2.id]);
    const b = addTag(w.kit, 'B', 'ELEVE', [w.student.id]);
    const result = await w.resolver.resolve(w.staff, { to: [{ tagId: a }, { tagId: b }], cc: [], bcc: [] });
    expect(result.total).toBe(2);
    expect(result.groups.map((g) => g.count)).toEqual([2, 0]);
  });

  it('les étiquettes en BCC donnent des destinataires BCC', async () => {
    const w = await world();
    const tag = addTag(w.kit, 'Groupe 2', 'ELEVE', [w.student.id]);
    const result = await w.resolver.resolve(w.admin, { to: [{ userId: w.teacher.id }], cc: [], bcc: [{ tagId: tag }] });
    expect(result.recipients.map((r) => r.type)).toEqual(['TO', 'BCC']);
  });

  it('étiquette inconnue → TAG_NOT_FOUND ; étiquette sans destinataire joignable → NO_RECIPIENT', async () => {
    const w = await world();
    await expectError(
      w.resolver.resolve(w.teacher, { to: [{ tagId: '99999999-9999-4999-8999-999999999999' }], cc: [], bcc: [] }),
      'TAG_NOT_FOUND',
    );
    const empty = addTag(w.kit, 'Vide', 'ELEVE', []);
    await expectError(w.resolver.resolve(w.teacher, { to: [{ tagId: empty }], cc: [], bcc: [] }), 'NO_RECIPIENT');
  });

  it('les ajouts après l\'envoi ne sont pas concernés : la liste est figée à l\'appel', async () => {
    const w = await world();
    const tag = addTag(w.kit, 'Groupe 2', 'ELEVE', [w.student.id]);
    const first = await w.resolver.resolve(w.teacher, { to: [{ tagId: tag }], cc: [], bcc: [] });
    w.kit.tagStore.memberships.add(`${w.student2.id}|${tag}`);
    expect(first.recipients.map((r) => r.userId)).toEqual([w.student.id]);
  });
});
