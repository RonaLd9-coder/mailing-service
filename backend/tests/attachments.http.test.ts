import type { Express } from 'express';
import request from 'supertest';
import { buildTestApp } from './helpers/testApp';

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 'x')]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);

async function setup(options: Parameters<typeof buildTestApp>[0] = {}) {
  const ctx = buildTestApp(options);
  const teacher = await ctx.addUser({ email: 'prof@test.local', firstName: 'Moussa', lastName: 'Ba', roles: ['PROFESSEUR'] });
  const student = await ctx.addUser({ email: 'awa@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE'] });
  await ctx.addUser({ email: 'eve@test.local', firstName: 'Eve', lastName: 'Etrangère', roles: ['ELEVE'] });
  return { ...ctx, teacher, student };
}

async function bearer(app: Express, email: string): Promise<string> {
  const login = await request(app).post('/api/auth/login').send({ email, password: 'Secret123!' });
  return `Bearer ${login.body.accessToken as string}`;
}

async function newDraft(app: Express, auth: string): Promise<string> {
  const res = await request(app).post('/api/messages/drafts').set('Authorization', auth).send({ subject: 'Cours' });
  return res.body.draft.id as string;
}

describe('POST /api/messages/:id/attachments', () => {
  it('401 sans jeton', async () => {
    const { app } = await setup();
    const id = '11111111-1111-4111-8111-111111111111';
    expect((await request(app).post(`/api/messages/${id}/attachments`)).status).toBe(401);
    expect((await request(app).get(`/api/messages/${id}/attachments/${id}`)).status).toBe(401);
    expect((await request(app).delete(`/api/messages/${id}/attachments/${id}`)).status).toBe(401);
  });

  it('téléverse plusieurs fichiers (201) et ne renvoie jamais le chemin de stockage', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    const id = await newDraft(app, auth);
    const res = await request(app)
      .post(`/api/messages/${id}/attachments`)
      .set('Authorization', auth)
      .attach('files', PDF, { filename: 'cours.pdf', contentType: 'application/pdf' })
      .attach('files', PNG, { filename: 'schéma.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.attachments).toEqual([
      { id: expect.any(String), fileName: 'cours.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length },
      { id: expect.any(String), fileName: 'schéma.png', mimeType: 'image/png', sizeBytes: PNG.length },
    ]);
    expect(JSON.stringify(res.body)).not.toContain(id);
  });

  it('413 pour un fichier de plus de 10 Mo', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    const id = await newDraft(app, auth);
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024, 'a')]);
    const res = await request(app).post(`/api/messages/${id}/attachments`).set('Authorization', auth).attach('files', big, 'gros.pdf');
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('ATTACHMENT_TOO_LARGE');
  });

  it('422 pour un format interdit ou un contenu qui ne correspond pas', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    const id = await newDraft(app, auth);
    const exe = await request(app).post(`/api/messages/${id}/attachments`).set('Authorization', auth).attach('files', Buffer.from('MZ....'), 'virus.exe');
    expect(exe.status).toBe(422);
    expect(exe.body.code).toBe('ATTACHMENT_TYPE_NOT_ALLOWED');
    const fake = await request(app).post(`/api/messages/${id}/attachments`).set('Authorization', auth).attach('files', Buffer.from('MZ....'), 'faux.pdf');
    expect(fake.status).toBe(422);
    expect(fake.body.code).toBe('ATTACHMENT_CONTENT_MISMATCH');
  });

  it('400 sans fichier, avec un mauvais champ ou avec trop de fichiers', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    const id = await newDraft(app, auth);
    expect((await request(app).post(`/api/messages/${id}/attachments`).set('Authorization', auth)).status).toBe(400);
    expect((await request(app).post(`/api/messages/${id}/attachments`).set('Authorization', auth).attach('fichier', PDF, 'a.pdf')).status).toBe(400);
    let many = request(app).post(`/api/messages/${id}/attachments`).set('Authorization', auth);
    for (let i = 0; i < 11; i += 1) many = many.attach('files', PDF, `f${i}.pdf`);
    expect((await many).status).toBe(400);
    expect((await request(app).post('/api/messages/pas-un-uuid/attachments').set('Authorization', auth).attach('files', PDF, 'a.pdf')).status).toBe(400);
  });

  it('404 sur le brouillon d\'un autre, 409 sur un message envoyé', async () => {
    const { app, student } = await setup();
    const teacherAuth = await bearer(app, 'prof@test.local');
    const id = await newDraft(app, teacherAuth);
    const other = await bearer(app, 'awa@test.local');
    expect((await request(app).post(`/api/messages/${id}/attachments`).set('Authorization', other).attach('files', PDF, 'a.pdf')).status).toBe(404);

    await request(app).post('/api/messages').set('Authorization', teacherAuth).send({ subject: 'Cours', bodyHtml: '<p>x</p>', to: [{ userId: student.id }], draftId: id });
    const late = await request(app).post(`/api/messages/${id}/attachments`).set('Authorization', teacherAuth).attach('files', PDF, 'a.pdf');
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('MESSAGE_NOT_EDITABLE');
  });

  it('429 au-delà de la limite de téléversements', async () => {
    const { app } = await setup({ attachmentLimit: 1 });
    const auth = await bearer(app, 'prof@test.local');
    const id = await newDraft(app, auth);
    const send = () => request(app).post(`/api/messages/${id}/attachments`).set('Authorization', auth).attach('files', PDF, 'a.pdf');
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(429);
  });
});

describe('téléchargement et suppression', () => {
  async function sent() {
    const ctx = await setup();
    const teacherAuth = await bearer(ctx.app, 'prof@test.local');
    const id = await newDraft(ctx.app, teacherAuth);
    const up = await request(ctx.app).post(`/api/messages/${id}/attachments`).set('Authorization', teacherAuth).attach('files', PDF, { filename: 'Cours été.pdf', contentType: 'application/pdf' });
    const attachmentId = up.body.attachments[0].id as string;
    await request(ctx.app).post('/api/messages').set('Authorization', teacherAuth).send({ subject: 'Cours', bodyHtml: '<p>x</p>', to: [{ userId: ctx.student.id }], draftId: id });
    return { ...ctx, id, attachmentId, teacherAuth };
  }

  it('renvoie le fichier en pièce à télécharger, avec des en-têtes sûrs et le nom accentué', async () => {
    const { app, id, attachmentId } = await sent();
    const res = await request(app).get(`/api/messages/${id}/attachments/${attachmentId}`).set('Authorization', await bearer(app, 'awa@test.local')).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual(PDF);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-length']).toBe(String(PDF.length));
    expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    expect(decodeURIComponent(res.headers['content-disposition'] as string)).toContain('Cours été.pdf');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('404 pour quelqu\'un qui n\'a pas reçu le message', async () => {
    const { app, id, attachmentId } = await sent();
    expect((await request(app).get(`/api/messages/${id}/attachments/${attachmentId}`).set('Authorization', await bearer(app, 'eve@test.local'))).status).toBe(404);
    expect((await request(app).get(`/api/messages/${id}/attachments/pas-un-uuid`).set('Authorization', await bearer(app, 'awa@test.local'))).status).toBe(400);
  });

  it('supprime la pièce jointe d\'un brouillon (204), puis 404', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    const id = await newDraft(app, auth);
    const up = await request(app).post(`/api/messages/${id}/attachments`).set('Authorization', auth).attach('files', PDF, 'a.pdf');
    const attachmentId = up.body.attachments[0].id as string;
    expect((await request(app).delete(`/api/messages/${id}/attachments/${attachmentId}`).set('Authorization', await bearer(app, 'awa@test.local'))).status).toBe(404);
    expect((await request(app).delete(`/api/messages/${id}/attachments/${attachmentId}`).set('Authorization', auth)).status).toBe(204);
    expect((await request(app).delete(`/api/messages/${id}/attachments/${attachmentId}`).set('Authorization', auth)).status).toBe(404);
  });

  it('le message envoyé liste ses pièces jointes dans la réponse', async () => {
    const { app } = await setup();
    const auth = await bearer(app, 'prof@test.local');
    const id = await newDraft(app, auth);
    await request(app).post(`/api/messages/${id}/attachments`).set('Authorization', auth).attach('files', PDF, 'a.pdf');
    const student = await request(app).get('/api/directory/users?q=awa').set('Authorization', auth);
    const res = await request(app).post('/api/messages').set('Authorization', auth).send({ subject: 'Cours', bodyHtml: '<p>x</p>', to: [{ userId: student.body.users[0].id }], draftId: id });
    expect(res.status).toBe(201);
    expect(res.body.message.attachments).toEqual([{ id: expect.any(String), fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length }]);
  });
});
