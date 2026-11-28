import type { PrismaClient } from '@prisma/client';
import { createTestPrisma, resetDatabase } from './helpers';

describe('schéma et contraintes SQL manuelles', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  it('refuse deux comptes avec la même adresse e-mail (RG01)', async () => {
    await prisma.user.create({ data: { email: 'a@test.local', firstName: 'A', lastName: 'A' } });
    await expect(
      prisma.user.create({ data: { email: 'a@test.local', firstName: 'B', lastName: 'B' } }),
    ).rejects.toThrow();
  });

  it('refuse deux étiquettes de même nom pour un même rôle', async () => {
    const role = await prisma.role.create({ data: { code: 'ELEVE', label: 'Élève' } });
    await prisma.tag.create({ data: { name: 'Groupe 2', roleId: role.id } });
    await expect(prisma.tag.create({ data: { name: 'Groupe 2', roleId: role.id } })).rejects.toThrow();
  });

  it('QuotaPolicy refuse une ligne sans rôle ni utilisateur', async () => {
    await expect(
      prisma.quotaPolicy.create({ data: { maxMessagesPerDay: 1, maxRecipientsPerDay: 1 } }),
    ).rejects.toThrow();
  });

  it('QuotaPolicy refuse une ligne avec un rôle ET un utilisateur', async () => {
    const role = await prisma.role.create({ data: { code: 'ELEVE', label: 'Élève' } });
    const user = await prisma.user.create({ data: { email: 'a@test.local', firstName: 'A', lastName: 'A' } });
    await expect(
      prisma.quotaPolicy.create({
        data: { roleId: role.id, userId: user.id, maxMessagesPerDay: 1, maxRecipientsPerDay: 1 },
      }),
    ).rejects.toThrow();
  });

  it('QuotaPolicy accepte un rôle seul, puis un utilisateur seul', async () => {
    const role = await prisma.role.create({ data: { code: 'ELEVE', label: 'Élève' } });
    const user = await prisma.user.create({ data: { email: 'a@test.local', firstName: 'A', lastName: 'A' } });
    await prisma.quotaPolicy.create({ data: { roleId: role.id, maxMessagesPerDay: 10, maxRecipientsPerDay: 20 } });
    await prisma.quotaPolicy.create({ data: { userId: user.id, maxMessagesPerDay: 5, maxRecipientsPerDay: 5 } });
    expect(await prisma.quotaPolicy.count()).toBe(2);
  });

  it('la recherche plein texte trouve un message par son objet ou son corps (RG39)', async () => {
    const user = await prisma.user.create({ data: { email: 'a@test.local', firstName: 'A', lastName: 'A' } });
    const conversation = await prisma.conversation.create({ data: { subject: 'Réunion pédagogique' } });
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderId: user.id,
        subject: 'Réunion pédagogique',
        bodyHtml: '<p>Bonjour</p>',
        bodyText: 'Bonjour à tous, le planning des examens est publié.',
      },
    });

    const byBody = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Message" WHERE "searchVector" @@ plainto_tsquery('french', ${'examens'})`;
    const bySubject = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Message" WHERE "searchVector" @@ plainto_tsquery('french', ${'réunion'})`;
    const unrelated = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Message" WHERE "searchVector" @@ plainto_tsquery('french', ${'football'})`;

    expect(byBody).toHaveLength(1);
    expect(bySubject).toHaveLength(1);
    expect(unrelated).toHaveLength(0);
  });

  it('l\'index GIN de recherche existe', async () => {
    const rows = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE indexname = 'Message_searchVector_idx'`;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.indexdef.toLowerCase()).toContain('using gin');
  });
});