import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { ROLE_CODES } from '../../src/domain/roles';
import { AttachmentRepository } from '../../src/repositories/AttachmentRepository';
import { MessageRepository } from '../../src/repositories/MessageRepository';
import { disconnectPrisma } from '../../src/repositories/prismaClient';
import { UserRepository } from '../../src/repositories/UserRepository';
import { createTestPrisma, resetDatabase } from './helpers';

const MB = 1024 * 1024;
const MAX = 20 * MB;

describe('pièces jointes avec la vraie base PostgreSQL', () => {
  let prisma: PrismaClient;
  const users = new UserRepository();
  const messages = new MessageRepository();
  const attachments = new AttachmentRepository();
  let author: string;
  let other: string;
  let draftId: string;

  const file = (name: string, sizeBytes: number) => {
    const id = randomUUID();
    return { id, fileName: name, mimeType: 'application/pdf', sizeBytes, storagePath: `${draftId}/${id}` };
  };

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await disconnectPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await prisma.role.createMany({ data: ROLE_CODES.map((code) => ({ code, label: code })) });
    author = (await users.create({ email: 'a@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['PROFESSEUR'] })).id;
    other = (await users.create({ email: 'b@test.local', firstName: 'Bob', lastName: 'Ba', roles: ['ELEVE'] })).id;
    draftId = (
      await messages.createDraft({
        senderId: author,
        parentMessageId: null,
        content: { subject: 'Cours', bodyHtml: '', bodyText: '', targets: { to: [], cc: [], bcc: [] } },
      })
    ).id;
  });

  it('addToDraft : enregistre les fichiers et les renvoie ; list et getById les retrouvent', async () => {
    const a = file('a.pdf', 100);
    const b = file('b.pdf', 200);
    const created = await attachments.addToDraft({ messageId: draftId, senderId: author, files: [a, b], maxTotalBytes: MAX });
    expect(created?.map((r) => [r.id, r.fileName, r.sizeBytes, r.messageId])).toEqual(
      expect.arrayContaining([[a.id, 'a.pdf', 100, draftId], [b.id, 'b.pdf', 200, draftId]]),
    );
    expect(created).toHaveLength(2);
    expect(await attachments.list(draftId)).toHaveLength(2);
    expect((await attachments.getById(draftId, a.id))?.storagePath).toBe(a.storagePath);
    expect(await attachments.getById(draftId, randomUUID())).toBeNull();
    expect(await attachments.list(randomUUID())).toEqual([]);
  });

  it('addToDraft : null pour un autre auteur, un message inconnu ou un message déjà envoyé', async () => {
    expect(await attachments.addToDraft({ messageId: draftId, senderId: other, files: [file('a.pdf', 1)], maxTotalBytes: MAX })).toBeNull();
    expect(await attachments.addToDraft({ messageId: randomUUID(), senderId: author, files: [file('a.pdf', 1)], maxTotalBytes: MAX })).toBeNull();
    await messages.send({
      draftId,
      senderId: author,
      parentMessageId: null,
      content: { subject: 'Cours', bodyHtml: '<p>x</p>', bodyText: 'x', contentHash: 'a'.repeat(64), recipients: [{ userId: other, type: 'TO', viaTagId: null }] },
      now: new Date(),
    });
    expect(await attachments.addToDraft({ messageId: draftId, senderId: author, files: [file('a.pdf', 1)], maxTotalBytes: MAX })).toBeNull();
    expect(await prisma.attachment.count()).toBe(0);
  });

  it('addToDraft : 413 si le total dépasse 20 Mo, rien n\'est enregistré', async () => {
    await attachments.addToDraft({ messageId: draftId, senderId: author, files: [file('a.pdf', 15 * MB)], maxTotalBytes: MAX });
    await expect(
      attachments.addToDraft({ messageId: draftId, senderId: author, files: [file('b.pdf', 6 * MB)], maxTotalBytes: MAX }),
    ).rejects.toMatchObject({ statusCode: 413, code: 'ATTACHMENTS_TOTAL_TOO_LARGE' });
    expect(await prisma.attachment.count()).toBe(1);
    // Exactement 20 Mo au total reste accepté.
    await expect(attachments.addToDraft({ messageId: draftId, senderId: author, files: [file('c.pdf', 5 * MB)], maxTotalBytes: MAX })).resolves.toHaveLength(1);
  });

  it('addToDraft : deux envois simultanés ne peuvent pas dépasser ensemble la limite (verrou)', async () => {
    const attempt = () => attachments.addToDraft({ messageId: draftId, senderId: author, files: [file('x.pdf', 12 * MB)], maxTotalBytes: MAX });
    const results = await Promise.allSettled([attempt(), attempt(), attempt()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const failed of results.filter((r) => r.status === 'rejected')) {
      expect((failed as PromiseRejectedResult).reason).toMatchObject({ code: 'ATTACHMENTS_TOTAL_TOO_LARGE' });
    }
    expect(await prisma.attachment.count()).toBe(1);
  });

  it('removeFromDraft : retire la pièce jointe de son auteur ; null sinon', async () => {
    const a = file('a.pdf', 10);
    await attachments.addToDraft({ messageId: draftId, senderId: author, files: [a], maxTotalBytes: MAX });
    expect(await attachments.removeFromDraft({ messageId: draftId, attachmentId: a.id, senderId: other })).toBeNull();
    expect(await attachments.removeFromDraft({ messageId: draftId, attachmentId: randomUUID(), senderId: author })).toBeNull();
    expect((await attachments.removeFromDraft({ messageId: draftId, attachmentId: a.id, senderId: author }))?.storagePath).toBe(a.storagePath);
    expect(await prisma.attachment.count()).toBe(0);
    expect(await attachments.removeFromDraft({ messageId: draftId, attachmentId: a.id, senderId: author })).toBeNull();
  });

  it('la suppression du brouillon supprime ses pièces jointes en base (cascade)', async () => {
    await attachments.addToDraft({ messageId: draftId, senderId: author, files: [file('a.pdf', 10), file('b.pdf', 10)], maxTotalBytes: MAX });
    expect(await messages.deleteDraft(draftId, author)).toBe(true);
    expect(await prisma.attachment.count()).toBe(0);
  });

  it('l\'envoi du brouillon conserve les pièces jointes', async () => {
    await attachments.addToDraft({ messageId: draftId, senderId: author, files: [file('a.pdf', 10)], maxTotalBytes: MAX });
    await messages.send({
      draftId,
      senderId: author,
      parentMessageId: null,
      content: { subject: 'Cours', bodyHtml: '<p>x</p>', bodyText: 'x', contentHash: 'a'.repeat(64), recipients: [{ userId: other, type: 'TO', viaTagId: null }] },
      now: new Date(),
    });
    expect(await attachments.list(draftId)).toHaveLength(1);
  });
});
