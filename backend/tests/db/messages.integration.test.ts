import type { PrismaClient } from '@prisma/client';
import { ROLE_CODES } from '../../src/domain/roles';
import { MessageRepository } from '../../src/repositories/MessageRepository';
import { disconnectPrisma } from '../../src/repositories/prismaClient';
import { UserRepository } from '../../src/repositories/UserRepository';
import { createTestPrisma, resetDatabase } from './helpers';

describe('messages avec la vraie base PostgreSQL', () => {
  let prisma: PrismaClient;
  const users = new UserRepository();
  const messages = new MessageRepository();
  let author: string;
  let bob: string;
  let carol: string;

  const draftContent = (subject = 'Sujet') => ({
    subject,
    bodyHtml: '<p>Corps</p>',
    bodyText: 'Corps',
    targets: { to: [{ userId: '11111111-1111-4111-8111-111111111111' }], cc: [], bcc: [] },
  });
  const sendContent = (recipients: Array<{ userId: string; type: 'TO' | 'CC' | 'BCC' }>, subject = 'Envoyé', bodyText = 'Corps') => ({
    subject,
    bodyHtml: `<p>${bodyText}</p>`,
    bodyText,
    contentHash: 'a'.repeat(64),
    recipients: recipients.map((r) => ({ ...r, viaTagId: null })),
  });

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
    bob = (await users.create({ email: 'b@test.local', firstName: 'Bob', lastName: 'Ba', roles: ['ELEVE'] })).id;
    carol = (await users.create({ email: 'c@test.local', firstName: 'Carol', lastName: 'Cissé', roles: ['ELEVE'] })).id;
  });


  it('countIdenticalSince : compte uniquement les messages du même expéditeur, empreinte et fenêtre (RG19)', async () => {
    const now = new Date('2026-11-24T12:00:00.000Z');
    const hash = 'b'.repeat(64);
    await messages.send({
      draftId: null, senderId: author, parentMessageId: null,
      content: { ...sendContent([{ userId: bob, type: 'TO' }]), contentHash: hash }, now,
    });
    await messages.send({
      draftId: null, senderId: author, parentMessageId: null,
      content: { ...sendContent([{ userId: carol, type: 'TO' }]), contentHash: hash }, now: new Date(now.getTime() - 30 * 60_000),
    });
    await messages.send({
      draftId: null, senderId: bob, parentMessageId: null,
      content: { ...sendContent([{ userId: carol, type: 'TO' }]), contentHash: hash }, now,
    });
    // `createdAt` vaut l'heure réelle d'insertion : on la cale sur la date d'envoi simulée pour tester la fenêtre.
    await prisma.$executeRawUnsafe('UPDATE "Message" SET "createdAt" = "sentAt" WHERE "sentAt" IS NOT NULL');
    expect(await messages.countIdenticalSince(author, hash, new Date(now.getTime() - 60 * 60_000))).toBe(2);
    expect(await messages.countIdenticalSince(author, hash, new Date(now.getTime() - 20 * 60_000))).toBe(1);
  });

  it('listMailbox : recherche plein texte française dans objet et corps, et respecte la copie personnelle', async () => {
    await messages.send({
      draftId: null,
      senderId: author,
      parentMessageId: null,
      content: sendContent([{ userId: bob, type: 'TO' }], 'Réunion pédagogique', 'Planning des mathématiques pour la rentrée'),
      now: new Date(),
    });

    const byBody = await messages.listMailbox({ userId: bob, box: 'INBOX', q: 'mathématiques', skip: 0, take: 20 });
    expect(byBody.total).toBe(1);
    expect(byBody.items[0]?.message.subject).toBe('Réunion pédagogique');

    const bySender = await messages.listMailbox({ userId: bob, box: 'INBOX', q: 'Awa Diallo', skip: 0, take: 20 });
    expect(bySender.total).toBe(1);

    const notOwned = await messages.listMailbox({ userId: carol, box: 'INBOX', q: 'mathématiques', skip: 0, take: 20 });
    expect(notOwned.total).toBe(0);
  });

  it('listMailbox STARRED : ne retourne que les favoris de la copie personnelle hors corbeille', async () => {
    const first = await messages.send({
      draftId: null, senderId: author, parentMessageId: null,
      content: sendContent([{ userId: bob, type: 'TO' }], 'Favori'), now: new Date(),
    });
    const second = await messages.send({
      draftId: null, senderId: author, parentMessageId: null,
      content: sendContent([{ userId: bob, type: 'TO' }], 'Non favori'), now: new Date(),
    });

    expect(await messages.setStarred(bob, first.id, true)).toBe(true);
    expect(await messages.setStarred(bob, second.id, true)).toBe(true);
    await messages.moveToTrash(bob, second.id, new Date());

    const favorites = await messages.listMailbox({ userId: bob, box: 'STARRED', skip: 0, take: 20 });
    expect(favorites.total).toBe(1);
    expect(favorites.items[0]?.message.id).toBe(first.id);
    expect(favorites.items[0]?.isStarred).toBe(true);

    const otherUserFavorites = await messages.listMailbox({ userId: carol, box: 'STARRED', skip: 0, take: 20 });
    expect(otherUserFavorites.total).toBe(0);
  });

  it('createDraft : message DRAFT, nouveau fil, copie « Brouillons », destinataires saisis en JSON', async () => {
    const draft = await messages.createDraft({ senderId: author, parentMessageId: null, content: draftContent() });
    expect(draft).toMatchObject({ status: 'DRAFT', subject: 'Sujet', senderId: author, parentMessageId: null, sentAt: null });
    expect(draft.draftTargets).toEqual(draftContent().targets);
    expect(await prisma.conversation.count()).toBe(1);
    expect(await prisma.mailboxEntry.findMany({ where: { messageId: draft.id } })).toEqual([
      expect.objectContaining({ userId: author, box: 'DRAFTS', readAt: null, trashedAt: null }),
    ]);
    expect(await messages.findCopy(author, draft.id)).toBeNull();
  });

  it('updateDraft : modifie un brouillon de son auteur ; null pour un autre auteur ou un message envoyé', async () => {
    const draft = await messages.createDraft({ senderId: author, parentMessageId: null, content: draftContent() });
    expect((await messages.updateDraft(draft.id, author, draftContent('Autre')))?.subject).toBe('Autre');
    expect(await messages.updateDraft(draft.id, bob, draftContent('Piraté'))).toBeNull();
    await messages.send({ draftId: draft.id, senderId: author, parentMessageId: null, content: sendContent([{ userId: bob, type: 'TO' }]), now: new Date() });
    expect(await messages.updateDraft(draft.id, author, draftContent('Trop tard'))).toBeNull();
  });

  it('deleteDraft : supprime message, copies et fil vide ; faux pour un autre auteur ou un message envoyé', async () => {
    const draft = await messages.createDraft({ senderId: author, parentMessageId: null, content: draftContent() });
    expect(await messages.deleteDraft(draft.id, bob)).toBe(false);
    expect(await messages.deleteDraft(draft.id, author)).toBe(true);
    expect(await prisma.message.count()).toBe(0);
    expect(await prisma.mailboxEntry.count()).toBe(0);
    expect(await prisma.conversation.count()).toBe(0);

    const sent = await messages.send({ draftId: null, senderId: author, parentMessageId: null, content: sendContent([{ userId: bob, type: 'TO' }]), now: new Date() });
    expect(await messages.deleteDraft(sent.id, author)).toBe(false);
    expect(await prisma.message.count()).toBe(1);
  });

  it('send (sans brouillon) : message SENDING, destinataires, copies SENT/INBOX, objet du fil', async () => {
    const now = new Date('2026-11-23T08:00:00Z');
    const record = await messages.send({
      draftId: null,
      senderId: author,
      parentMessageId: null,
      content: sendContent([{ userId: bob, type: 'TO' }, { userId: carol, type: 'BCC' }]),
      now,
    });
    expect(record).toMatchObject({ status: 'SENDING', sentAt: now, draftTargets: null, subject: 'Envoyé' });
    const stored = await prisma.message.findUniqueOrThrow({ where: { id: record.id }, include: { conversation: true } });
    expect(stored.contentHash).toBe('a'.repeat(64));
    expect(stored.conversation.subject).toBe('Envoyé');

    const recipients = await messages.listRecipients(record.id);
    expect(recipients.map((r) => [r.userId, r.type])).toEqual(expect.arrayContaining([[bob, 'TO'], [carol, 'BCC']]));
    expect(recipients).toHaveLength(2);
    expect(await prisma.messageRecipient.findMany({ where: { messageId: record.id } })).toEqual(
      expect.arrayContaining([expect.objectContaining({ recipientId: bob, emailStatus: 'PENDING', attempts: 0 })]),
    );

    expect(await messages.findCopy(author, record.id)).toEqual({ box: 'SENT', trashedAt: null });
    expect(await messages.findCopy(bob, record.id)).toEqual({ box: 'INBOX', trashedAt: null });
    expect(await messages.findCopy(carol, record.id)).toEqual({ box: 'INBOX', trashedAt: null });
    const own = await prisma.mailboxEntry.findUniqueOrThrow({ where: { userId_messageId: { userId: author, messageId: record.id } } });
    expect(own.readAt).toEqual(now);
    const received = await prisma.mailboxEntry.findUniqueOrThrow({ where: { userId_messageId: { userId: bob, messageId: record.id } } });
    expect(received.readAt).toBeNull();
  });

  it('send (depuis un brouillon) : même message, copie déplacée vers « Envoyés », destinataires saisis effacés', async () => {
    const draft = await messages.createDraft({ senderId: author, parentMessageId: null, content: draftContent('Brouillon') });
    const record = await messages.send({ draftId: draft.id, senderId: author, parentMessageId: null, content: sendContent([{ userId: bob, type: 'TO' }], 'Final'), now: new Date() });
    expect(record.id).toBe(draft.id);
    expect(record.draftTargets).toBeNull();
    expect(await prisma.message.count()).toBe(1);
    expect(await prisma.conversation.findMany()).toEqual([expect.objectContaining({ subject: 'Final' })]);
    expect(await prisma.mailboxEntry.count({ where: { messageId: draft.id, userId: author } })).toBe(1);
    expect(await messages.findCopy(author, draft.id)).toEqual({ box: 'SENT', trashedAt: null });
  });

  it('send : un brouillon ne peut être envoyé qu\'une fois, même en parallèle ; rien n\'est dupliqué', async () => {
    const draft = await messages.createDraft({ senderId: author, parentMessageId: null, content: draftContent() });
    const attempt = () =>
      messages.send({ draftId: draft.id, senderId: author, parentMessageId: null, content: sendContent([{ userId: bob, type: 'TO' }]), now: new Date() });
    const results = await Promise.allSettled([attempt(), attempt()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ statusCode: 409, code: 'MESSAGE_NOT_EDITABLE' });
    expect(await prisma.messageRecipient.count()).toBe(1);
    expect(await prisma.mailboxEntry.count()).toBe(2);
  });

  it('send : le brouillon d\'un autre auteur ne peut pas être envoyé', async () => {
    const draft = await messages.createDraft({ senderId: author, parentMessageId: null, content: draftContent() });
    await expect(
      messages.send({ draftId: draft.id, senderId: bob, parentMessageId: null, content: sendContent([{ userId: carol, type: 'TO' }]), now: new Date() }),
    ).rejects.toMatchObject({ code: 'MESSAGE_NOT_EDITABLE' });
    expect(await prisma.message.findUniqueOrThrow({ where: { id: draft.id } })).toMatchObject({ status: 'DRAFT', senderId: author });
  });

  it('réponse : même fil, message parent, l\'objet du fil ne change pas', async () => {
    const original = await messages.send({ draftId: null, senderId: author, parentMessageId: null, content: sendContent([{ userId: bob, type: 'TO' }], 'Réunion'), now: new Date() });
    const reply = await messages.send({ draftId: null, senderId: bob, parentMessageId: original.id, content: sendContent([{ userId: author, type: 'TO' }], 'Re: Réunion'), now: new Date() });
    expect(reply).toMatchObject({ conversationId: original.conversationId, parentMessageId: original.id });
    expect(await prisma.conversation.findMany()).toEqual([expect.objectContaining({ subject: 'Réunion' })]);

    const replyDraft = await messages.createDraft({ senderId: carol, parentMessageId: original.id, content: draftContent('Re: Réunion') });
    expect(replyDraft.conversationId).toBe(original.conversationId);
    expect(await prisma.conversation.count()).toBe(1);
    expect(await messages.deleteDraft(replyDraft.id, carol)).toBe(true);
    expect(await prisma.conversation.count()).toBe(1);
  });

  it('getById / findCopy : inconnu → null ; les copies dépendent de l\'utilisateur', async () => {
    expect(await messages.getById('99999999-9999-4999-8999-999999999999')).toBeNull();
    const record = await messages.send({ draftId: null, senderId: author, parentMessageId: null, content: sendContent([{ userId: bob, type: 'TO' }]), now: new Date() });
    expect((await messages.getById(record.id))?.id).toBe(record.id);
    expect(await messages.findCopy(carol, record.id)).toBeNull();
  });

  it('favori et corbeille : opérations personnelles, liste dédiée et restauration', async () => {
    const sent = await messages.send({
      draftId: null,
      senderId: author,
      parentMessageId: null,
      content: sendContent([{ userId: bob, type: 'TO' }]),
      now: new Date(),
    });

    expect(await messages.setStarred(bob, sent.id, true)).toBe(true);
    expect(await messages.setStarred(carol, sent.id, true)).toBe(false);
    expect(await messages.moveToTrash(bob, sent.id, new Date('2026-11-24T10:00:00Z'))).toBe(true);
    expect(await messages.moveToTrash(bob, sent.id, new Date())).toBe(false);

    const trash = await messages.listMailbox({ userId: bob, box: 'TRASH', skip: 0, take: 20 });
    expect(trash.total).toBe(1);
    expect(trash.items[0]?.message.id).toBe(sent.id);

    const inbox = await messages.listMailbox({ userId: bob, box: 'INBOX', skip: 0, take: 20 });
    expect(inbox.total).toBe(0);

    expect(await messages.restoreFromTrash(bob, sent.id)).toBe(true);
    expect(await messages.restoreFromTrash(bob, sent.id)).toBe(false);
    expect((await messages.listMailbox({ userId: bob, box: 'INBOX', skip: 0, take: 20 })).total).toBe(1);
  });

  it('listConversation : accusés de lecture des destinataires, et copie de la corbeille seulement si demandée', async () => {
    const sent = await messages.send({
      draftId: null,
      senderId: author,
      parentMessageId: null,
      content: sendContent([{ userId: bob, type: 'TO' }, { userId: carol, type: 'BCC' }]),
      now: new Date('2026-11-24T08:00:00Z'),
    });
    const readAt = new Date('2026-11-24T09:00:00Z');
    await messages.markRead(bob, sent.id, readAt);

    const asSender = await messages.listConversation(author, sent.conversationId);
    expect(asSender).toHaveLength(1);
    const receipts = Object.fromEntries((asSender[0]?.receipts ?? []).map((r) => [r.userId, r.readAt]));
    expect(receipts[bob]).toEqual(readAt);
    expect(receipts[carol]).toBeNull();

    await messages.moveToTrash(bob, sent.id, new Date());
    expect(await messages.listConversation(bob, sent.conversationId)).toHaveLength(0);
    const withTrashed = await messages.listConversation(bob, sent.conversationId, sent.id);
    expect(withTrashed.map((item) => item.message.id)).toEqual([sent.id]);
  });

  it('listConversation : les brouillons du fil ne sont jamais renvoyés', async () => {
    const sent = await messages.send({
      draftId: null,
      senderId: author,
      parentMessageId: null,
      content: sendContent([{ userId: bob, type: 'TO' }]),
      now: new Date(),
    });
    await messages.createDraft({ senderId: bob, parentMessageId: sent.id, content: draftContent('Re: brouillon') });
    const items = await messages.listConversation(bob, sent.conversationId);
    expect(items.map((item) => item.message.id)).toEqual([sent.id]);
  });

  it('permanentlyDeleteCopy : deux dernières copies supprimées en même temps, le message est bien purgé', async () => {
    const sent = await messages.send({
      draftId: null,
      senderId: author,
      parentMessageId: null,
      content: sendContent([{ userId: bob, type: 'TO' }]),
      now: new Date(),
    });
    await messages.moveToTrash(author, sent.id, new Date());
    await messages.moveToTrash(bob, sent.id, new Date());

    const results = await Promise.all([
      messages.permanentlyDeleteCopy(author, sent.id),
      messages.permanentlyDeleteCopy(bob, sent.id),
    ]);

    expect(results.map((r) => r.deleted)).toEqual([true, true]);
    expect(results.filter((r) => r.purged)).toHaveLength(1);
    expect(await prisma.message.count({ where: { id: sent.id } })).toBe(0);
    expect(await prisma.conversation.count()).toBe(0);
  });

});
