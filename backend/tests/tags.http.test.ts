import type { Express } from 'express';
import request from 'supertest';
import { buildTestApp } from './helpers/testApp';

async function setup() {
  const ctx = buildTestApp();
  await ctx.addUser({ email: 'admin@test.local', roles: ['ADMIN'] });
  await ctx.addUser({ email: 'adm@test.local', roles: ['ADMINISTRATION'] });
  const student = await ctx.addUser({ email: 'eleve@test.local', roles: ['ELEVE'] });
  return { ...ctx, student };
}

async function bearer(app: Express, email: string): Promise<string> {
  const login = await request(app).post('/api/auth/login').send({ email, password: 'Secret123!' });
  return `Bearer ${login.body.accessToken as string}`;
}

describe('/api/tags', () => {
  it('POST 201 puis GET (tout utilisateur connecté) avec filtre par rôle', async () => {
    const { app } = await setup();
    const admin = await bearer(app, 'admin@test.local');
    const created = await request(app)
      .post('/api/tags')
      .set('Authorization', admin)
      .send({ name: 'Filière ASR', description: '  ', roleCode: 'ELEVE' });
    expect(created.status).toBe(201);
    expect(created.body.tag).toMatchObject({ name: 'Filière ASR', description: null, roleCode: 'ELEVE', memberCount: 0 });
    await request(app).post('/api/tags').set('Authorization', admin).send({ name: 'Titulaire', roleCode: 'PROFESSEUR' });

    const asStudent = await bearer(app, 'eleve@test.local');
    const all = await request(app).get('/api/tags').set('Authorization', asStudent);
    expect(all.status).toBe(200);
    expect(all.body.tags).toHaveLength(2);
    const filtered = await request(app).get('/api/tags?role=PROFESSEUR').set('Authorization', asStudent);
    expect(filtered.body.tags.map((t: { name: string }) => t.name)).toEqual(['Titulaire']);
    expect((await request(app).get('/api/tags?role=FOO').set('Authorization', asStudent)).status).toBe(400);
    expect((await request(app).get('/api/tags')).status).toBe(401);
  });

  it('POST : 400 (corps invalide), 403 (non ADMIN), 409 (doublon)', async () => {
    const { app } = await setup();
    const admin = await bearer(app, 'admin@test.local');
    const bad = await request(app).post('/api/tags').set('Authorization', admin).send({ name: '', roleCode: 'NOPE' });
    expect(bad.status).toBe(400);
    expect((bad.body.details as { path: string }[]).map((d) => d.path)).toEqual(expect.arrayContaining(['name', 'roleCode']));
    expect(
      (await request(app).post('/api/tags').set('Authorization', await bearer(app, 'adm@test.local')).send({ name: 'X', roleCode: 'ELEVE' })).status,
    ).toBe(403);
    await request(app).post('/api/tags').set('Authorization', admin).send({ name: 'ASR', roleCode: 'ELEVE' });
    const dup = await request(app).post('/api/tags').set('Authorization', admin).send({ name: 'asr', roleCode: 'ELEVE' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('TAG_EXISTS');
  });

  it('PATCH modifie nom et description (null efface) ; le rôle n\'est pas modifiable', async () => {
    const { app } = await setup();
    const admin = await bearer(app, 'admin@test.local');
    const id = (await request(app).post('/api/tags').set('Authorization', admin).send({ name: 'ASR', description: 'x', roleCode: 'ELEVE' })).body.tag.id as string;
    const ok = await request(app).patch(`/api/tags/${id}`).set('Authorization', admin).send({ name: 'ASR 2', description: null });
    expect(ok.body.tag).toMatchObject({ name: 'ASR 2', description: null });
    expect((await request(app).patch(`/api/tags/${id}`).set('Authorization', admin).send({ roleCode: 'PROFESSEUR' })).status).toBe(400);
    expect((await request(app).patch(`/api/tags/${id}`).set('Authorization', admin).send({})).status).toBe(400);
    expect((await request(app).patch('/api/tags/abc').set('Authorization', admin).send({ name: 'Z' })).status).toBe(400);
  });

  it('DELETE renvoie le nombre de comptes détachés ; 404 ensuite', async () => {
    const { app, student } = await setup();
    const admin = await bearer(app, 'admin@test.local');
    const id = (await request(app).post('/api/tags').set('Authorization', admin).send({ name: 'ASR', roleCode: 'ELEVE' })).body.tag.id as string;
    await request(app).post(`/api/users/${student.id}/tags`).set('Authorization', admin).send({ tagId: id });
    const deleted = await request(app).delete(`/api/tags/${id}`).set('Authorization', admin);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ removedMemberships: 1 });
    expect((await request(app).delete(`/api/tags/${id}`).set('Authorization', admin)).status).toBe(404);
  });
});

describe('/api/users/:id/roles et /tags', () => {
  it('ajoute puis retire un rôle ; la réponse contient le compte à jour', async () => {
    const { app, student } = await setup();
    const admin = await bearer(app, 'admin@test.local');
    const added = await request(app).post(`/api/users/${student.id}/roles`).set('Authorization', admin).send({ role: 'PROFESSEUR' });
    expect(added.status).toBe(200);
    expect(added.body.user.roles).toEqual(['ELEVE', 'PROFESSEUR']);
    expect(JSON.stringify(added.body)).not.toMatch(/passwordHash/);
    const removed = await request(app).delete(`/api/users/${student.id}/roles/ELEVE`).set('Authorization', admin);
    expect(removed.body.user.roles).toEqual(['PROFESSEUR']);
    const last = await request(app).delete(`/api/users/${student.id}/roles/PROFESSEUR`).set('Authorization', admin);
    expect(last.status).toBe(409);
    expect(last.body.code).toBe('LAST_ROLE');
  });

  it('validation : 400 pour un rôle inconnu ou un identifiant invalide', async () => {
    const { app, student } = await setup();
    const admin = await bearer(app, 'admin@test.local');
    expect((await request(app).post(`/api/users/${student.id}/roles`).set('Authorization', admin).send({ role: 'DIRECTEUR' })).status).toBe(400);
    expect((await request(app).delete(`/api/users/${student.id}/roles/DIRECTEUR`).set('Authorization', admin)).status).toBe(400);
    expect((await request(app).post('/api/users/abc/roles').set('Authorization', admin).send({ role: 'ELEVE' })).status).toBe(400);
    expect((await request(app).post(`/api/users/${student.id}/tags`).set('Authorization', admin).send({ tagId: 'x' })).status).toBe(400);
  });

  it("403 pour l'administration et pour un élève ; 401 sans jeton", async () => {
    const { app, student } = await setup();
    const body = { role: 'PROFESSEUR' };
    expect((await request(app).post(`/api/users/${student.id}/roles`).set('Authorization', await bearer(app, 'adm@test.local')).send(body)).status).toBe(403);
    expect((await request(app).post(`/api/users/${student.id}/roles`).set('Authorization', await bearer(app, 'eleve@test.local')).send(body)).status).toBe(403);
    expect((await request(app).post(`/api/users/${student.id}/roles`).send(body)).status).toBe(401);
  });

  it('409 CANNOT_CHANGE_OWN_ROLES', async () => {
    const { app } = await setup();
    const admin = await bearer(app, 'admin@test.local');
    const me = await request(app).get('/api/me').set('Authorization', admin);
    const response = await request(app).delete(`/api/users/${me.body.user.id as string}/roles/ADMIN`).set('Authorization', admin);
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('CANNOT_CHANGE_OWN_ROLES');
  });

  it('étiquettes : attribution, 422 si le rôle manque, retrait, et visibles dans GET /api/users/:id', async () => {
    const { app, student } = await setup();
    const admin = await bearer(app, 'admin@test.local');
    const asr = (await request(app).post('/api/tags').set('Authorization', admin).send({ name: 'ASR', roleCode: 'ELEVE' })).body.tag.id as string;
    const titulaire = (await request(app).post('/api/tags').set('Authorization', admin).send({ name: 'Titulaire', roleCode: 'PROFESSEUR' })).body.tag.id as string;

    const added = await request(app).post(`/api/users/${student.id}/tags`).set('Authorization', admin).send({ tagId: asr });
    expect(added.body.user.tags).toEqual([{ id: asr, name: 'ASR', roleCode: 'ELEVE' }]);
    const mismatch = await request(app).post(`/api/users/${student.id}/tags`).set('Authorization', admin).send({ tagId: titulaire });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.code).toBe('TAG_ROLE_MISMATCH');

    const read = await request(app).get(`/api/users/${student.id}`).set('Authorization', admin);
    expect(read.body.user.tags).toHaveLength(1);

    const removed = await request(app).delete(`/api/users/${student.id}/tags/${asr}`).set('Authorization', admin);
    expect(removed.body.user.tags).toEqual([]);
  });
});
