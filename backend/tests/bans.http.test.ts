import type { Express } from 'express';
import request from 'supertest';
import { buildTestApp } from './helpers/testApp';

/** L'horloge du service de test est figée (FakeClock) : les dates de fin se calculent à partir d'elle, pas de l'heure réelle. */
let clockNow: () => Date = () => new Date();

async function setup() {
  const ctx = buildTestApp();
  clockNow = ctx.clock.now;
  const admin = await ctx.addUser({ email: 'admin@test.local', firstName: 'Root', lastName: 'Admin', roles: ['ADMIN'] });
  const staff = await ctx.addUser({ email: 'adm@test.local', firstName: 'Fatou', lastName: 'Sow', roles: ['ADMINISTRATION'] });
  const teacher = await ctx.addUser({ email: 'prof@test.local', firstName: 'Moussa', lastName: 'Ba', roles: ['PROFESSEUR'] });
  const student = await ctx.addUser({ email: 'awa@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE'] });
  const student2 = await ctx.addUser({ email: 'ben@test.local', firstName: 'Ben', lastName: 'Camara', roles: ['ELEVE'] });
  return { ...ctx, admin, staff, teacher, student, student2 };
}

async function bearer(app: Express, email: string): Promise<string> {
  const login = await request(app).post('/api/auth/login').send({ email, password: 'Secret123!' });
  return `Bearer ${login.body.accessToken as string}`;
}

const inHours = (hours: number): string => new Date(clockNow().getTime() + hours * 3_600_000).toISOString();
const BODY = '<p>Bonjour</p>';
const ID = '11111111-1111-4111-8111-111111111111';

describe('/api/bans : accès', () => {
  it('401 sans jeton sur toutes les routes', async () => {
    const { app } = await setup();
    expect((await request(app).get('/api/bans')).status).toBe(401);
    expect((await request(app).get('/api/bans/me')).status).toBe(401);
    expect((await request(app).post('/api/bans').send({})).status).toBe(401);
    expect((await request(app).post(`/api/bans/${ID}/lift`)).status).toBe(401);
  });

  it("403 pour l'administration, un professeur et un élève sur la gestion ; seul l'ADMIN passe", async () => {
    const { app, student2 } = await setup();
    for (const email of ['adm@test.local', 'prof@test.local', 'awa@test.local']) {
      const auth = await bearer(app, email);
      expect((await request(app).get('/api/bans').set('Authorization', auth)).status).toBe(403);
      expect((await request(app).post('/api/bans').set('Authorization', auth).send({ userId: student2.id, endsAt: inHours(2) })).status).toBe(403);
      expect((await request(app).post(`/api/bans/${ID}/lift`).set('Authorization', auth)).status).toBe(403);
    }
    expect((await request(app).get('/api/bans').set('Authorization', await bearer(app, 'admin@test.local'))).status).toBe(200);
  });
});

describe('POST /api/bans', () => {
  it('201 : crée un ban manuel (motif nettoyé) sans donnée sensible, et le journalise', async () => {
    const { app, student, admin, audit } = await setup();
    const res = await request(app)
      .post('/api/bans')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .send({ userId: student.id, endsAt: inHours(24), reason: '  Spam  ' });

    expect(res.status).toBe(201);
    expect(res.body.ban).toMatchObject({
      kind: 'MANUAL',
      reason: 'Spam',
      state: 'ACTIVE',
      createdById: admin.id,
      user: { id: student.id, email: 'awa@test.local', firstName: 'Awa', lastName: 'Diallo' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    expect(audit.actions()).toContain('BAN_CREATED');
  });

  it('201 sans motif (facultatif) ; un motif vide devient null', async () => {
    const { app, student, student2 } = await setup();
    const auth = await bearer(app, 'admin@test.local');
    const a = await request(app).post('/api/bans').set('Authorization', auth).send({ userId: student.id, endsAt: inHours(2) });
    const b = await request(app).post('/api/bans').set('Authorization', auth).send({ userId: student2.id, endsAt: inHours(2), reason: '   ' });
    expect(a.body.ban.reason).toBeNull();
    expect(b.body.ban.reason).toBeNull();
  });

  it('400 : la date de fin est obligatoire (RG31), le format doit être ISO 8601, le motif limité à 500 caractères', async () => {
    const { app, student } = await setup();
    const auth = await bearer(app, 'admin@test.local');
    const paths = async (body: object) =>
      ((await request(app).post('/api/bans').set('Authorization', auth).send(body)).body.details as Array<{ path: string }>).map((d) => d.path);

    expect(await paths({ userId: student.id })).toContain('endsAt');
    expect(await paths({ userId: student.id, endsAt: 'demain' })).toContain('endsAt');
    expect(await paths({ userId: student.id, endsAt: '2030-01-01T10:00:00' })).toContain('endsAt');
    expect(await paths({ userId: 'pas-un-uuid', endsAt: inHours(2) })).toContain('userId');
    expect(await paths({ userId: student.id, endsAt: inHours(2), reason: 'x'.repeat(501) })).toContain('reason');
    expect((await request(app).post('/api/bans').set('Authorization', auth).send({ userId: student.id, endsAt: inHours(2) })).status).toBe(201);
  });

  it('422 : date passée, plus de 365 jours, auto-bannissement ; 404 : compte inconnu ; 409 : déjà banni', async () => {
    const { app, student, admin } = await setup();
    const auth = await bearer(app, 'admin@test.local');
    const post = (body: object) => request(app).post('/api/bans').set('Authorization', auth).send(body);

    expect((await post({ userId: student.id, endsAt: inHours(-2) })).body.code).toBe('BAN_END_IN_PAST');
    expect((await post({ userId: student.id, endsAt: inHours(400 * 24) })).body.code).toBe('BAN_TOO_LONG');
    expect((await post({ userId: admin.id, endsAt: inHours(2) })).body.code).toBe('CANNOT_BAN_SELF');
    expect((await post({ userId: ID, endsAt: inHours(2) })).status).toBe(404);
    expect((await post({ userId: student.id, endsAt: inHours(2) })).status).toBe(201);
    const again = await post({ userId: student.id, endsAt: inHours(5) });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ALREADY_BANNED');
  });
});

describe('GET /api/bans et levée', () => {
  it('liste les bans en cours par défaut, l\'historique et tous ; refuse un filtre inconnu (400)', async () => {
    const { app, student, student2 } = await setup();
    const auth = await bearer(app, 'admin@test.local');
    const first = await request(app).post('/api/bans').set('Authorization', auth).send({ userId: student.id, endsAt: inHours(2) });
    await request(app).post('/api/bans').set('Authorization', auth).send({ userId: student2.id, endsAt: inHours(3) });
    await request(app).post(`/api/bans/${first.body.ban.id as string}/lift`).set('Authorization', auth);

    const active = await request(app).get('/api/bans').set('Authorization', auth);
    expect(active.body).toMatchObject({ page: 1, pageSize: 50, total: 1 });
    expect(active.body.items[0].user.id).toBe(student2.id);

    const history = await request(app).get('/api/bans?state=history').set('Authorization', auth);
    expect(history.body.items.map((ban: { state: string }) => ban.state)).toEqual(['LIFTED']);
    expect((await request(app).get('/api/bans?state=all').set('Authorization', auth)).body.total).toBe(2);
    expect((await request(app).get(`/api/bans?state=all&userId=${student.id}`).set('Authorization', auth)).body.total).toBe(1);
    expect((await request(app).get('/api/bans?state=nope').set('Authorization', auth)).status).toBe(400);
  });

  it('POST /:id/lift : lève le ban (journalisé) ; 409 la seconde fois ; 404 inconnu ; 400 identifiant invalide', async () => {
    const { app, student, audit } = await setup();
    const auth = await bearer(app, 'admin@test.local');
    const created = await request(app).post('/api/bans').set('Authorization', auth).send({ userId: student.id, endsAt: inHours(5) });
    const id = created.body.ban.id as string;

    const lifted = await request(app).post(`/api/bans/${id}/lift`).set('Authorization', auth);
    expect(lifted.status).toBe(200);
    expect(lifted.body.ban).toMatchObject({ state: 'LIFTED' });
    expect(audit.actions()).toContain('BAN_LIFTED');

    const second = await request(app).post(`/api/bans/${id}/lift`).set('Authorization', auth);
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('BAN_NOT_ACTIVE');
    expect((await request(app).post(`/api/bans/${ID}/lift`).set('Authorization', auth)).status).toBe(404);
    expect((await request(app).post('/api/bans/pas-un-uuid/lift').set('Authorization', auth)).status).toBe(400);
  });
});

describe('effet du ban sur la messagerie (RG32, RG34)', () => {
  it('un banni ne peut ni envoyer (403 BANNED + date de fin) ni répondre, mais lit, range et supprime ses messages', async () => {
    const { app, student, teacher } = await setup();
    const adminAuth = await bearer(app, 'admin@test.local');
    const studentAuth = await bearer(app, 'awa@test.local');
    const teacherAuth = await bearer(app, 'prof@test.local');

    // Le professeur écrit à l'élève avant le ban.
    const sent = await request(app).post('/api/messages').set('Authorization', teacherAuth).send({ subject: 'Info', bodyHtml: BODY, to: [{ userId: student.id }] });
    const messageId = sent.body.message.id as string;

    const endsAt = inHours(24);
    await request(app).post('/api/bans').set('Authorization', adminAuth).send({ userId: student.id, endsAt });

    const blocked = await request(app).post('/api/messages').set('Authorization', studentAuth).send({ subject: 'x', bodyHtml: BODY, to: [{ userId: teacher.id }] });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('BANNED');
    expect(blocked.body.details).toEqual({ endsAt, kind: 'MANUAL' });

    const reply = await request(app).post(`/api/messages/${messageId}/reply`).set('Authorization', studentAuth).send({ bodyHtml: BODY, to: [{ userId: teacher.id }] });
    expect(reply.status).toBe(403);
    expect(reply.body.code).toBe('BANNED');

    // Lire, ranger, supprimer : toujours possible.
    expect((await request(app).get('/api/messages?box=INBOX').set('Authorization', studentAuth)).status).toBe(200);
    expect((await request(app).get(`/api/messages/${messageId}`).set('Authorization', studentAuth)).status).toBe(200);
    expect((await request(app).patch(`/api/messages/${messageId}/star`).set('Authorization', studentAuth).send({ isStarred: true })).status).toBeLessThan(300);
    expect((await request(app).post(`/api/messages/${messageId}/trash`).set('Authorization', studentAuth)).status).toBeLessThan(300);
  });

  it("la levée du ban rend l'envoi possible ; les autres utilisateurs ne sont jamais concernés", async () => {
    const { app, student, student2, teacher } = await setup();
    const adminAuth = await bearer(app, 'admin@test.local');
    const created = await request(app).post('/api/bans').set('Authorization', adminAuth).send({ userId: student.id, endsAt: inHours(24) });

    const other = await request(app).post('/api/messages').set('Authorization', await bearer(app, 'ben@test.local')).send({ subject: 'x', bodyHtml: BODY, to: [{ userId: teacher.id }] });
    expect(other.status).toBe(201);

    const studentAuth = await bearer(app, 'awa@test.local');
    const payload = { subject: 'x', bodyHtml: BODY, to: [{ userId: student2.id }] };
    expect((await request(app).post('/api/messages').set('Authorization', studentAuth).send(payload)).status).toBe(403);
    await request(app).post(`/api/bans/${created.body.ban.id as string}/lift`).set('Authorization', adminAuth);
    expect((await request(app).post('/api/messages').set('Authorization', studentAuth).send(payload)).status).toBe(201);
  });

  it('GET /api/bans/me : renvoie la sanction en cours de l\'utilisateur connecté, null sinon', async () => {
    const { app, student } = await setup();
    const adminAuth = await bearer(app, 'admin@test.local');
    const studentAuth = await bearer(app, 'awa@test.local');
    expect((await request(app).get('/api/bans/me').set('Authorization', studentAuth)).body).toEqual({ ban: null });

    const endsAt = inHours(6);
    await request(app).post('/api/bans').set('Authorization', adminAuth).send({ userId: student.id, endsAt, reason: 'Spam' });
    const mine = await request(app).get('/api/bans/me').set('Authorization', studentAuth);
    expect(mine.body.ban).toMatchObject({ kind: 'MANUAL', reason: 'Spam', endsAt });
    expect(Object.keys(mine.body.ban).sort()).toEqual(['endsAt', 'kind', 'reason', 'startsAt']);
  });
});
