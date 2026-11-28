import { simpleParser, type ParsedMail } from 'mailparser';
import { SMTPServer } from 'smtp-server';
import { buildMailConfig, createMailTransport } from '../../src/config/mail';
import { createRedis } from '../../src/config/redis';
import { EmailJobProcessor, startEmailWorker } from '../../src/jobs/EmailWorker';
import { EmailQueue } from '../../src/jobs/EmailQueue';
import { MailDispatcher } from '../../src/services/MailDispatcher';
import { buildAuthKit } from '../helpers/fakes';

/**
 * Chaîne complète : service → file BullMQ (vrai Redis) → worker → Nodemailer → serveur SMTP local.
 * Nécessite REDIS_URL ; sans elle, les tests sont ignorés.
 */
const REDIS_URL = process.env.REDIS_URL;
const describeWithRedis = REDIS_URL ? describe : describe.skip;

describeWithRedis('chaîne d’envoi des invitations (Redis + SMTP réels)', () => {
  const received: ParsedMail[] = [];
  let smtp: SMTPServer;
  let smtpPort = 0;

  beforeAll(async () => {
    smtp = new SMTPServer({
      authOptional: true,
      disabledCommands: ['STARTTLS'],
      onData(stream, _session, callback) {
        simpleParser(stream)
          .then((mail) => {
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
  });

  async function waitFor(predicate: () => boolean, timeoutMs = 15_000): Promise<void> {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > timeoutMs) throw new Error('délai dépassé');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  it("l'API dépose le job, le worker envoie l'e-mail par SMTP (mode mailpit) puis le job disparaît", async () => {
    const queueName = REDIS_URL as string;
    const queueConn = createRedis(queueName);
    const workerConn = createRedis(queueName);
    const kit = buildAuthKit();
    const admin = await kit.addUser({ roles: ['ADMIN'] });
    const student = await kit.addUser({ email: 'eleve@test.local', firstName: 'Awa', status: 'INVITED', password: null });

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
    const processor = new EmailJobProcessor(
      kit.invitationStore,
      new MailDispatcher(transport, mailConfig.from),
      { appUrl: 'http://localhost:8080', validityDays: 7 },
      { deliver: async () => {}, handleFinalFailure: async () => {} },
      kit.clock.now,
    );
    const queue = new EmailQueue(queueConn, { backoffDelayMs: 100 });
    const worker = startEmailWorker(workerConn, processor);

    try {
      // Le service publie dans la vraie file.
      const { InvitationService } = await import('../../src/services/InvitationService');
      const service = new InvitationService(kit.invitationStore, kit.users, queue, { ttlDays: 7, bcryptRounds: 4 }, kit.clock.now);
      await service.invite({ id: admin.id, email: admin.email, firstName: 'a', lastName: 'b', roles: ['ADMIN'] }, student.id);

      await waitFor(() => received.length === 1);
      const mail = received[0] as ParsedMail;
      expect(mail.to).toMatchObject({ text: 'eleve@test.local' });
      expect(mail.from?.value[0]).toMatchObject({ address: 'noreply@mailing.local', name: 'Université (via le service)' });
      expect(mail.subject).toBe("Invitation au service d'e-mailing de l'université");
      expect(mail.text).toMatch(/http:\/\/localhost:8080\/activate\/[A-Za-z0-9_-]{43}/);
      expect(mail.html).toContain('Activer mon compte');
    } finally {
      await worker.close();
      await queue.close();
      transport.close();
      await queueConn.quit();
      await workerConn.quit();
    }
  });
});
