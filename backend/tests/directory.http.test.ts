import type { Express } from 'express';
import request from 'supertest';
import { addTag } from './helpers/directoryFakes';
import { buildTestApp } from './helpers/testApp';

async function setup() {
  const ctx = buildTestApp();
  const student = await ctx.addUser({ email: 'awa@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE'] });
  const student2 = await ctx.addUser({ email: 'ben@test.local', firstName: 'Ben', lastName: 'Camara', roles: ['ELEVE'] });
  const teacher = await ctx.addUser({ email: 'prof@test.local', firstName: 'Moussa', lastName: 'Ba', roles: ['PROFESSEUR'] });
  const admin = await ctx.addUser({ email: 'admin@test.local', firstName: 'Root', lastName: 'Admin', roles: ['ADMIN'] });
  await ctx.addUser({ email: 'off@test.local', firstName: 'Oumar', lastName: 'Off', roles: ['ELEVE'], status: 'DISABLED' });
  const tag = addTag(ctx, 'Groupe 2', 'ELEVE', [student.id, student2.id]);
  return { ...ctx, student, student2, teacher, admin, tag };
}

async function bearer(app: Express, email: string): Promise<string> {
  const login = await request(app).post('/api/auth/login').send({ email, password: 'Secret123!' });
  return `Bearer ${login.body.accessToken as string}`;
}

describe('GET /api/directory/users', () => {
  it('401 sans jeton', async () => {
    const { app } = await setup();
    expect((await request(app).get('/api/directory/users')).status).toBe(401);
  });

  it('un élève ne voit ni l\'ADMIN, ni lui-même, ni les comptes désactivés', async () => {
    const { app } = await setup();
    const res = await request(app).get('/api/directory/users').set('Authorization', await bearer(app, 'awa@test.local'));
    expect(res.status).toBe(200);
    expect(res.body.users.map((u: { lastName: string }) => u.lastName)).toEqual(['Ba', 'Camara']);
  });

  it('ne renvoie jamais d\'adresse e-mail ni de statut, mais les étiquettes', async () => {
    const { app, student2 } = await setup();
    const res = await request(app).get('/api/directory/users?q=ben').set('Authorization', await bearer(app, 'prof@test.local'));
    expect(res.body.users).toEqual([
      { id: student2.id, firstName: 'Ben', lastName: 'Camara', roles: ['ELEVE'], tags: [{ id: expect.any(String), name: 'Groupe 2' }] },
    ]);
    expect(JSON.stringify(res.body)).not.toContain('@test.local');
  });

  it('un professeur voit tout le monde, ADMIN compris', async () => {
    const { app } = await setup();
    const res = await request(app).get('/api/directory/users').set('Authorization', await bearer(app, 'prof@test.local'));
    expect(res.body.users.map((u: { lastName: string }) => u.lastName)).toEqual(['Admin', 'Camara', 'Diallo']);
  });

  it('recherche multi-mots, limite et validation de la requête', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    const found = await request(app).get('/api/directory/users?q=awa%20dia').set('Authorization', auth);
    expect(found.body.users).toHaveLength(1);
    const limited = await request(app).get('/api/directory/users?limit=1').set('Authorization', auth);
    expect(limited.body.users).toHaveLength(1);
    expect((await request(app).get('/api/directory/users?limit=500').set('Authorization', auth)).status).toBe(400);
  });
});

describe('GET /api/directory/groups', () => {
  it('403 pour un élève, liste avec effectifs pour un professeur', async () => {
    const { app, tag } = await setup();
    expect((await request(app).get('/api/directory/groups').set('Authorization', await bearer(app, 'awa@test.local'))).status).toBe(403);
    const res = await request(app).get('/api/directory/groups').set('Authorization', await bearer(app, 'prof@test.local'));
    expect(res.status).toBe(200);
    expect(res.body.groups).toEqual([
      { id: tag, name: 'Groupe 2', description: null, roleCode: 'ELEVE', memberCount: 2 },
    ]);
  });
});

describe('POST /api/directory/resolve', () => {
  it('renvoie l\'aperçu des destinataires sans rien envoyer', async () => {
    const { app, tag, teacher } = await setup();
    const res = await request(app)
      .post('/api/directory/resolve')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .send({ to: [{ tagId: tag }], cc: [{ userId: teacher.id }] });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.groups).toEqual([{ tagId: tag, name: 'Groupe 2', count: 2 }]);
    expect(JSON.stringify(res.body)).not.toContain('@test.local');
  });

  it('422 avec le code métier quand la règle est violée', async () => {
    const { app, admin, tag } = await setup();
    const student = await bearer(app, 'awa@test.local');
    const forbidden = await request(app).post('/api/directory/resolve').set('Authorization', student).send({ to: [{ userId: admin.id }] });
    expect(forbidden.status).toBe(422);
    expect(forbidden.body.code).toBe('RECIPIENT_FORBIDDEN');
    const group = await request(app).post('/api/directory/resolve').set('Authorization', student).send({ to: [{ tagId: tag }] });
    expect(group.status).toBe(422);
    expect(group.body.code).toBe('GROUP_FORBIDDEN');
    const none = await request(app).post('/api/directory/resolve').set('Authorization', student).send({});
    expect(none.status).toBe(422);
    expect(none.body.code).toBe('NO_RECIPIENT');
  });

  it('400 si une cible est mal formée', async () => {
    const { app, teacher } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    for (const body of [
      { to: [{ userId: 'pas-un-uuid' }] },
      { to: [{ userId: teacher.id, tagId: teacher.id }] },
      { to: [{}] },
      { to: 'x' },
    ]) {
      expect((await request(app).post('/api/directory/resolve').set('Authorization', auth).send(body)).status).toBe(400);
    }
  });
});
