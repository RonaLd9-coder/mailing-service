import type { PrismaClient } from '@prisma/client';
import { ROLE_CODES } from '../../src/domain/roles';
import { DeliveryRepository } from '../../src/repositories/DeliveryRepository';
import { MessageRepository } from '../../src/repositories/MessageRepository';
import { disconnectPrisma } from '../../src/repositories/prismaClient';
import { UserRepository } from '../../src/repositories/UserRepository';
import { createTestPrisma, resetDatabase } from './helpers';

describe("acheminement des copies avec la vraie base PostgreSQL", () => {
  let prisma: PrismaClient;
  const users = new UserRepository();
  const messages = new MessageRepository();
  const deliveries = new DeliveryRepository();
  let author: string;
  let bob: string;
  let carol: string;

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
    carol = (await users.create({ email: 'c@test.local', firstName: 'Carol', lastName: 'Sy', roles: ['ELEVE'] })).id;
  });

  async function send(now = new Date()) {
    return messages.send({
      draftId: null,
      senderId: author,
      parentMessageId: null,
      content: {
        subject: 'Cours',
        bodyHtml: '<p>Bonjour</p>',
        bodyText: 'Bonjour',
        contentHash: 'h',
        recipients: [
          { userId: bob, type: 'TO', viaTagId: null },
          { userId: carol, type: 'BCC', viaTagId: null },
        ],
      },
      now,
    });
  }

  it('loadForDelivery : message, expéditeur et destinataires avec leur statut ; null si inconnu', async () => {
    const message = await send();
    const loaded = await deliveries.loadForDelivery(message.id);
    expect(loaded).toMatchObject({
      id: message.id,
      subject: 'Cours',
      status: 'SENDING',
      sender: { id: author, email: 'a@test.local', firstName: 'Awa', lastName: 'Diallo' },
    });
    expect(loaded?.recipients.map((r) => [r.email, r.type, r.emailStatus, r.attempts]).sort()).toEqual([
      ['b@test.local', 'TO', 'PENDING', 0],
      ['c@test.local', 'BCC', 'PENDING', 0],
    ]);
    expect(await deliveries.loadForDelivery('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it('markRecipientSent / recordRecipientFailure : tentatives, date et erreur', async () => {
    const message = await send();
    const [first] = (await deliveries.loadForDelivery(message.id))?.recipients ?? [];
    if (!first) throw new Error('aucun destinataire');

    await deliveries.recordRecipientFailure(first.rowId, 'x'.repeat(900));
    let row = await prisma.messageRecipient.findUniqueOrThrow({ where: { id: first.rowId } });
    expect(row).toMatchObject({ emailStatus: 'PENDING', attempts: 1 });
    expect(row.lastError).toHaveLength(500);

    const at = new Date('2026-11-23T09:00:00Z');
    await deliveries.markRecipientSent(first.rowId, at);
    row = await prisma.messageRecipient.findUniqueOrThrow({ where: { id: first.rowId } });
    expect(row).toMatchObject({ emailStatus: 'SENT', attempts: 2, lastError: null, emailSentAt: at });
  });

  it('completeIfAllSent : seulement quand tous les destinataires sont SENT, une seule fois', async () => {
    const message = await send();
    const recipients = (await deliveries.loadForDelivery(message.id))?.recipients ?? [];
    await deliveries.markRecipientSent(recipients[0]?.rowId ?? '', new Date());
    expect(await deliveries.completeIfAllSent(message.id)).toBe(false);

    await deliveries.markRecipientSent(recipients[1]?.rowId ?? '', new Date());
    expect(await deliveries.completeIfAllSent(message.id)).toBe(true);
    expect(await deliveries.completeIfAllSent(message.id)).toBe(false);
    expect((await prisma.message.findUniqueOrThrow({ where: { id: message.id } })).status).toBe('SENT');
  });

  it('failMessage : FAILED, destinataires PENDING en FAILED, SENT conservés ; faux ensuite', async () => {
    const message = await send();
    const recipients = (await deliveries.loadForDelivery(message.id))?.recipients ?? [];
    await deliveries.markRecipientSent(recipients[0]?.rowId ?? '', new Date());

    expect(await deliveries.failMessage(message.id)).toBe(true);
    expect(await deliveries.failMessage(message.id)).toBe(false);

    const after = await deliveries.loadForDelivery(message.id);
    expect(after?.status).toBe('FAILED');
    expect(after?.recipients.map((r) => r.emailStatus).sort()).toEqual(['FAILED', 'SENT']);
  });

  it('failMessage : sans effet sur un message déjà SENT', async () => {
    const message = await send();
    for (const r of (await deliveries.loadForDelivery(message.id))?.recipients ?? []) {
      await deliveries.markRecipientSent(r.rowId, new Date());
    }
    await deliveries.completeIfAllSent(message.id);
    expect(await deliveries.failMessage(message.id)).toBe(false);
    expect((await prisma.message.findUniqueOrThrow({ where: { id: message.id } })).status).toBe('SENT');
  });

  it('findStuckMessageIds : SENDING plus ancien que le seuil, du plus ancien au plus récent, limité', async () => {
    const old = await send(new Date('2026-11-23T08:00:00Z'));
    const older = await send(new Date('2026-11-23T07:00:00Z'));
    await send(new Date('2026-11-23T08:59:00Z'));
    const done = await send(new Date('2026-11-23T06:00:00Z'));
    await prisma.message.update({ where: { id: done.id }, data: { status: 'SENT' } });

    const threshold = new Date('2026-11-23T08:30:00Z');
    expect(await deliveries.findStuckMessageIds(threshold, 10)).toEqual([older.id, old.id]);
    expect(await deliveries.findStuckMessageIds(threshold, 1)).toEqual([older.id]);
  });
});
