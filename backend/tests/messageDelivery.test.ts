import { UnrecoverableError } from 'bullmq';
import { MESSAGE_JOB } from '../src/jobs/emailJobs';
import { EmailJobProcessor, isFinalFailure } from '../src/jobs/EmailWorker';
import { MailDispatcher } from '../src/services/MailDispatcher';
import { buildMessageCopyEmail } from '../src/services/mailTemplates';
import { DeliveryIncompleteError, MessageDeliveryService } from '../src/services/MessageDeliveryService';
import { MessageDeliveryRecovery } from '../src/services/MessageDeliveryRecovery';
import { InMemoryFileStorage } from './helpers/messageFakes';
import { InMemoryDeliveryStore, RecordingDispatcher } from './helpers/deliveryFakes';

const people = {
  awa: { email: 'awa@gmail.com', firstName: 'Awa', lastName: 'Diop' },
  bob: { email: 'bob@gmail.com', firstName: 'Bob', lastName: 'Ndiaye' },
  cleo: { email: 'cleo@gmail.com', firstName: 'Cléo', lastName: 'Sow' },
};

function setup(attachments: { fileName: string; mimeType: string; storagePath: string }[] = []) {
  const store = new InMemoryDeliveryStore();
  const dispatcher = new RecordingDispatcher();
  const storage = new InMemoryFileStorage();
  const failures: string[] = [];
  const service = new MessageDeliveryService(
    store,
    {
      list: async (id: string) =>
        attachments.map((a, i) => ({ id: `a${i}`, messageId: id, sizeBytes: 1, createdAt: new Date(), ...a })),
    },
    storage,
    dispatcher,
    { appUrl: 'http://localhost:8080' },
    async (id) => void failures.push(id),
  );
  return { store, dispatcher, storage, service, failures };
}

const three = [
  { type: 'TO' as const, ...people.awa },
  { type: 'CC' as const, ...people.bob },
  { type: 'BCC' as const, ...people.cleo },
];

describe('MessageDeliveryService.deliver', () => {
  it('envoie une copie individuelle par destinataire et passe le message à SENT', async () => {
    const { store, dispatcher, service } = setup();
    store.add({ id: 'm1', recipients: three });

    await service.deliver('m1');

    expect(dispatcher.copies.map((c) => c.to.address)).toEqual(['awa@gmail.com', 'bob@gmail.com', 'cleo@gmail.com']);
    expect(store.messages.get('m1')?.status).toBe('SENT');
    expect(store.messages.get('m1')?.recipients.every((r) => r.emailStatus === 'SENT' && r.attempts === 1)).toBe(true);
  });

  it('RG15 : nom affiché de l’expéditeur, adresse personnelle en Reply-To', async () => {
    const { store, dispatcher, service } = setup();
    store.add({ id: 'm1', recipients: three });
    await service.deliver('m1');
    const copy = dispatcher.copies[0];
    expect(copy?.fromName).toBe('Paul Martin (via le service)');
    expect(copy?.replyTo).toEqual({ name: 'Paul Martin', address: 'prof@gmail.com' });
    expect(copy?.headers).toEqual({ 'X-Mailing-Message-Id': 'm1' });
  });

  it('RG17 : le destinataire en copie cachée n’apparaît dans aucune copie', async () => {
    const { store, dispatcher, service } = setup();
    store.add({ id: 'm1', recipients: three });
    await service.deliver('m1');
    for (const copy of dispatcher.copies) {
      expect(copy.html).not.toContain('Cléo');
      expect(copy.text).not.toContain('Cléo');
      expect(copy.html).not.toContain('cleo@gmail.com');
      expect(copy.text).not.toContain('cleo@gmail.com');
    }
    expect(dispatcher.copies[0]?.text).toContain('Awa Diop');
    expect(dispatcher.copies[0]?.text).toContain('Bob Ndiaye');
  });

  it('joint les fichiers avec leur nom d’origine', async () => {
    const { store, dispatcher, storage, service } = setup([
      { fileName: 'rapport final.pdf', mimeType: 'application/pdf', storagePath: 'm1/a0' },
    ]);
    storage.files.set('m1/a0', Buffer.from('%PDF-1.4 test'));
    store.add({ id: 'm1', recipients: three });

    await service.deliver('m1');

    for (const copy of dispatcher.copies) {
      expect(copy.attachments).toHaveLength(1);
      expect(copy.attachments[0]).toMatchObject({ filename: 'rapport final.pdf', contentType: 'application/pdf' });
      expect(copy.attachments[0]?.content.toString()).toBe('%PDF-1.4 test');
      expect(copy.text).toContain('rapport final.pdf');
    }
  });

  it('un fichier manquant fait échouer l’envoi sans rien envoyer', async () => {
    const { store, dispatcher, service } = setup([{ fileName: 'a.pdf', mimeType: 'application/pdf', storagePath: 'm1/a0' }]);
    store.add({ id: 'm1', recipients: three });
    await expect(service.deliver('m1')).rejects.toThrow();
    expect(dispatcher.copies).toEqual([]);
    expect(store.messages.get('m1')?.status).toBe('SENDING');
  });

  it('échec partiel : DeliveryIncompleteError, puis la reprise n’envoie que les copies restantes', async () => {
    const { store, dispatcher, service } = setup();
    store.add({ id: 'm1', recipients: three });
    dispatcher.failFor.add('bob@gmail.com');

    await expect(service.deliver('m1')).rejects.toBeInstanceOf(DeliveryIncompleteError);
    expect(dispatcher.copies.map((c) => c.to.address)).toEqual(['awa@gmail.com', 'cleo@gmail.com']);
    const bob = store.messages.get('m1')?.recipients.find((r) => r.email === 'bob@gmail.com');
    expect(bob).toMatchObject({ emailStatus: 'PENDING', attempts: 1 });
    expect(store.errors.get(bob?.rowId ?? '')).toContain('SMTP refuse');
    expect(store.messages.get('m1')?.status).toBe('SENDING');

    dispatcher.failFor.clear();
    await service.deliver('m1');
    expect(dispatcher.copies.map((c) => c.to.address)).toEqual(['awa@gmail.com', 'cleo@gmail.com', 'bob@gmail.com']);
    expect(store.messages.get('m1')?.status).toBe('SENT');
    expect(store.messages.get('m1')?.recipients.find((r) => r.email === 'bob@gmail.com')?.attempts).toBe(2);
  });

  it('est idempotent : un second appel n’envoie rien de plus', async () => {
    const { store, dispatcher, service } = setup();
    store.add({ id: 'm1', recipients: three });
    await service.deliver('m1');
    await service.deliver('m1');
    expect(dispatcher.copies).toHaveLength(3);
  });

  it('ignore un message introuvable ou qui n’est plus en SENDING', async () => {
    const { store, dispatcher, service } = setup();
    store.add({ id: 'm1', status: 'FAILED', recipients: three });
    await service.deliver('m1');
    await service.deliver('inconnu');
    expect(dispatcher.copies).toEqual([]);
  });
});

describe('MessageDeliveryService.handleFinalFailure', () => {
  it('passe le message à FAILED, garde les copies déjà parties et appelle le crochet une fois', async () => {
    const { store, dispatcher, service, failures } = setup();
    store.add({ id: 'm1', recipients: three });
    dispatcher.failFor.add('bob@gmail.com');
    await service.deliver('m1').catch(() => undefined);

    await service.handleFinalFailure('m1');
    await service.handleFinalFailure('m1');

    const statuses = store.messages.get('m1')?.recipients.map((r) => [r.email, r.emailStatus]);
    expect(store.messages.get('m1')?.status).toBe('FAILED');
    expect(statuses).toEqual([
      ['awa@gmail.com', 'SENT'],
      ['bob@gmail.com', 'FAILED'],
      ['cleo@gmail.com', 'SENT'],
    ]);
    expect(failures).toEqual(['m1']);
  });

  it('une erreur du crochet ne fait pas échouer le traitement', async () => {
    const store = new InMemoryDeliveryStore();
    store.add({ id: 'm1', recipients: three });
    const service = new MessageDeliveryService(
      store,
      { list: async () => [] },
      new InMemoryFileStorage(),
      new RecordingDispatcher(),
      { appUrl: 'http://x' },
      async () => Promise.reject(new Error('boom')),
    );
    await expect(service.handleFinalFailure('m1')).resolves.toBeUndefined();
    expect(store.messages.get('m1')?.status).toBe('FAILED');
  });
});

describe('MessageDeliveryRecovery', () => {
  const now = new Date('2026-11-22T10:10:00Z');

  it('ne reprend que les messages en SENDING depuis plus de 2 minutes', async () => {
    const store = new InMemoryDeliveryStore();
    store.add({ id: 'vieux', sentAt: new Date('2026-11-22T10:00:00Z'), recipients: three });
    store.add({ id: 'recent', sentAt: new Date('2026-11-22T10:09:00Z'), recipients: three });
    store.add({ id: 'envoye', status: 'SENT', sentAt: new Date('2026-11-22T09:00:00Z'), recipients: three });
    const requeued: string[] = [];
    const recovery = new MessageDeliveryRecovery(store, { requeueMessage: async (id) => (requeued.push(id), true) }, undefined, () => now);

    await expect(recovery.run()).resolves.toBe(1);
    expect(requeued).toEqual(['vieux']);
  });

  it('ne compte pas un message dont le job est déjà actif', async () => {
    const store = new InMemoryDeliveryStore();
    store.add({ id: 'm1', recipients: three });
    const recovery = new MessageDeliveryRecovery(store, { requeueMessage: async () => false }, undefined, () => now);
    await expect(recovery.run()).resolves.toBe(0);
  });
});

describe('EmailJobProcessor : job « message »', () => {
  function build() {
    const delivered: string[] = [];
    const failed: string[] = [];
    const processor = new EmailJobProcessor(
      {} as never,
      { sendSystemMail: async () => {} },
      { appUrl: 'http://x', validityDays: 7 },
      { deliver: async (id) => void delivered.push(id), handleFinalFailure: async (id) => void failed.push(id) },
    );
    return { processor, delivered, failed };
  }
  const id = '11111111-1111-4111-8111-111111111111';

  it('délègue l’envoi au service', async () => {
    const { processor, delivered } = build();
    await processor.process({ name: MESSAGE_JOB, data: { messageId: id } });
    expect(delivered).toEqual([id]);
  });

  it('rejette sans nouvelle tentative un job mal formé', async () => {
    const { processor } = build();
    await expect(processor.process({ name: MESSAGE_JOB, data: { messageId: 'x' } })).rejects.toBeInstanceOf(UnrecoverableError);
  });

  it('n’appelle l’échec définitif que pour un job de message valide', async () => {
    const { processor, failed } = build();
    await processor.handleFinalFailure({ name: MESSAGE_JOB, data: { messageId: id } });
    await processor.handleFinalFailure({ name: 'invitation', data: { messageId: id } });
    await processor.handleFinalFailure({ name: MESSAGE_JOB, data: { messageId: 'x' } });
    expect(failed).toEqual([id]);
  });
});

describe('isFinalFailure', () => {
  const job = (attemptsMade: number, attempts?: number) => ({ attemptsMade, opts: { attempts } }) as never;
  it('vrai quand les tentatives sont épuisées', () => {
    expect(isFinalFailure(job(3, 3), new Error('x'))).toBe(true);
  });
  it('faux tant qu’il reste des tentatives', () => {
    expect(isFinalFailure(job(1, 3), new Error('x'))).toBe(false);
  });
  it('vrai pour une erreur non récupérable', () => {
    expect(isFinalFailure(job(1, 3), new UnrecoverableError('x'))).toBe(true);
  });
  it('vrai sans réglage de tentatives (une seule)', () => {
    expect(isFinalFailure(job(1), new Error('x'))).toBe(true);
  });
});

describe('MailDispatcher.sendCopy', () => {
  it('garde l’adresse technique, met l’expéditeur réel dans le nom et en Reply-To', async () => {
    const sent: Record<string, unknown>[] = [];
    const dispatcher = new MailDispatcher(
      { sendMail: async (m: Record<string, unknown>) => void sent.push(m) } as never,
      { name: 'Université', address: 'noreply@mailing.local' },
    );
    await dispatcher.sendCopy({
      fromName: 'Paul Martin (via le service)',
      replyTo: { name: 'Paul Martin', address: 'prof@gmail.com' },
      to: { name: 'Awa Diop', address: 'awa@gmail.com' },
      subject: 'S',
      html: '<p>x</p>',
      text: 'x',
      attachments: [],
    });
    expect(sent[0]).toMatchObject({
      from: { name: 'Paul Martin (via le service)', address: 'noreply@mailing.local' },
      replyTo: { address: 'prof@gmail.com' },
      to: { address: 'awa@gmail.com' },
    });
  });
});

describe('buildMessageCopyEmail', () => {
  const base = {
    senderName: 'Paul Martin',
    subject: 'Sujet',
    bodyHtml: '<p>Contenu</p>',
    bodyText: 'Contenu',
    toNames: ['Awa Diop'],
    ccNames: [],
    appUrl: 'http://localhost:8080',
    attachmentNames: [],
  };

  it('échappe les noms dans la version HTML', () => {
    const mail = buildMessageCopyEmail({ ...base, toNames: ['<script>alert(1)</script>'] });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
  });

  it('abrège une longue liste de destinataires', () => {
    const names = Array.from({ length: 14 }, (_, i) => `Personne ${i + 1}`);
    const mail = buildMessageCopyEmail({ ...base, toNames: names });
    expect(mail.text).toContain('Personne 10');
    expect(mail.text).not.toContain('Personne 11');
    expect(mail.text).toContain('et 4 autres');
  });

  it('conserve l’objet et le corps, et prévient que les réponses Gmail ne sont pas enregistrées', () => {
    const mail = buildMessageCopyEmail(base);
    expect(mail.subject).toBe('Sujet');
    expect(mail.html).toContain('<p>Contenu</p>');
    expect(mail.text).toMatch(/messagerie personnelle n'est pas enregistrée/);
  });
});
