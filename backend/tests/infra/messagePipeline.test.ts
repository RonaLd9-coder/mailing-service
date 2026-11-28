import { randomUUID } from 'node:crypto';
import { simpleParser, type ParsedMail } from 'mailparser';
import { SMTPServer } from 'smtp-server';
import { buildMailConfig, createMailTransport } from '../../src/config/mail';
import { createRedis } from '../../src/config/redis';
import { EmailQueue } from '../../src/jobs/EmailQueue';
import { EmailJobProcessor, startEmailWorker } from '../../src/jobs/EmailWorker';
import { MailDispatcher } from '../../src/services/MailDispatcher';
import { MessageDeliveryService } from '../../src/services/MessageDeliveryService';
import { MessageDeliveryRecovery } from '../../src/services/MessageDeliveryRecovery';
import { InMemoryFileStorage } from '../helpers/messageFakes';
import { InMemoryDeliveryStore } from '../helpers/deliveryFakes';

/**
 * Chaîne complète d'un message : file BullMQ (vrai Redis) → worker → MessageDeliveryService → Nodemailer → SMTP local.
 * Nécessite REDIS_URL ; sans elle, les tests sont ignorés.
 */
const REDIS_URL = process.env.REDIS_URL;
const describeWithRedis = REDIS_URL ? describe : describe.skip;

describeWithRedis('chaîne d’envoi des messages (Redis + SMTP réels)', () => {
  const received: ParsedMail[] = [];
  let rejectAll = false;
  let smtp: SMTPServer;
  let smtpPort = 0;

  beforeAll(async () => {
    smtp = new SMTPServer({
      authOptional: true,
      disabledCommands: ['STARTTLS'],
      onData(stream, _session, callback) {
        simpleParser(stream)
          .then((mail) => {
            if (rejectAll) return callback(new Error('Boîte pleine'));
            received.push(mail);
            callback();
          })
          .catch((error: Error) => callback(error));
      },
    });
    await new Promise<void>((resolve) => smtp.listen(0, '127.0.0.1', resolve));
    smtpPort = (smtp.server.address() as { port: number }).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => smtp.close(() => resolve()));
  });

  beforeEach(() => {
    received.length = 0;
    rejectAll = false;
  });

  async function waitFor(predicate: () => boolean, timeoutMs = 20_000): Promise<void> {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > timeoutMs) throw new Error('délai dépassé');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  async function harness() {
    const url = REDIS_URL as string;
    const queueConn = createRedis(url);
    const workerConn = createRedis(url);
    const mailConfig = buildMailConfig({
      MAIL_PROVIDER: 'mailpit',
      MAIL_FROM_NAME: 'Université (via le service)',
      MAIL_FROM_ADDRESS: 'noreply@mailing.local',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: smtpPort,
      SMTP_USER: undefined,
      SMTP_PASS: undefined,
    });
    const transport = createMailTransport(mailConfig);
    const store = new InMemoryDeliveryStore();
    const storage = new InMemoryFileStorage();
    const delivery = new MessageDeliveryService(
      store,
      { list: async () => [] },
      storage,
      new MailDispatcher(transport, mailConfig.from),
      { appUrl: 'http://localhost:8080' },
    );
    const processor = new EmailJobProcessor({} as never, new MailDispatcher(transport, mailConfig.from), { appUrl: 'http://x', validityDays: 7 }, delivery);
    const queue = new EmailQueue(queueConn, { backoffDelayMs: 100 });
    const worker = startEmailWorker(workerConn, processor);
    const close = async () => {
      await worker.close();
      await queue.close();
      transport.close();
      await queueConn.quit();
      await workerConn.quit();
    };
    return { store, queue, close };
  }

  const recipients = [
    { type: 'TO' as const, email: 'awa@gmail.com', firstName: 'Awa', lastName: 'Diop' },
    { type: 'BCC' as const, email: 'cleo@gmail.com', firstName: 'Cléo', lastName: 'Sow' },
  ];

  it('envoie une copie à chaque destinataire, sans jamais révéler la copie cachée, puis le message passe à SENT', async () => {
    const { store, queue, close } = await harness();
    try {
      const id = randomUUID();
      store.add({ id, recipients });
      await queue.enqueueMessage({ messageId: id });

      await waitFor(() => store.messages.get(id)?.status === 'SENT');
      expect(received).toHaveLength(2);
      const toAwa = received.find((m) => m.to && !Array.isArray(m.to) && m.to.text.includes('awa@gmail.com'));
      expect(toAwa?.from?.value[0]).toMatchObject({ address: 'noreply@mailing.local', name: 'Paul Martin (via le service)' });
      expect(toAwa?.replyTo?.value[0]).toMatchObject({ address: 'prof@gmail.com' });
      for (const mail of received) {
        expect(mail.text).not.toContain('cleo@gmail.com');
        expect(mail.text).not.toContain('Cléo');
        expect(mail.cc).toBeUndefined();
        expect(mail.bcc).toBeUndefined();
      }
    } finally {
      await close();
    }
  });

  it('SMTP en panne : trois tentatives puis le message passe à FAILED', async () => {
    const { store, queue, close } = await harness();
    try {
      rejectAll = true;
      const id = randomUUID();
      store.add({ id, recipients });
      await queue.enqueueMessage({ messageId: id });

      await waitFor(() => store.messages.get(id)?.status === 'FAILED');
      expect(received).toEqual([]);
      expect(store.messages.get(id)?.recipients.every((r) => r.emailStatus === 'FAILED' && r.attempts === 3)).toBe(true);
    } finally {
      await close();
    }
  });

  it('la reprise remet dans la file un message bloqué dont le job a disparu, une seule fois', async () => {
    const { store, queue, close } = await harness();
    try {
      const id = randomUUID();
      store.add({ id, sentAt: new Date(Date.now() - 10 * 60_000), recipients });
      const recovery = new MessageDeliveryRecovery(store, queue);

      expect(await recovery.run()).toBe(1);
      await waitFor(() => store.messages.get(id)?.status === 'SENT');
      expect(received).toHaveLength(2);
    } finally {
      await close();
    }
  });

  it('requeueMessage : un job terminé est remplacé, jamais doublé', async () => {
    const { store, queue, close } = await harness();
    try {
      const id = randomUUID();
      store.add({ id, recipients });
      await queue.enqueueMessage({ messageId: id });
      await waitFor(() => store.messages.get(id)?.status === 'SENT');

      // Le job « completed » reste dans Redis : la reprise doit pouvoir le remplacer.
      const m = store.messages.get(id);
      if (!m) throw new Error('message absent');
      m.status = 'SENDING';
      for (const r of m.recipients) r.emailStatus = 'PENDING';
      received.length = 0;

      expect(await queue.requeueMessage(id)).toBe(true);
      await waitFor(() => store.messages.get(id)?.status === 'SENT');
      expect(received).toHaveLength(2);
    } finally {
      await close();
    }
  });
});
