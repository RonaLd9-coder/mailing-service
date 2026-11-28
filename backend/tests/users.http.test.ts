import type { Express } from 'express';
import request from 'supertest';
import type { RoleCode } from '../src/domain/roles';
import { buildTestApp } from './helpers/testApp';

async function setup() {
  const ctx = buildTestApp();
  await ctx.addUser({ email: 'admin@test.local', roles: ['ADMIN'] });
  await ctx.addUser({ email: 'adm@test.local', roles: ['ADMINISTRATION'] });
  await ctx.addUser({ email: 'prof@test.local', roles: ['PROFESSEUR'] });
  return ctx;
}

async function bearer(app: Express, email: string): Promise<string> {
  const login = await request(app).post('/api/auth/login').send({ email, password: 'Secret123!' });
  return `Bearer ${login.body.accessToken as string}`;
}

const CSV = 'email,prenom,nom,roles\nana@test.local,Ana,Aba,ELEVE\nbob@test.local,Bob,Bea,PROFESSEUR\n';

describe('POST /api/users', () => {
  it('201 : crée le compte, renvoie le profil sans données sensibles et met l\'invitation en file', async () => {
    const { app, publisher } = await setup();
    const response = await request(app)
      .post('/api/users')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .send({ email: ' Nouveau@Test.local ', firstName: ' Awa ', lastName: 'Diallo', roles: ['ELEVE'] });

    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({
      email: 'nouveau@test.local',
      firstName: 'Awa',
      status: 'INVITED',
      roles: ['ELEVE'],
    });
    expect(response.body.invitationQueued).toBe(true);
    expect(JSON.stringify(response.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    expect(publisher.jobs).toHaveLength(1);
  });

  it('400 : corps invalide, avec un message par champ', async () => {
    const { app } = await setup();
    const response = await request(app)
      .post('/api/users')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .send({ email: 'pas-un-email', firstName: '', roles: [] });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    const paths = (response.body.details as { path: string }[]).map((detail) => detail.path);
    expect(paths).toEqual(expect.arrayContaining(['email', 'firstName', 'lastName', 'roles']));
  });

  it('403 : l\'administration ne crée pas d\'ADMIN ; 403 pour un professeur ; 401 sans jeton', async () => {
    const { app } = await setup();
    const body = { email: 'x@test.local', firstName: 'X', lastName: 'Y', roles: ['ADMIN'] };
    expect(
      (await request(app).post('/api/users').set('Authorization', await bearer(app, 'adm@test.local')).send(body)).status,
    ).toBe(403);
    expect(
      (await request(app).post('/api/users').set('Authorization', await bearer(app, 'prof@test.local')).send(body)).status,
    ).toBe(403);
    expect((await request(app).post('/api/users').send(body)).status).toBe(401);
  });

  it('409 EMAIL_TAKEN : adresse déjà utilisée', async () => {
    const { app } = await setup();
    const response = await request(app)
      .post('/api/users')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .send({ email: 'prof@test.local', firstName: 'X', lastName: 'Y', roles: ['ELEVE'] });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('EMAIL_TAKEN');
  });
});

describe('GET /api/users', () => {
  it('liste paginée, filtrée par la portée de l\'acteur', async () => {
    const { app } = await setup();
    const admin = await request(app).get('/api/users?pageSize=2').set('Authorization', await bearer(app, 'admin@test.local'));
    expect(admin.status).toBe(200);
    expect(admin.body).toMatchObject({ page: 1, pageSize: 2, total: 3 });
    expect(admin.body.items).toHaveLength(2);

    const administration = await request(app).get('/api/users').set('Authorization', await bearer(app, 'adm@test.local'));
    expect(administration.body.items.map((u: { email: string }) => u.email)).toEqual(['prof@test.local']);
  });

  it('400 pour une page ou un statut invalide ; 403 pour un professeur', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'admin@test.local');
    expect((await request(app).get('/api/users?page=0').set('Authorization', auth)).status).toBe(400);
    expect((await request(app).get('/api/users?status=FOO').set('Authorization', auth)).status).toBe(400);
    expect((await request(app).get('/api/users').set('Authorization', await bearer(app, 'prof@test.local'))).status).toBe(403);
  });
});

describe('POST /api/users/import', () => {
  it('200 : importe un fichier CSV envoyé en multipart', async () => {
    const { app, publisher } = await setup();
    const response = await request(app)
      .post('/api/users/import')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .attach('file', Buffer.from(CSV), 'comptes.csv');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ createdCount: 2, invitationsQueued: 2, errors: [] });
    expect(publisher.jobs).toHaveLength(2);
  });

  it('dryRun et rôle par défaut passent en paramètres de requête', async () => {
    const { app, publisher } = await setup();
    const response = await request(app)
      .post('/api/users/import?dryRun=true&defaultRole=ELEVE')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .attach('file', Buffer.from('email,prenom,nom\nana@test.local,Ana,Aba\n'), 'comptes.csv');
    expect(response.body).toMatchObject({ dryRun: true, validRows: 1, createdCount: 0 });
    expect(publisher.jobs).toHaveLength(0);
  });

  it('400 sans fichier, 400 pour un fichier non .csv, 400 pour un paramètre invalide', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'admin@test.local');
    const none = await request(app).post('/api/users/import').set('Authorization', auth);
    expect(none.status).toBe(400);
    const wrongExt = await request(app)
      .post('/api/users/import')
      .set('Authorization', auth)
      .attach('file', Buffer.from(CSV), 'comptes.exe');
    expect(wrongExt.status).toBe(400);
    const badQuery = await request(app)
      .post('/api/users/import?dryRun=peut-etre')
      .set('Authorization', auth)
      .attach('file', Buffer.from(CSV), 'comptes.csv');
    expect(badQuery.status).toBe(400);
  });

  it('413 pour un fichier de plus de 1 Mo', async () => {
    const { app } = await setup();
    const response = await request(app)
      .post('/api/users/import')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .attach('file', Buffer.alloc(1024 * 1024 + 10, 'a'), 'gros.csv');
    expect(response.status).toBe(413);
    expect(response.body.code).toBe('FILE_TOO_LARGE');
  });

  it('422 pour un fichier inexploitable (colonnes manquantes)', async () => {
    const { app } = await setup();
    const response = await request(app)
      .post('/api/users/import')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .attach('file', Buffer.from('foo,bar\n1,2\n'), 'comptes.csv');
    expect(response.status).toBe(422);
    expect(response.body.code).toBe('CSV_MISSING_COLUMNS');
  });

  it('401 sans jeton (avant tout traitement du fichier), 403 pour un professeur', async () => {
    const { app } = await setup();
    expect((await request(app).post('/api/users/import').attach('file', Buffer.from(CSV), 'c.csv')).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/users/import')
          .set('Authorization', await bearer(app, 'prof@test.local'))
          .attach('file', Buffer.from(CSV), 'c.csv')
      ).status,
    ).toBe(403);
  });

  it('l\'administration : les lignes ADMIN sont refusées, les autres importées', async () => {
    const { app } = await setup();
    const response = await request(app)
      .post('/api/users/import')
      .set('Authorization', await bearer(app, 'adm@test.local'))
      .attach('file', Buffer.from('email,prenom,nom,roles\nana@test.local,Ana,Aba,ELEVE\nroot@test.local,R,T,ADMIN\n'), 'c.csv');
    expect(response.body.createdCount).toBe(1);
    expect(response.body.errors).toHaveLength(1);
  });
});

describe('GET / PATCH /api/users/:id', () => {
  async function createStudent(app: Express) {
    const response = await request(app)
      .post('/api/users')
      .set('Authorization', await bearer(app, 'admin@test.local'))
      .send({ email: 'eleve@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE' as RoleCode] });
    return response.body.user.id as string;
  }

  it('GET renvoie le compte ; 400 pour un identifiant invalide ; 404 pour un inconnu', async () => {
    const { app } = await setup();
    const id = await createStudent(app);
    const auth = await bearer(app, 'admin@test.local');
    const ok = await request(app).get(`/api/users/${id}`).set('Authorization', auth);
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe('eleve@test.local');
    expect((await request(app).get('/api/users/abc').set('Authorization', auth)).status).toBe(400);
    expect(
      (await request(app).get('/api/users/99999999-9999-4999-8999-999999999999').set('Authorization', auth)).status,
    ).toBe(404);
  });

  it('PATCH modifie le nom ; 400 pour un champ non modifiable ou un corps vide', async () => {
    const { app } = await setup();
    const id = await createStudent(app);
    const auth = await bearer(app, 'admin@test.local');
    const ok = await request(app).patch(`/api/users/${id}`).set('Authorization', auth).send({ lastName: 'Sow' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.lastName).toBe('Sow');
    expect((await request(app).patch(`/api/users/${id}`).set('Authorization', auth).send({ roles: ['ADMIN'] })).status).toBe(400);
    expect((await request(app).patch(`/api/users/${id}`).set('Authorization', auth).send({ status: 'ACTIVE' })).status).toBe(400);
    expect((await request(app).patch(`/api/users/${id}`).set('Authorization', auth).send({})).status).toBe(400);
  });
});

describe('POST /api/users/:id/disable et /enable', () => {
  it('désactive (connexion refusée) puis réactive', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'admin@test.local');
    const list = await request(app).get('/api/users?q=prof').set('Authorization', auth);
    const id = list.body.items[0].id as string;

    const disabled = await request(app).post(`/api/users/${id}/disable`).set('Authorization', auth);
    expect(disabled.status).toBe(200);
    expect(disabled.body.user.status).toBe('DISABLED');
    const denied = await request(app).post('/api/auth/login').send({ email: 'prof@test.local', password: 'Secret123!' });
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('ACCOUNT_DISABLED');

    const enabled = await request(app).post(`/api/users/${id}/enable`).set('Authorization', auth);
    expect(enabled.body.user.status).toBe('ACTIVE');
    expect((await request(app).post('/api/auth/login').send({ email: 'prof@test.local', password: 'Secret123!' })).status).toBe(200);
  });

  it('409 CANNOT_DISABLE_SELF', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'admin@test.local');
    const me = await request(app).get('/api/me').set('Authorization', auth);
    const response = await request(app).post(`/api/users/${me.body.user.id as string}/disable`).set('Authorization', auth);
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('CANNOT_DISABLE_SELF');
  });
});
