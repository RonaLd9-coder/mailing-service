import { UnrecoverableError } from 'bullmq';
import { EmailJobProcessor } from '../src/jobs/EmailWorker';
import { buildAuthKit } from './helpers/fakes';

const noDelivery = { deliver: async () => {}, handleFinalFailure: async () => {} };

async function setup() {
  const kit = buildAuthKit();
  const admin = await kit.addUser({ roles: ['ADMIN'] });
  const student = await kit.addUser({ email: 'eleve@test.local', firstName: 'Awa', status: 'INVITED', password: null });
  const sent: { to: string; subject: string; html: string; text: string }[] = [];
  const processor = new EmailJobProcessor(
    kit.invitationStore,
    {
      sendSystemMail: async (to, subject, html, text) => {
        sent.push({ to, subject, html, text });
      },
    },
    { appUrl: 'http://localhost:8080', validityDays: 7 },
    noDelivery,
    kit.clock.now,
  );
  const publicAdmin = { id: admin.id, email: admin.email, firstName: 'a', lastName: 'b', roles: ['ADMIN' as const] };
  async function invite() {
    await kit.invitationService.invite(publicAdmin, student.id);
    const job = kit.publisher.jobs[kit.publisher.jobs.length - 1];
    if (!job) throw new Error('aucun job');
    return { name: 'invitation', data: job };
  }
  return { kit, processor, sent, invite };
}

describe('EmailJobProcessor', () => {
  it("envoie l'e-mail d'invitation avec le lien d'activation", async () => {
    const { processor, sent, invite } = await setup();
    const job = await invite();

    await processor.process(job);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('eleve@test.local');
    expect(sent[0]?.text).toContain(`http://localhost:8080/activate/${(job.data as { token: string }).token}`);
    expect(sent[0]?.html).toContain('Awa');
  });

  it("n'envoie rien si le lien a été remplacé par une invitation plus récente", async () => {
    const { processor, sent, invite } = await setup();
    const old = await invite();
    await invite();
    await processor.process(old);
    expect(sent).toHaveLength(0);
  });

  it("n'envoie rien si le lien est déjà utilisé", async () => {
    const { kit, processor, sent, invite } = await setup();
    const job = await invite();
    await kit.invitationService.consume((job.data as { token: string }).token, 'MonMotDePasse2026');
    await processor.process(job);
    expect(sent).toHaveLength(0);
  });

  it("n'envoie rien si le lien a expiré", async () => {
    const { kit, processor, sent, invite } = await setup();
    const job = await invite();
    kit.clock.advanceDays(8);
    await processor.process(job);
    expect(sent).toHaveLength(0);
  });

  it("n'envoie rien si le compte a été désactivé avant l'envoi", async () => {
    const { kit, processor, sent, invite } = await setup();
    const job = await invite();
    for (const user of kit.users.users.values()) {
      if (user.email === 'eleve@test.local') kit.users.setStatus(user.id, 'DISABLED');
    }
    await processor.process(job);
    expect(sent).toHaveLength(0);
  });

  it("n'envoie rien si le jeton du job ne correspond pas à l'invitation", async () => {
    const { processor, sent, invite } = await setup();
    const job = await invite();
    await processor.process({ name: job.name, data: { ...(job.data as object), token: 'autre-jeton' } });
    expect(sent).toHaveLength(0);
  });

  it('une erreur SMTP remonte (la file réessaiera)', async () => {
    const { kit } = await setup();
    const failing = new EmailJobProcessor(
      kit.invitationStore,
      { sendSystemMail: async () => Promise.reject(new Error('SMTP down')) },
      { appUrl: 'http://x', validityDays: 7 },
      noDelivery,
      kit.clock.now,
    );
    const admin = await kit.addUser({ roles: ['ADMIN'] });
    const target = await kit.addUser({ status: 'INVITED', password: null });
    await kit.invitationService.invite(
      { id: admin.id, email: admin.email, firstName: 'a', lastName: 'b', roles: ['ADMIN'] },
      target.id,
    );
    const data = kit.publisher.jobs[0];
    await expect(failing.process({ name: 'invitation', data })).rejects.toThrow('SMTP down');
  });

  it('un job mal formé ou inconnu est abandonné sans nouvelle tentative', async () => {
    const { processor } = await setup();
    await expect(processor.process({ name: 'invitation', data: { foo: 1 } })).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
    await expect(processor.process({ name: 'inconnu', data: {} })).rejects.toBeInstanceOf(UnrecoverableError);
  });
});
