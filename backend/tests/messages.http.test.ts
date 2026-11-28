import type { Express } from 'express';
import request from 'supertest';
import { buildTestApp } from './helpers/testApp';

async function setup(options: Parameters<typeof buildTestApp>[0] = {}) {
  const ctx = buildTestApp(options);
  const teacher = await ctx.addUser({ email: 'prof@test.local', firstName: 'Moussa', lastName: 'Ba', roles: ['PROFESSEUR'] });
  const student = await ctx.addUser({ email: 'awa@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE'] });
  const student2 = await ctx.addUser({ email: 'ben@test.local', firstName: 'Ben', lastName: 'Camara', roles: ['ELEVE'] });
  const admin = await ctx.addUser({ email: 'admin@test.local', firstName: 'Root', lastName: 'Admin', roles: ['ADMIN'] });
  return { ...ctx, teacher, student, student2, admin };
}

async function bearer(app: Express, email: string): Promise<string> {
  const login = await request(app).post('/api/auth/login').send({ email, password: 'Secret123!' });
  return `Bearer ${login.body.accessToken as string}`;
}

const BODY = '<p>Bonjour</p>';

describe('authentification', () => {
  it('toutes les routes de messages demandent un jeton (401)', async () => {
    const { app } = await setup();
    const id = '11111111-1111-4111-8111-111111111111';
    for (const [method, path] of [
      ['get', '/api/messages'],
      ['post', '/api/messages'],
      ['post', '/api/messages/drafts'],
      ['put', `/api/messages/${id}`],
      ['delete', `/api/messages/${id}`],
      ['get', `/api/messages/${id}`],
      ['get', `/api/messages/${id}/reply-suggestion`],
      ['post', `/api/messages/${id}/reply`],
      ['delete', `/api/messages/${id}/trash`],
    ] as const) {
      expect((await request(app)[method](path)).status).toBe(401);
    }
  });
});

describe('brouillons', () => {
  it('crée (201), met à jour (200) et supprime (204) un brouillon', async () => {
    const { app, student2 } = await setup();
    const auth = await bearer(app, 'awa@test.local');

    const created = await request(app).post('/api/messages/drafts').set('Authorization', auth).send({ subject: 'Brouillon', to: [{ userId: student2.id }] });
    expect(created.status).toBe(201);
    expect(created.body.draft).toMatchObject({ subject: 'Brouillon', status: 'DRAFT', bodyHtml: '' });
    expect(created.body.draft.targets.to).toEqual([{ userId: student2.id }]);

    const updated = await request(app).put(`/api/messages/${created.body.draft.id as string}`).set('Authorization', auth).send({ subject: 'Mis à jour', bodyHtml: '<p>x</p><script>y</script>' });
    expect(updated.status).toBe(200);
    expect(updated.body.draft).toMatchObject({ subject: 'Mis à jour', bodyHtml: '<p>x</p>' });
    expect(updated.body.draft.targets).toEqual({ to: [], cc: [], bcc: [] });

    expect((await request(app).delete(`/api/messages/${created.body.draft.id as string}`).set('Authorization', auth)).status).toBe(204);
    expect((await request(app).delete(`/api/messages/${created.body.draft.id as string}`).set('Authorization', auth)).status).toBe(404);
  });

  it('un brouillon vide est accepté ; un objet trop long ou une cible mal formée sont refusés (400)', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'awa@test.local');
    expect((await request(app).post('/api/messages/drafts').set('Authorization', auth).send({})).status).toBe(201);
    expect((await request(app).post('/api/messages/drafts').set('Authorization', auth).send({ subject: 'x'.repeat(201) })).status).toBe(400);
    expect((await request(app).post('/api/messages/drafts').set('Authorization', auth).send({ to: [{ userId: 'x' }] })).status).toBe(400);
    expect((await request(app).put('/api/messages/pas-un-uuid').set('Authorization', auth).send({})).status).toBe(400);
  });

  it('le brouillon d\'un autre utilisateur est introuvable (404)', async () => {
    const { app } = await setup();
    const draft = await request(app).post('/api/messages/drafts').set('Authorization', await bearer(app, 'awa@test.local')).send({ subject: 'Privé' });
    const other = await bearer(app, 'ben@test.local');
    expect((await request(app).put(`/api/messages/${draft.body.draft.id as string}`).set('Authorization', other).send({})).status).toBe(404);
    expect((await request(app).delete(`/api/messages/${draft.body.draft.id as string}`).set('Authorization', other)).status).toBe(404);
  });
});

describe('POST /api/messages', () => {
  it('envoie un message (201) et ne renvoie jamais d\'adresse e-mail', async () => {
    const { app, student, student2, messages, kit } = await setup().then((c) => ({ ...c, kit: c }));
    const res = await request(app)
      .post('/api/messages')
      .set('Authorization', await bearer(app, 'prof@test.local'))
      .send({ subject: 'Réunion', bodyHtml: BODY, to: [{ userId: student.id }], bcc: [{ userId: student2.id }] });

    expect(res.status).toBe(201);
    expect(res.body.recipientCount).toBe(2);
    expect(res.body.message).toMatchObject({ subject: 'Réunion', status: 'SENDING', bodyHtml: BODY });
    expect(res.body.message.recipients.map((r: { type: string }) => r.type)).toEqual(['TO', 'BCC']);
    expect(JSON.stringify(res.body)).not.toContain('@test.local');
    expect(kit.publisher.messageJobs).toEqual([{ messageId: res.body.message.id }]);
    expect(messages.store.entries).toHaveLength(3);
  });

  it('400 si l\'objet ou le corps manquent', async () => {
    const { app, student } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    const noSubject = await request(app).post('/api/messages').set('Authorization', auth).send({ bodyHtml: BODY, to: [{ userId: student.id }] });
    expect(noSubject.status).toBe(400);
    const noBody = await request(app).post('/api/messages').set('Authorization', auth).send({ subject: 'x', to: [{ userId: student.id }] });
    expect(noBody.status).toBe(400);
    const emptyAfterSanitize = await request(app).post('/api/messages').set('Authorization', auth).send({ subject: 'x', bodyHtml: '<script>a</script>', to: [{ userId: student.id }] });
    expect(emptyAfterSanitize.status).toBe(400);
    expect(emptyAfterSanitize.body.code).toBe('VALIDATION_ERROR');
  });

  it('422 avec le code métier : destinataire interdit, groupe pour un élève, aucun destinataire', async () => {
    const { app, admin, student2 } = await setup();
    const auth = await bearer(app, 'awa@test.local');
    const forbidden = await request(app).post('/api/messages').set('Authorization', auth).send({ subject: 'x', bodyHtml: BODY, to: [{ userId: admin.id }] });
    expect(forbidden.status).toBe(422);
    expect(forbidden.body.code).toBe('RECIPIENT_FORBIDDEN');
    const group = await request(app).post('/api/messages').set('Authorization', auth).send({ subject: 'x', bodyHtml: BODY, to: [{ tagId: '11111111-1111-4111-8111-111111111111' }] });
    expect(group.body.code).toBe('GROUP_FORBIDDEN');
    const none = await request(app).post('/api/messages').set('Authorization', auth).send({ subject: 'x', bodyHtml: BODY });
    expect(none.body.code).toBe('NO_RECIPIENT');
    const ok = await request(app).post('/api/messages').set('Authorization', auth).send({ subject: 'x', bodyHtml: BODY, to: [{ userId: student2.id }] });
    expect(ok.status).toBe(201);
  });

  it('envoie un brouillon (draftId) puis refuse un second envoi (409)', async () => {
    const { app, student } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    const draft = await request(app).post('/api/messages/drafts').set('Authorization', auth).send({ subject: 'Info' });
    const payload = { subject: 'Info', bodyHtml: BODY, to: [{ userId: student.id }], draftId: draft.body.draft.id };
    const sent = await request(app).post('/api/messages').set('Authorization', auth).send(payload);
    expect(sent.status).toBe(201);
    expect(sent.body.message.id).toBe(draft.body.draft.id);
    const again = await request(app).post('/api/messages').set('Authorization', auth).send(payload);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('MESSAGE_NOT_EDITABLE');
  });

  it('limite le nombre d\'envois par utilisateur (429)', async () => {
    const { app, student } = await setup({ messageSendLimit: 2 });
    const auth = await bearer(app, 'prof@test.local');
    const send = () => request(app).post('/api/messages').set('Authorization', auth).send({ subject: 'x', bodyHtml: BODY, to: [{ userId: student.id }] });
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(429);
    // Un autre utilisateur n'est pas bloqué par le compteur du premier.
    const other = await request(app).post('/api/messages').set('Authorization', await bearer(app, 'admin@test.local')).send({ subject: 'x', bodyHtml: BODY, to: [{ userId: student.id }] });
    expect(other.status).toBe(201);
  });
});

describe('réponses', () => {
  async function sent() {
    const ctx = await setup();
    const res = await request(ctx.app)
      .post('/api/messages')
      .set('Authorization', await bearer(ctx.app, 'prof@test.local'))
      .send({ subject: 'Réunion', bodyHtml: BODY, to: [{ userId: ctx.student.id }, { userId: ctx.student2.id }] });
    return { ...ctx, original: res.body.message as { id: string; conversationId: string } };
  }

  it('suggère les destinataires, puis enregistre la réponse dans le même fil (201)', async () => {
    const { app, teacher, student2, original } = await sent();
    const auth = await bearer(app, 'awa@test.local');

    const suggestion = await request(app).get(`/api/messages/${original.id}/reply-suggestion?mode=all`).set('Authorization', auth);
    expect(suggestion.status).toBe(200);
    expect(suggestion.body.subject).toBe('Re: Réunion');
    expect(suggestion.body.to.map((u: { userId: string }) => u.userId)).toEqual([teacher.id, student2.id]);
    expect(JSON.stringify(suggestion.body)).not.toContain('@test.local');

    const reply = await request(app).post(`/api/messages/${original.id}/reply`).set('Authorization', auth).send({ bodyHtml: '<p>Merci</p>', to: [{ userId: teacher.id }] });
    expect(reply.status).toBe(201);
    expect(reply.body.message).toMatchObject({ conversationId: original.conversationId, parentMessageId: original.id, subject: 'Re: Réunion' });
  });

  it('404 pour un message dont on n\'a pas de copie ; 400 pour un mode inconnu', async () => {
    const { app, admin, original } = await sent();
    const outsider = await bearer(app, 'admin@test.local');
    expect((await request(app).get(`/api/messages/${original.id}/reply-suggestion`).set('Authorization', outsider)).status).toBe(404);
    expect((await request(app).post(`/api/messages/${original.id}/reply`).set('Authorization', outsider).send({ bodyHtml: BODY, to: [{ userId: admin.id }] })).status).toBe(404);
    const student = await bearer(app, 'awa@test.local');
    expect((await request(app).get(`/api/messages/${original.id}/reply-suggestion?mode=tous`).set('Authorization', student)).status).toBe(400);
  });
});


describe('boîtes aux lettres', () => {
  it('liste la réception, les envoyés et les brouillons sans exposer les copies cachées', async () => {
    const { app, teacher, student, student2 } = await setup();
    const teacherAuth = await bearer(app, 'prof@test.local');
    const studentAuth = await bearer(app, 'awa@test.local');

    const draft = await request(app)
      .post('/api/messages/drafts')
      .set('Authorization', teacherAuth)
      .send({ subject: 'Brouillon privé', bodyHtml: '<p>En préparation</p>' });
    expect(draft.status).toBe(201);

    const sent = await request(app)
      .post('/api/messages')
      .set('Authorization', teacherAuth)
      .send({
        subject: 'Réunion de rentrée',
        bodyHtml: BODY,
        to: [{ userId: student.id }],
        bcc: [{ userId: student2.id }],
      });
    expect(sent.status).toBe(201);

    const inbox = await request(app).get('/api/messages?box=INBOX').set('Authorization', studentAuth);
    expect(inbox.status).toBe(200);
    expect(inbox.body.total).toBe(1);
    expect(inbox.body.items[0]).toMatchObject({
      id: sent.body.message.id,
      subject: 'Réunion de rentrée',
      sender: { id: teacher.id, firstName: 'Moussa', lastName: 'Ba' },
    });
    expect(JSON.stringify(inbox.body)).not.toContain('ben@test.local');

    const sentBox = await request(app).get('/api/messages?box=SENT').set('Authorization', teacherAuth);
    expect(sentBox.status).toBe(200);
    expect(sentBox.body.total).toBe(1);
    expect(sentBox.body.items[0].recipients).toHaveLength(2);

    const drafts = await request(app).get('/api/messages?box=DRAFTS').set('Authorization', teacherAuth);
    expect(drafts.status).toBe(200);
    expect(drafts.body.total).toBe(1);
    expect(drafts.body.items[0].subject).toBe('Brouillon privé');
  });

  it('supprime définitivement uniquement la copie de l’utilisateur depuis la corbeille', async () => {
    const { app, student, teacher } = await setup();
    const teacherAuth = await bearer(app, 'prof@test.local');
    const studentAuth = await bearer(app, 'awa@test.local');
    const sent = await request(app).post('/api/messages').set('Authorization', teacherAuth).send({
      subject: 'À supprimer', bodyHtml: BODY, to: [{ userId: student.id }],
    });
    const id = sent.body.message.id as string;

    const forbidden = await request(app).delete(`/api/messages/${id}/trash`).set('Authorization', studentAuth);
    expect(forbidden.status).toBe(404);

    expect((await request(app).post(`/api/messages/${id}/trash`).set('Authorization', studentAuth)).status).toBe(204);
    expect((await request(app).delete(`/api/messages/${id}/trash`).set('Authorization', studentAuth)).status).toBe(204);
    expect((await request(app).get(`/api/messages/${id}`).set('Authorization', studentAuth)).status).toBe(404);

    const senderCopy = await request(app).get('/api/messages?box=SENT').set('Authorization', teacherAuth);
    expect(senderCopy.body.items).toHaveLength(1);
    expect(senderCopy.body.items[0].id).toBe(id);
  });

  it('recherche dans objet et contenu, applique la pagination et valide les paramètres', async () => {
    const { app, student } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    for (const subject of ['Cours de mathématiques', 'Information importante']) {
      await request(app).post('/api/messages').set('Authorization', auth).send({
        subject, bodyHtml: '<p>Planning universitaire</p>', to: [{ userId: student.id }],
      });
    }
    const result = await request(app)
      .get('/api/messages?box=SENT&q=math%C3%A9matiques&page=1&pageSize=1')
      .set('Authorization', auth);
    expect(result.status).toBe(200);
    expect(result.body.total).toBe(1);
    expect(result.body.items[0].subject).toBe('Cours de mathématiques');

    const invalid = await request(app).get('/api/messages?box=INCONNUE').set('Authorization', auth);
    expect(invalid.status).toBe(400);
    // Un autre utilisateur ne voit pas les messages envoyés par le professeur.
    const other = await request(app).get('/api/messages?box=SENT').set('Authorization', await bearer(app, 'awa@test.local'));
    expect(other.body.total).toBe(0);
  });
});


describe('consultation d’un message et accusé de lecture', () => {
  it('renvoie le message et le fil, puis marque la copie reçue comme lue à la première ouverture', async () => {
    const { app, teacher, student, student2, messages, kit } = await setup().then((ctx) => ({ ...ctx, kit: ctx }));
    const teacherAuth = await bearer(app, 'prof@test.local');
    const studentAuth = await bearer(app, 'awa@test.local');

    const first = await request(app).post('/api/messages').set('Authorization', teacherAuth).send({
      subject: 'Fil de discussion', bodyHtml: '<p>Premier message</p>',
      to: [{ userId: student.id }], bcc: [{ userId: student2.id }],
    });
    expect(first.status).toBe(201);
    const firstId = first.body.message.id as string;

    const reply = await request(app).post(`/api/messages/${firstId}/reply`).set('Authorization', studentAuth).send({
      bodyHtml: '<p>Ma réponse</p>', to: [{ userId: teacher.id }],
    });
    expect(reply.status).toBe(201);

    const firstOpen = await request(app).get(`/api/messages/${firstId}`).set('Authorization', studentAuth);
    expect(firstOpen.status).toBe(200);
    expect(firstOpen.body.message).toMatchObject({ id: firstId, bodyHtml: '<p>Premier message</p>' });
    expect(firstOpen.body.thread).toHaveLength(2);
    expect(firstOpen.body.thread[1]).toMatchObject({ bodyHtml: '<p>Ma réponse</p>', sender: { id: student.id } });
    expect(firstOpen.body.message.readAt).toBe(kit.clock.now().toISOString());
    expect(messages.store.entries.find((entry) => entry.userId === student.id && entry.messageId === firstId)?.readAt).toEqual(kit.clock.now());

    const secondOpen = await request(app).get(`/api/messages/${firstId}`).set('Authorization', studentAuth);
    expect(secondOpen.status).toBe(200);
    expect(secondOpen.body.message.readAt).toBe(firstOpen.body.message.readAt);

    // Le destinataire BCC n'est jamais révélé à un autre participant du fil.
    expect(JSON.stringify(firstOpen.body)).not.toContain('Ben');
    const bccOpen = await request(app).get(`/api/messages/${firstId}`).set('Authorization', await bearer(app, 'ben@test.local'));
    expect(bccOpen.status).toBe(200);
    expect(bccOpen.body.message.recipients).toEqual([
      { userId: student.id, firstName: 'Awa', lastName: 'Diallo', type: 'TO' },
      { userId: student2.id, firstName: 'Ben', lastName: 'Camara', type: 'BCC' },
    ]);
  });

  it('renvoie 404 si le compte ne possède aucune copie du message', async () => {
    const { app, student } = await setup();
    const sent = await request(app).post('/api/messages').set('Authorization', await bearer(app, 'prof@test.local')).send({
      subject: 'Privé', bodyHtml: BODY, to: [{ userId: student.id }],
    });
    const outsider = await request(app).get(`/api/messages/${sent.body.message.id as string}`).set('Authorization', await bearer(app, 'admin@test.local'));
    expect(outsider.status).toBe(404);
  });
});

describe('accusés de lecture (RG37) et consultation élargie', () => {
  async function sentFromTeacher() {
    const ctx = await setup();
    const teacherAuth = await bearer(ctx.app, 'prof@test.local');
    const sent = await request(ctx.app).post('/api/messages').set('Authorization', teacherAuth).send({
      subject: 'Accusés', bodyHtml: BODY, to: [{ userId: ctx.student.id }], bcc: [{ userId: ctx.student2.id }],
    });
    expect(sent.status).toBe(201);
    return { ...ctx, teacherAuth, messageId: sent.body.message.id as string };
  }

  it("l'expéditeur voit qui a ouvert le message (BCC compris) ; la date n'apparaît qu'après la première ouverture", async () => {
    const { app, teacherAuth, messageId, student, student2, kit } = await sentFromTeacher().then((c) => ({ ...c, kit: c }));

    const before = await request(app).get(`/api/messages/${messageId}`).set('Authorization', teacherAuth);
    expect(before.status).toBe(200);
    expect(before.body.message.recipients).toEqual([
      { userId: student.id, firstName: 'Awa', lastName: 'Diallo', type: 'TO', readAt: null },
      { userId: student2.id, firstName: 'Ben', lastName: 'Camara', type: 'BCC', readAt: null },
    ]);

    await request(app).get(`/api/messages/${messageId}`).set('Authorization', await bearer(app, 'awa@test.local'));

    const after = await request(app).get(`/api/messages/${messageId}`).set('Authorization', teacherAuth);
    const byUser = Object.fromEntries(
      (after.body.message.recipients as Array<{ userId: string; readAt: string | null }>).map((r) => [r.userId, r.readAt]),
    );
    expect(byUser[student.id]).toBe(kit.clock.now().toISOString());
    expect(byUser[student2.id]).toBeNull();
  });

  it("un destinataire ne voit jamais les accusés de lecture des autres", async () => {
    const { app, messageId, student } = await sentFromTeacher();
    const studentAuth = await bearer(app, 'awa@test.local');
    const view = await request(app).get(`/api/messages/${messageId}`).set('Authorization', studentAuth);
    expect(view.status).toBe(200);
    for (const recipient of view.body.message.recipients as Array<Record<string, unknown>>) {
      expect(recipient).not.toHaveProperty('readAt');
    }
    expect(view.body.message.readAt).not.toBeNull(); // sa propre copie, elle, est bien marquée lue
    expect(student.id).toBeDefined();
  });

  it("l'expéditeur peut ouvrir son message même s'il est en échec ou rejeté", async () => {
    const { app, teacherAuth, messageId, messages } = await sentFromTeacher();
    for (const status of ['FAILED', 'REJECTED', 'PENDING_VALIDATION'] as const) {
      const stored = messages.store.messages.get(messageId);
      if (!stored) throw new Error('message absent');
      stored.status = status;
      const res = await request(app).get(`/api/messages/${messageId}`).set('Authorization', teacherAuth);
      expect(res.status).toBe(200);
      expect(res.body.message.status).toBe(status);
    }
  });

  it('un message placé dans la corbeille reste consultable (et restaurable) mais ne pollue pas le fil des autres consultations', async () => {
    const { app, messageId } = await sentFromTeacher();
    const studentAuth = await bearer(app, 'awa@test.local');
    expect((await request(app).post(`/api/messages/${messageId}/trash`).set('Authorization', studentAuth)).status).toBe(204);

    const open = await request(app).get(`/api/messages/${messageId}`).set('Authorization', studentAuth);
    expect(open.status).toBe(200);
    expect(open.body.message.id).toBe(messageId);
    expect(open.body.thread).toHaveLength(1);

    expect((await request(app).post(`/api/messages/${messageId}/restore`).set('Authorization', studentAuth)).status).toBe(204);
  });

  it("un brouillon n'est pas consultable par cette route (404), même par son auteur", async () => {
    const { app, teacherAuth } = await sentFromTeacher();
    const draft = await request(app).post('/api/messages/drafts').set('Authorization', teacherAuth).send({ subject: 'Brouillon', bodyHtml: BODY });
    expect(draft.status).toBe(201);
    const res = await request(app).get(`/api/messages/${draft.body.draft.id as string}`).set('Authorization', teacherAuth);
    expect(res.status).toBe(404);
  });
});
