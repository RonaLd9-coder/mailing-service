import type { MessageStatus } from '../src/domain/messages';
import type { FilterRuleStore, MessageRecord, SendContent } from '../src/repositories/contracts';
import { AutoFilterService } from '../src/services/AutoFilterService';
import { BanService } from '../src/services/BanService';
import { MessageService } from '../src/services/MessageService';
import { BanSendGate } from '../src/services/SendGate';
import { AppError } from '../src/utils/errors';
import { InMemoryBanStore } from './helpers/banFakes';
import { buildRecipientKit } from './helpers/directoryFakes';
import { buildAuthKit } from './helpers/fakes';
import { InMemoryMessageStore } from './helpers/messageFakes';

/** Le faux magasin de base ignore `initialStatus` : celui-ci le respecte, comme MessageRepository. */
class StatusAwareStore extends InMemoryMessageStore {
  override async send(args: {
    draftId: string | null;
    senderId: string;
    parentMessageId: string | null;
    content: SendContent;
    now: Date;
    initialStatus?: 'SENDING' | 'PENDING_VALIDATION' | 'REJECTED';
    autoFilterReasons?: unknown[];
  }): Promise<MessageRecord> {
    const record = await super.send(args);
    if (args.initialStatus && args.initialStatus !== 'SENDING') {
      const stored = this.messages.get(record.id)!;
      stored.status = args.initialStatus as MessageStatus;
      stored.sentAt = null;
      return { ...record, status: stored.status, sentAt: null };
    }
    return record;
  }
}

async function world() {
  const kit = buildAuthKit();
  const recipients = buildRecipientKit(kit);
  const store = new StatusAwareStore(kit.users);
  const bans = new InMemoryBanStore(kit.users);
  // Rejets = messages REJECTED de l'expéditeur (comme la requête du repository, qui lit les demandes de validation).
  bans.rejectedCounter = (userId, since) =>
    [...store.messages.values()].filter((m) => m.senderId === userId && m.status === 'REJECTED' && m.createdAt.getTime() >= since.getTime()).length;

  const banService = new BanService(bans, kit.directory, recipients.settings, kit.audit, kit.clock.now);
  const rules: FilterRuleStore = { findActive: async () => [{ id: 'rule-1', pattern: 'gratuit', kind: 'WORD' }] };
  const autoFilter = new AutoFilterService(rules, recipients.settings, { countIdenticalSince: async () => 0 });
  const service = new MessageService(
    store,
    recipients.resolver,
    kit.publisher,
    new BanSendGate(banService),
    { list: async () => [], purgeFiles: async () => undefined },
    kit.clock.now,
    autoFilter,
    banService,
  );

  const make = async (roles: Array<'PROFESSEUR' | 'ELEVE'>, firstName: string) => {
    const user = await kit.addUser({ roles, firstName });
    return { id: user.id, email: user.email, firstName, lastName: user.lastName, roles: user.roles };
  };
  const student = await make(['ELEVE'], 'Awa');
  const teacher = await make(['PROFESSEUR'], 'Moussa');
  const send = (subject: string, body: string) =>
    service.send(student, { subject, bodyHtml: `<p>${body}</p>`, targets: { to: [{ userId: teacher.id }], cc: [], bcc: [] } });
  return { kit, bans, banService, service, student, teacher, send, store };
}

async function failure(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe('rejet par le filtre automatique → bannissement automatique (RG19, RG33)', () => {
  it('3 messages rejetés par le filtre : l\'élève est banni 24 h et ne peut plus envoyer (403 BANNED)', async () => {
    const w = await world();

    for (let index = 1; index <= 2; index += 1) {
      const result = await w.send(`Offre ${index}`, 'Un cadeau gratuit pour vous');
      expect(result.message.status).toBe('REJECTED');
      expect(await w.banService.getActiveBan(w.student.id)).toBeNull();
    }

    expect((await w.send('Offre 3', 'Encore gratuit')).message.status).toBe('REJECTED');
    const ban = await w.banService.getActiveBan(w.student.id);
    expect(ban).toMatchObject({ kind: 'AUTO', createdById: null });
    expect(w.kit.audit.actions()).toContain('BAN_AUTO_CREATED');

    const blocked = await failure(w.send('Bonjour', 'Un message tout à fait correct'));
    expect(blocked).toMatchObject({ statusCode: 403, code: 'BANNED' });
    // Rien n'est enregistré ni mis en file pour le message refusé.
    expect(w.store.messages.size).toBe(3);
    expect(w.kit.publisher.jobs).toHaveLength(0);
  });

  it('un message qui passe le filtre (PENDING_VALIDATION) ne compte pas comme un rejet', async () => {
    const w = await world();
    await w.send('Offre 1', 'gratuit');
    await w.send('Offre 2', 'gratuit');
    const fine = await w.send('Question', 'Pouvez-vous confirmer la date du cours ?');
    expect(fine.message.status).toBe('PENDING_VALIDATION');
    expect(await w.banService.getActiveBan(w.student.id)).toBeNull();
  });

  it("une panne pendant l'évaluation du ban ne fait pas échouer la réponse d'un message déjà enregistré", async () => {
    const w = await world();
    await w.send('Offre 1', 'gratuit');
    await w.send('Offre 2', 'gratuit');
    w.bans.failCreate = true;
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const third = await w.send('Offre 3', 'gratuit');
    expect(third.message.status).toBe('REJECTED');
    expect(await w.banService.getActiveBan(w.student.id)).toBeNull();
    errors.mockRestore();
  });
});
