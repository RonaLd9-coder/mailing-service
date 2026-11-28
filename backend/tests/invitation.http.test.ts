import request from 'supertest';
import { buildTestApp } from './helpers/testApp';

async function setup(options: Parameters<typeof buildTestApp>[0] = {}) {
  const ctx = buildTestApp(options);
  const admin = await ctx.addUser({ email: 'admin@test.local', roles: ['ADMIN'] });
  const student = await ctx.addUser({
    email: 'eleve@test.local',
    roles: ['ELEVE'],
    status: 'INVITED',
    password: null,
  });
  const login = await request(ctx.app)
    .post('/api/auth/login')
    .send({ email: 'admin@test.local', password: 'Secret123!' });
  const bearer = `Bearer ${login.body.accessToken as string}`;
  return { ...ctx, admin, student, bearer };
}

function lastToken(jobs: { token: string }[]): string {
  const job = jobs[jobs.length - 1];
  if (!job) throw new Error('aucun job');
  return job.token;
}

describe('POST /api/users/:id/invitation', () => {
  it('202 : met un e-mail en file et ne renvoie ni jeton ni hash', async () => {
    const { app, student, bearer, publisher } = await setup();

    const response = await request(app).post(`/api/users/${student.id}/invitation`).set('Authorization', bearer);

    expect(response.status).toBe(202);
    expect(Object.keys(response.body)).toEqual(['invitationExpiresAt']);
    expect(publisher.jobs).toHaveLength(1);
    expect(JSON.stringify(response.body)).not.toContain(lastToken(publisher.jobs));
  });

  it('401 sans jeton', async () => {
    const { app, student } = await setup();
    const response = await request(app).post(`/api/users/${student.id}/invitation`);
    expect(response.status).toBe(401);
  });

  it('403 pour un élève', async () => {
    const { app, student, addUser } = await setup();
    await addUser({ email: 'autre@test.local', roles: ['ELEVE'] });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'autre@test.local', password: 'Secret123!' });
    const response = await request(app)
      .post(`/api/users/${student.id}/invitation`)
      .set('Authorization', `Bearer ${login.body.accessToken as string}`);
    expect(response.status).toBe(403);
  });

  it('400 si l\'identifiant n\'est pas un UUID, 404 si le compte n\'existe pas', async () => {
    const { app, bearer } = await setup();
    const bad = await request(app).post('/api/users/abc/invitation').set('Authorization', bearer);
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('VALIDATION_ERROR');
    const missing = await request(app)
      .post('/api/users/99999999-9999-4999-8999-999999999999/invitation')
      .set('Authorization', bearer);
    expect(missing.status).toBe(404);
  });
});

describe('GET /api/auth/invitations/:token', () => {
  it("renvoie l'identité à préremplir", async () => {
    const { app, student, bearer, publisher } = await setup();
    await request(app).post(`/api/users/${student.id}/invitation`).set('Authorization', bearer);

    const response = await request(app).get(`/api/auth/invitations/${lastToken(publisher.jobs)}`);

    expect(response.status).toBe(200);
    expect(response.body.invitation).toEqual({ email: 'eleve@test.local', firstName: 'Awa', lastName: 'Diallo' });
  });

  it('410 INVITATION_INVALID pour un jeton inconnu', async () => {
    const { app } = await setup();
    const response = await request(app).get('/api/auth/invitations/inconnu');
    expect(response.status).toBe(410);
    expect(response.body.code).toBe('INVITATION_INVALID');
  });
});

describe('POST /api/auth/activate', () => {
  it('active le compte, ouvre une session (cookie + jeton) et le lien ne sert qu’une fois', async () => {
    const { app, student, bearer, publisher } = await setup();
    await request(app).post(`/api/users/${student.id}/invitation`).set('Authorization', bearer);
    const token = lastToken(publisher.jobs);

    const response = await request(app).post('/api/auth/activate').send({ token, password: 'MonMotDePasse2026' });

    expect(response.status).toBe(200);
    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(response.body.user).toMatchObject({ email: 'eleve@test.local', roles: ['ELEVE'] });
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');
    const cookies = response.headers['set-cookie'] as unknown as string[];
    expect(cookies.some((c) => /^refresh_token=.*HttpOnly.*SameSite=Strict/i.test(c))).toBe(true);

    const again = await request(app).post('/api/auth/activate').send({ token, password: 'MonMotDePasse2026' });
    expect(again.status).toBe(410);

    const me = await request(app)
      .get('/api/me')
      .set('Authorization', `Bearer ${response.body.accessToken as string}`);
    expect(me.status).toBe(200);
  });

  it('400 pour un mot de passe trop court ou trop long, avec message par champ', async () => {
    const { app, student, bearer, publisher } = await setup();
    await request(app).post(`/api/users/${student.id}/invitation`).set('Authorization', bearer);
    const token = lastToken(publisher.jobs);

    const short = await request(app).post('/api/auth/activate').send({ token, password: 'court' });
    expect(short.status).toBe(400);
    expect(short.body.details[0].path).toBe('password');

    const long = await request(app).post('/api/auth/activate').send({ token, password: 'a'.repeat(73) });
    expect(long.status).toBe(400);

    // Le lien n'a pas été consommé par ces tentatives.
    const ok = await request(app).post('/api/auth/activate').send({ token, password: 'MonMotDePasse2026' });
    expect(ok.status).toBe(200);
  });

  it('400 sans jeton', async () => {
    const { app } = await setup();
    const response = await request(app).post('/api/auth/activate').send({ password: 'MonMotDePasse2026' });
    expect(response.status).toBe(400);
  });

  it('429 au-delà de la limite de tentatives', async () => {
    const { app } = await setup({ activationLimit: 2 });
    await request(app).get('/api/auth/invitations/a');
    await request(app).get('/api/auth/invitations/b');
    const response = await request(app).get('/api/auth/invitations/c');
    expect(response.status).toBe(429);
  });
});
