import { AppError, ConflictError, NotFoundError, RecipientError, ValidationError } from '../src/utils/errors';
import { addTag, buildRecipientKit } from './helpers/directoryFakes';
import { buildAuthKit, type AuthKit } from './helpers/fakes';
import { buildMessageKit } from './helpers/messageFakes';

async function world() {
  const kit = buildAuthKit();
  const recipients = buildRecipientKit(kit);
  const messages = buildMessageKit(kit, recipients);
  const make = async (firstName: string, lastName: string, roles: Parameters<AuthKit['addUser']>[0] extends infer T ? NonNullable<T extends { roles?: infer R } ? R : never> : never) => {
    const user = await kit.addUser({ firstName, lastName, roles });
    return { id: user.id, email: user.email, firstName, lastName, roles: user.roles };
  };
  const teacher = await make('Moussa', 'Ba', ['PROFESSEUR']);
  const staff = await make('Fatou', 'Sow', ['ADMINISTRATION']);
  const admin = await make('Root', 'Admin', ['ADMIN']);
  const student = await make('Awa', 'Diallo', ['ELEVE']);
  const student2 = await make('Ben', 'Camara', ['ELEVE']);
  const student3 = await make('Cheikh', 'Ndiaye', ['ELEVE']);
  return { kit, recipients, ...messages, make, teacher, staff, admin, student, student2, student3 };
}

const to = (...users: Array<{ id: string }>) => ({ to: users.map((u) => ({ userId: u.id })), cc: [], bcc: [] });
const BODY = '<p>Bonjour <strong>tout le monde</strong></p>';

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe('MessageService : brouillons (UC09, RG38)', () => {
  it('enregistre un brouillon incomplet, assaini, visible dans la boîte « Brouillons » de son auteur seulement', async () => {
    const w = await world();
    const draft = await w.service.createDraft(w.student, {
      subject: '  Question\r\n ',
      bodyHtml: '<p onclick="x()">Salut</p><script>alert(1)</script>',
      targets: to(w.teacher),
    });
    expect(draft).toMatchObject({ subject: 'Question', bodyHtml: '<p>Salut</p>', status: 'DRAFT', parentMessageId: null, recipients: [] });
    expect(draft.targets).toEqual({ to: [{ userId: w.teacher.id }], cc: [], bcc: [] });
    expect(w.store.entriesFor(draft.id)).toEqual([expect.objectContaining({ userId: w.student.id, box: 'DRAFTS' })]);
  });

  it('un brouillon peut être vide, avoir un destinataire interdit ou un groupe : rien n\'est vérifié avant l\'envoi', async () => {
    const w = await world();
    const tag = addTag(w.kit, 'Groupe 2', 'ELEVE', [w.student2.id]);
    const draft = await w.service.createDraft(w.student, {
      subject: '',
      bodyHtml: '',
      targets: { to: [{ userId: w.admin.id }, { tagId: tag }], cc: [], bcc: [] },
    });
    expect(draft.status).toBe('DRAFT');
    expect(draft.targets?.to).toHaveLength(2);
  });

  it('met à jour (sauvegarde automatique) un brouillon', async () => {
    const w = await world();
    const draft = await w.service.createDraft(w.teacher, { subject: 'A', bodyHtml: '', targets: to() });
    const saved = await w.service.updateDraft(w.teacher, draft.id, { subject: 'B', bodyHtml: '<p>x</p>', targets: to(w.student) });
    expect(saved).toMatchObject({ id: draft.id, subject: 'B', bodyHtml: '<p>x</p>' });
    expect(saved.targets?.to).toEqual([{ userId: w.student.id }]);
  });

  it('le brouillon d\'un autre est introuvable (404), en lecture comme en modification et suppression', async () => {
    const w = await world();
    const draft = await w.service.createDraft(w.teacher, { subject: 'A', bodyHtml: '', targets: to() });
    for (const action of [
      () => w.service.updateDraft(w.staff, draft.id, { subject: 'X', bodyHtml: '', targets: to() }),
      () => w.service.deleteDraft(w.staff, draft.id),
      () => w.service.send(w.staff, { subject: 'X', bodyHtml: BODY, targets: to(w.student), draftId: draft.id }),
    ]) {
      expect(await rejection(action())).toBeInstanceOf(NotFoundError);
    }
    expect(w.store.messages.has(draft.id)).toBe(true);
  });

  it('supprime un brouillon avec sa copie de boîte et son fil', async () => {
    const w = await world();
    const draft = await w.service.createDraft(w.teacher, { subject: 'A', bodyHtml: '', targets: to() });
    await w.service.deleteDraft(w.teacher, draft.id);
    expect(w.store.messages.size).toBe(0);
    expect(w.store.entries).toHaveLength(0);
    expect(w.store.conversations.size).toBe(0);
    expect(await rejection(w.service.deleteDraft(w.teacher, draft.id))).toBeInstanceOf(NotFoundError);
  });

  it('un message déjà envoyé n\'est plus modifiable ni supprimable comme brouillon (409)', async () => {
    const w = await world();
    const { message } = await w.service.send(w.teacher, { subject: 'Info', bodyHtml: BODY, targets: to(w.student) });
    for (const action of [
      () => w.service.updateDraft(w.teacher, message.id, { subject: 'X', bodyHtml: '', targets: to() }),
      () => w.service.deleteDraft(w.teacher, message.id),
    ]) {
      const error = await rejection(action());
      expect(error).toBeInstanceOf(ConflictError);
      expect(error.code).toBe('MESSAGE_NOT_EDITABLE');
    }
  });
});


describe('MessageService : suppression définitive (RG35)', () => {
  it('supprime uniquement la copie de la corbeille et ne purge les fichiers qu’après la dernière copie', async () => {
    const w = await world();
    const draft = await w.service.createDraft(w.teacher, { subject: 'Pièce jointe', bodyHtml: BODY, targets: to(w.student) });
    await w.attachments.upload(w.teacher, draft.id, [{ originalName: 'note.txt', declaredMimeType: 'text/plain', buffer: Buffer.from('contenu') }]);
    const { message } = await w.service.send(w.teacher, { subject: 'Pièce jointe', bodyHtml: BODY, targets: to(w.student), draftId: draft.id });
    const uploadedAttachments = await w.attachmentStore.list(message.id);
    const uploadedAttachment = uploadedAttachments[0];
    if (!uploadedAttachment) throw new Error('La pièce jointe envoyée est introuvable dans le test.');
    const storagePath = `${message.id}/${uploadedAttachment.id}`;
    expect(w.fileStorage.files.has(storagePath)).toBe(true);

    await w.store.moveToTrash(w.student.id, message.id, w.kit.clock.now());
    await w.service.permanentlyDeleteFromTrash(w.student, message.id);
    expect(w.store.messages.has(message.id)).toBe(true);
    expect(w.store.entriesFor(message.id)).toHaveLength(1);
    expect(w.fileStorage.files.has(storagePath)).toBe(true);

    await w.store.moveToTrash(w.teacher.id, message.id, w.kit.clock.now());
    await w.service.permanentlyDeleteFromTrash(w.teacher, message.id);
    expect(w.store.messages.has(message.id)).toBe(false);
    expect(w.store.entriesFor(message.id)).toHaveLength(0);
    expect(w.fileStorage.files.has(storagePath)).toBe(false);
  });

  it('refuse la suppression si la copie n’est pas dans la corbeille', async () => {
    const w = await world();
    const { message } = await w.service.send(w.teacher, { subject: 'Info', bodyHtml: BODY, targets: to(w.student) });
    await expect(w.service.permanentlyDeleteFromTrash(w.student, message.id)).rejects.toMatchObject({ statusCode: 404 });
    expect(w.store.messages.has(message.id)).toBe(true);
  });
});

describe('MessageService : envoi (UC05, RG13, RG15)', () => {
  it('enregistre le message, les destinataires et les copies de boîte dans l\'ordre attendu', async () => {
    const w = await world();
    const { message, recipientCount } = await w.service.send(w.teacher, {
      subject: '  Réunion  ',
      bodyHtml: '<p>Bonjour</p><script>x</script>',
      targets: { to: [{ userId: w.student.id }], cc: [{ userId: w.staff.id }], bcc: [{ userId: w.student2.id }] },
    });

    expect(recipientCount).toBe(3);
    expect(message).toMatchObject({ subject: 'Réunion', bodyHtml: '<p>Bonjour</p>', status: 'SENDING', targets: null, parentMessageId: null });
    expect(message.sentAt).toEqual(w.kit.clock.now());
    expect(message.recipients.map((r) => [r.userId, r.type])).toEqual([
      [w.student.id, 'TO'],
      [w.staff.id, 'CC'],
      [w.student2.id, 'BCC'],
    ]);

    const entries = w.store.entriesFor(message.id);
    expect(entries.find((e) => e.userId === w.teacher.id)).toMatchObject({ box: 'SENT', readAt: w.kit.clock.now() });
    for (const user of [w.student, w.staff, w.student2]) {
      expect(entries.find((e) => e.userId === user.id)).toMatchObject({ box: 'INBOX', readAt: null });
    }
    expect(entries).toHaveLength(4);
    expect(w.store.lastSend?.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(w.store.messages.get(message.id)?.bodyText).toBe('Bonjour');
  });

  it('met les copies e-mail dans la file (identifiant seulement), une fois le message enregistré', async () => {
    const w = await world();
    const { message } = await w.service.send(w.teacher, { subject: 'Info', bodyHtml: BODY, targets: to(w.student) });
    expect(w.kit.publisher.messageJobs).toEqual([{ messageId: message.id }]);
  });

  it('une file indisponible ne fait pas perdre le message : il est enregistré et renvoyé', async () => {
    const w = await world();
    w.kit.publisher.failMessageJobs = true;
    const { message } = await w.service.send(w.teacher, { subject: 'Info', bodyHtml: BODY, targets: to(w.student) });
    expect(w.store.messages.get(message.id)?.status).toBe('SENDING');
    expect(w.kit.publisher.messageJobs).toHaveLength(0);
  });

  it('l\'envoi à une étiquette compte le nombre réel de destinataires (RG27)', async () => {
    const w = await world();
    const tag = addTag(w.kit, 'Groupe 2', 'ELEVE', [w.student.id, w.student2.id, w.student3.id]);
    const result = await w.service.send(w.teacher, { subject: 'Cours', bodyHtml: BODY, targets: { to: [{ tagId: tag }], cc: [], bcc: [] } });
    expect(result.recipientCount).toBe(3);
    expect(w.gate.released).toEqual([{ actorId: w.teacher.id, recipientCount: 3 }]);
    expect(w.store.recipients.every((r) => r.viaTagId === tag)).toBe(true);
  });

  it('l\'expéditeur voit tous les destinataires BCC dans le résultat', async () => {
    const w = await world();
    const { message } = await w.service.send(w.teacher, {
      subject: 'Info',
      bodyHtml: BODY,
      targets: { to: [{ userId: w.student.id }], cc: [], bcc: [{ userId: w.student2.id }] },
    });
    expect(message.recipients.map((r) => r.type)).toEqual(['TO', 'BCC']);
  });

  it('refuse un objet vide, trop long ou un corps vide après assainissement (400, rien d\'enregistré)', async () => {
    const w = await world();
    const cases: Array<[string, string, string]> = [
      ['   ', BODY, 'subject'],
      ['x'.repeat(201), BODY, 'subject'],
      ['Objet', '<script>alert(1)</script><p> </p>', 'bodyHtml'],
    ];
    for (const [subject, bodyHtml, path] of cases) {
      const error = await rejection(w.service.send(w.teacher, { subject, bodyHtml, targets: to(w.student) }));
      expect(error).toBeInstanceOf(ValidationError);
      expect(JSON.stringify(error.details)).toContain(path);
    }
    expect(w.store.messages.size).toBe(0);
  });

  it('une règle de destinataire violée n\'enregistre rien et ne consomme rien', async () => {
    const w = await world();
    const error = await rejection(w.service.send(w.student, { subject: 'Hello', bodyHtml: BODY, targets: to(w.admin) }));
    expect(error).toBeInstanceOf(RecipientError);
    expect(error.code).toBe('RECIPIENT_FORBIDDEN');
    expect(w.store.messages.size).toBe(0);
    expect(w.gate.released).toEqual([]);
    expect(w.kit.publisher.messageJobs).toEqual([]);
  });

  it('le crochet d\'envoi est appelé avant tout traitement ; son refus n\'enregistre rien', async () => {
    const w = await world();
    w.gate.assertError = new ConflictError('BANNED', 'Vous êtes banni.');
    const error = await rejection(w.service.send(w.teacher, { subject: 'Hello', bodyHtml: BODY, targets: to(w.student) }));
    expect(error.code).toBe('BANNED');
    expect(w.store.messages.size).toBe(0);

    w.gate.assertError = null;
    w.gate.releaseError = new ConflictError('QUOTA', 'Plafond atteint.');
    expect((await rejection(w.service.send(w.teacher, { subject: 'Hello', bodyHtml: BODY, targets: to(w.student) }))).code).toBe('QUOTA');
    expect(w.store.messages.size).toBe(0);
    expect(w.kit.publisher.messageJobs).toEqual([]);
  });

  it('envoie un brouillon : le même message passe de « Brouillons » à « Envoyés » et les destinataires saisis sont effacés', async () => {
    const w = await world();
    const draft = await w.service.createDraft(w.teacher, { subject: 'Brouillon', bodyHtml: '', targets: to(w.student) });
    const { message } = await w.service.send(w.teacher, { subject: 'Définitif', bodyHtml: BODY, targets: to(w.student, w.staff), draftId: draft.id });

    expect(message).toMatchObject({ id: draft.id, subject: 'Définitif', status: 'SENDING', targets: null });
    expect(w.store.messages.size).toBe(1);
    expect(w.store.entriesFor(draft.id).find((e) => e.userId === w.teacher.id)?.box).toBe('SENT');
    expect(w.store.entriesFor(draft.id)).toHaveLength(3);
    expect([...w.store.conversations.values()]).toEqual(['Définitif']);
  });

  it('un brouillon ne peut être envoyé qu\'une fois (409 au second envoi)', async () => {
    const w = await world();
    const draft = await w.service.createDraft(w.teacher, { subject: 'Info', bodyHtml: '', targets: to() });
    await w.service.send(w.teacher, { subject: 'Info', bodyHtml: BODY, targets: to(w.student), draftId: draft.id });
    const error = await rejection(w.service.send(w.teacher, { subject: 'Info', bodyHtml: BODY, targets: to(w.student), draftId: draft.id }));
    expect(error.code).toBe('MESSAGE_NOT_EDITABLE');
    expect(w.kit.publisher.messageJobs).toHaveLength(1);
  });
});

describe('MessageService : réponses (UC06, RG16)', () => {
  async function thread() {
    const w = await world();
    const { message } = await w.service.send(w.teacher, {
      subject: 'Réunion',
      bodyHtml: BODY,
      targets: { to: [{ userId: w.student.id }, { userId: w.student2.id }], cc: [{ userId: w.staff.id }], bcc: [{ userId: w.student3.id }] },
    });
    return { w, original: message };
  }

  it('la réponse rejoint le même fil, avec « Re: » et le message d\'origine comme parent', async () => {
    const { w, original } = await thread();
    const { message } = await w.service.reply(w.student, original.id, { bodyHtml: '<p>Merci</p>', targets: to(w.teacher) });
    expect(message).toMatchObject({ conversationId: original.conversationId, parentMessageId: original.id, subject: 'Re: Réunion', status: 'SENDING' });
    expect(w.store.entriesFor(message.id).map((e) => [e.userId, e.box])).toEqual([
      [w.student.id, 'SENT'],
      [w.teacher.id, 'INBOX'],
    ]);
    expect(w.kit.publisher.messageJobs.at(-1)).toEqual({ messageId: message.id });
  });

  it('on ne répond qu\'à un message dont on possède une copie ; un brouillon n\'est pas un échange', async () => {
    const { w, original } = await thread();
    const stranger = await w.make('Eve', 'Etrangère', ['ELEVE']);
    expect(await rejection(w.service.reply(stranger, original.id, { bodyHtml: BODY, targets: to(w.teacher) }))).toBeInstanceOf(NotFoundError);
    expect(await rejection(w.service.replySuggestion(stranger, original.id, 'reply'))).toBeInstanceOf(NotFoundError);
    const draft = await w.service.createDraft(w.teacher, { subject: 'x', bodyHtml: '', targets: to() });
    expect(await rejection(w.service.reply(w.teacher, draft.id, { bodyHtml: BODY, targets: to(w.student) }))).toBeInstanceOf(NotFoundError);
  });

  it('« répondre » écrit à l\'expéditeur seulement', async () => {
    const { w, original } = await thread();
    const suggestion = await w.service.replySuggestion(w.student, original.id, 'reply');
    expect(suggestion.subject).toBe('Re: Réunion');
    expect(suggestion.to.map((u) => u.userId)).toEqual([w.teacher.id]);
    expect(suggestion.cc).toEqual([]);
    expect(suggestion.bcc).toEqual([]);
  });

  it('« répondre à tous » reprend l\'expéditeur, les TO et les CC sauf soi-même, jamais les BCC des autres (RG17)', async () => {
    const { w, original } = await thread();
    const suggestion = await w.service.replySuggestion(w.student, original.id, 'all');
    expect(suggestion.to.map((u) => u.userId)).toEqual([w.teacher.id, w.student2.id]);
    expect(suggestion.cc.map((u) => u.userId)).toEqual([w.staff.id]);
    expect(suggestion.bcc).toEqual([]);
  });

  it('un destinataire en BCC qui répond à tous n\'expose personne d\'autre en BCC et ne se cite pas', async () => {
    const { w, original } = await thread();
    const suggestion = await w.service.replySuggestion(w.student3, original.id, 'all');
    expect(suggestion.to.map((u) => u.userId)).toEqual([w.teacher.id, w.student2.id, w.student.id]);
    expect(suggestion.cc.map((u) => u.userId)).toEqual([w.staff.id]);
    expect(JSON.stringify(suggestion)).not.toContain(w.student3.id);
  });

  it('un ADMIN en BCC n\'a pas de privilège de lecture dans la suggestion', async () => {
    const w = await world();
    const { message } = await w.service.send(w.teacher, {
      subject: 'Secret',
      bodyHtml: BODY,
      targets: { to: [{ userId: w.student.id }], cc: [], bcc: [{ userId: w.admin.id }, { userId: w.student2.id }] },
    });
    const suggestion = await w.service.replySuggestion(w.admin, message.id, 'all');
    expect(suggestion.to.map((u) => u.userId)).toEqual([w.teacher.id, w.student.id]);
    expect(suggestion.bcc).toEqual([]);
    expect(JSON.stringify(suggestion)).not.toContain(w.student2.id);
  });

  it('l\'expéditeur qui répond à son propre message réécrit à ses destinataires (BCC conservés en BCC)', async () => {
    const { w, original } = await thread();
    const simple = await w.service.replySuggestion(w.teacher, original.id, 'reply');
    expect(simple.to.map((u) => u.userId)).toEqual([w.student2.id, w.student.id]);
    expect(simple.cc).toEqual([]);
    expect(simple.bcc).toEqual([]);
    const all = await w.service.replySuggestion(w.teacher, original.id, 'all');
    expect(all.cc.map((u) => u.userId)).toEqual([w.staff.id]);
    expect(all.bcc.map((u) => u.userId)).toEqual([w.student3.id]);
  });

  it('écarte les personnes qu\'on ne peut plus joindre (compte désactivé, droit d\'envoi absent)', async () => {
    const w = await world();
    const { message } = await w.service.send(w.admin, { subject: 'Annonce', bodyHtml: BODY, targets: to(w.student, w.student2) });
    w.kit.users.users.get(w.student2.id)!.status = 'DISABLED';
    // L'ADMIN ne peut pas recevoir de réponse d'un élève (matrice d'envoi, H2) : il est écarté de la suggestion.
    const suggestion = await w.service.replySuggestion(w.student, message.id, 'all');
    expect(suggestion.to).toEqual([]);
    expect(suggestion.skipped.map((s) => s.userId).sort()).toEqual([w.admin.id, w.student2.id].sort());
  });

  it('répondre à un message d\'un ADMIN en tant qu\'élève est refusé par la matrice d\'envoi', async () => {
    const w = await world();
    const { message } = await w.service.send(w.admin, { subject: 'Annonce', bodyHtml: BODY, targets: to(w.student) });
    const error = await rejection(w.service.reply(w.student, message.id, { bodyHtml: BODY, targets: to(w.admin) }));
    expect(error.code).toBe('RECIPIENT_FORBIDDEN');
  });

  it('une réponse écrite depuis un brouillon de réponse reste dans le fil ; un brouillon d\'un autre message est refusé', async () => {
    const { w, original } = await thread();
    const other = (await w.service.send(w.teacher, { subject: 'Autre', bodyHtml: BODY, targets: to(w.student) })).message;
    const draft = await w.service.createDraft(w.student, { subject: '', bodyHtml: '', targets: to(), replyToId: original.id });
    expect(draft).toMatchObject({ subject: 'Re: Réunion', parentMessageId: original.id, conversationId: original.conversationId });

    const mismatch = await rejection(w.service.reply(w.student, other.id, { bodyHtml: BODY, targets: to(w.teacher), draftId: draft.id }));
    expect(mismatch.code).toBe('DRAFT_PARENT_MISMATCH');

    const { message } = await w.service.reply(w.student, original.id, { bodyHtml: BODY, targets: to(w.teacher), draftId: draft.id });
    expect(message).toMatchObject({ id: draft.id, parentMessageId: original.id, conversationId: original.conversationId });
  });
});
