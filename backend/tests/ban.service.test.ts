import { BanService } from '../src/services/BanService';
import { BanSendGate } from '../src/services/SendGate';
import { AppError } from '../src/utils/errors';
import { InMemoryBanStore } from './helpers/banFakes';
import { FakeSettings } from './helpers/directoryFakes';
import { buildAuthKit } from './helpers/fakes';

const HOUR = 60 * 60 * 1000;

async function world() {
  const kit = buildAuthKit();
  const bans = new InMemoryBanStore(kit.users);
  const settings = new FakeSettings();
  let current = new Date('2026-11-25T08:00:00.000Z');
  const clock = () => new Date(current.getTime());
  const advance = (ms: number) => {
    current = new Date(current.getTime() + ms);
  };
  const service = new BanService(bans, kit.directory, settings, kit.audit, clock);
  const make = async (roles: Array<'ADMIN' | 'ADMINISTRATION' | 'PROFESSEUR' | 'ELEVE'>, firstName = 'Awa') => {
    const user = await kit.addUser({ roles, firstName });
    return { id: user.id, email: user.email, firstName, lastName: user.lastName, roles: user.roles };
  };
  const admin = await make(['ADMIN'], 'Root');
  const student = await make(['ELEVE'], 'Eve');
  const staff = await make(['ADMINISTRATION'], 'Fatou');
  const inHours = (hours: number) => new Date(current.getTime() + hours * HOUR);
  return { kit, bans, settings, service, clock, advance, admin, student, staff, make, inHours };
}

async function failure(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe('BanService : bannissement manuel (RG31)', () => {
  it("l'ADMIN bannit avec une date de fin ; le motif est facultatif et nettoyé ; l'action est journalisée (RG41)", async () => {
    const w = await world();
    const ban = await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(48), reason: '  Spam répété ' }, '10.0.0.1');

    expect(ban).toMatchObject({ kind: 'MANUAL', reason: 'Spam répété', state: 'ACTIVE', createdById: w.admin.id, liftedAt: null });
    expect(ban.user).toMatchObject({ id: w.student.id });
    expect(w.kit.audit.entries).toEqual([
      expect.objectContaining({ action: 'BAN_CREATED', actorId: w.admin.id, entityType: 'Ban', entityId: ban.id, ip: '10.0.0.1' }),
    ]);

    const sansMotif = await w.service.create(w.admin, { userId: (await w.make(['ELEVE'])).id, endsAt: w.inHours(1), reason: null }, null);
    expect(sansMotif.reason).toBeNull();
  });

  it("l'administration, un professeur et un élève ne peuvent pas bannir (403), même en appelant le service directement", async () => {
    const w = await world();
    const prof = await w.make(['PROFESSEUR']);
    for (const actor of [w.staff, prof, w.student]) {
      const error = await failure(w.service.create(actor, { userId: w.student.id, endsAt: w.inHours(2), reason: null }, null));
      expect(error.statusCode).toBe(403);
    }
    expect((await failure(w.service.lift(w.staff, '00000000-0000-4000-8000-0000000000ff', null))).statusCode).toBe(403);
    expect((await failure(w.service.list(prof, { state: 'all', page: 1, pageSize: 50 }))).statusCode).toBe(403);
    expect(w.bans.rows).toHaveLength(0);
  });

  it('refuse une date de fin passée ou égale à maintenant, et une durée supérieure à 365 jours (422)', async () => {
    const w = await world();
    for (const endsAt of [w.inHours(-1), w.clock()]) {
      const error = await failure(w.service.create(w.admin, { userId: w.student.id, endsAt, reason: null }, null));
      expect(error).toMatchObject({ statusCode: 422, code: 'BAN_END_IN_PAST' });
    }
    const tooLong = await failure(w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(366 * 24), reason: null }, null));
    expect(tooLong).toMatchObject({ statusCode: 422, code: 'BAN_TOO_LONG' });
    await expect(w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(365 * 24 - 1), reason: null }, null)).resolves.toBeDefined();
  });

  it("refuse de se bannir soi-même (422), d'ignorer un utilisateur inconnu (404) et de cumuler deux bans actifs (409)", async () => {
    const w = await world();
    expect(await failure(w.service.create(w.admin, { userId: w.admin.id, endsAt: w.inHours(2), reason: null }, null))).toMatchObject({
      statusCode: 422,
      code: 'CANNOT_BAN_SELF',
    });
    expect((await failure(w.service.create(w.admin, { userId: '00000000-0000-4000-8000-0000000000ff', endsAt: w.inHours(2), reason: null }, null))).statusCode).toBe(404);

    await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(2), reason: null }, null);
    expect(await failure(w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(5), reason: null }, null))).toMatchObject({
      statusCode: 409,
      code: 'ALREADY_BANNED',
    });
    expect(w.bans.rows).toHaveLength(1);
  });

  it('deux créations simultanées pour le même compte : une seule réussit', async () => {
    const w = await world();
    const results = await Promise.allSettled([
      w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(2), reason: null }, null),
      w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(3), reason: null }, null),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(w.bans.rows).toHaveLength(1);
  });

  it("un nouveau ban est possible une fois l'ancien terminé", async () => {
    const w = await world();
    await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(1), reason: null }, null);
    w.advance(2 * HOUR);
    await expect(w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(1), reason: null }, null)).resolves.toBeDefined();
    expect(w.bans.rows).toHaveLength(2);
  });
});

describe('BanService : levée anticipée (RG34)', () => {
  it("l'ADMIN lève un ban en cours : le compte peut de nouveau écrire et l'action est journalisée", async () => {
    const w = await world();
    const ban = await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(24), reason: null }, null);
    await expect(w.service.assertNotBanned(w.student.id)).rejects.toMatchObject({ code: 'BANNED' });

    const lifted = await w.service.lift(w.admin, ban.id, '10.0.0.2');
    expect(lifted).toMatchObject({ state: 'LIFTED', liftedById: w.admin.id });
    expect(lifted.liftedAt).not.toBeNull();
    await expect(w.service.assertNotBanned(w.student.id)).resolves.toBeUndefined();
    expect(w.kit.audit.actions()).toEqual(['BAN_CREATED', 'BAN_LIFTED']);
  });

  it('404 pour un ban inconnu ; 409 pour un ban déjà levé ou déjà terminé', async () => {
    const w = await world();
    expect((await failure(w.service.lift(w.admin, '00000000-0000-4000-8000-0000000000ff', null))).statusCode).toBe(404);

    const ban = await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(2), reason: null }, null);
    await w.service.lift(w.admin, ban.id, null);
    expect(await failure(w.service.lift(w.admin, ban.id, null))).toMatchObject({ statusCode: 409, code: 'BAN_NOT_ACTIVE' });

    const second = await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(1), reason: null }, null);
    w.advance(2 * HOUR);
    expect(await failure(w.service.lift(w.admin, second.id, null))).toMatchObject({ code: 'BAN_NOT_ACTIVE' });
  });
});

describe('BanService : effet du ban sur l\'envoi (RG32, RG34)', () => {
  it('assertNotBanned renvoie 403 BANNED avec la date de fin tant que le ban dure, puis laisse passer à la date de fin', async () => {
    const w = await world();
    const endsAt = w.inHours(3);
    await w.service.create(w.admin, { userId: w.student.id, endsAt, reason: null }, null);

    const error = await failure(w.service.assertNotBanned(w.student.id));
    expect(error).toMatchObject({ statusCode: 403, code: 'BANNED', details: { endsAt: endsAt.toISOString(), kind: 'MANUAL' } });

    w.advance(3 * HOUR - 1);
    await expect(w.service.assertNotBanned(w.student.id)).rejects.toMatchObject({ code: 'BANNED' });
    w.advance(1);
    await expect(w.service.assertNotBanned(w.student.id)).resolves.toBeUndefined();
  });

  it("le ban d'un utilisateur ne touche pas les autres", async () => {
    const w = await world();
    await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(3), reason: null }, null);
    await expect(w.service.assertNotBanned(w.staff.id)).resolves.toBeUndefined();
  });

  it('BanSendGate bloque assertCanSend pour un banni et délègue le reste', async () => {
    const w = await world();
    const calls: string[] = [];
    const gate = new BanSendGate(w.service, {
      assertCanSend: async () => void calls.push('assert'),
      beforeRelease: async (_actor, count) => void calls.push(`release:${count}`),
    });
    await gate.assertCanSend(w.student);
    await gate.beforeRelease(w.student, 4);
    expect(calls).toEqual(['assert', 'release:4']);

    await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(3), reason: null }, null);
    await expect(gate.assertCanSend(w.student)).rejects.toMatchObject({ code: 'BANNED' });
    expect(calls).toEqual(['assert', 'release:4']);
  });

  it("myBan : l'utilisateur voit sa sanction (sans identifiant interne d'administrateur) ; null sinon", async () => {
    const w = await world();
    expect(await w.service.myBan(w.student)).toBeNull();
    const endsAt = w.inHours(5);
    await w.service.create(w.admin, { userId: w.student.id, endsAt, reason: 'Spam' }, null);
    expect(await w.service.myBan(w.student)).toEqual({ kind: 'MANUAL', reason: 'Spam', startsAt: w.clock(), endsAt });
  });
});

describe('BanService : liste', () => {
  it('filtre en cours / historique / tous, et par utilisateur', async () => {
    const w = await world();
    const other = await w.make(['ELEVE'], 'Zoé');
    const first = await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(2), reason: null }, null);
    await w.service.lift(w.admin, first.id, null);
    await w.service.create(w.admin, { userId: w.student.id, endsAt: w.inHours(10), reason: null }, null);
    await w.service.create(w.admin, { userId: other.id, endsAt: w.inHours(1), reason: null }, null);
    w.advance(2 * HOUR); // le ban de Zoé est terminé

    const query = (state: 'active' | 'history' | 'all', userId?: string) => w.service.list(w.admin, { state, userId, page: 1, pageSize: 50 });
    expect((await query('active')).items.map((ban) => ban.state)).toEqual(['ACTIVE']);
    expect((await query('history')).items.map((ban) => ban.state).sort()).toEqual(['ENDED', 'LIFTED']);
    expect((await query('all')).total).toBe(3);
    expect((await query('all', other.id)).items).toHaveLength(1);
  });
});

describe('BanService : bannissement automatique (RG33, UC17)', () => {
  const reject = (w: Awaited<ReturnType<typeof world>>, count: number, hoursAgo = 1) => {
    for (let index = 0; index < count; index += 1) {
      w.bans.addRejection(w.student.id, new Date(w.clock().getTime() - hoursAgo * HOUR));
    }
  };

  it('2 rejets en 24 h : pas de ban ; 3 rejets : ban AUTO de 24 h, sans auteur, journalisé sans acteur', async () => {
    const w = await world();
    reject(w, 2);
    expect(await w.service.evaluateAutoBan(w.student.id)).toBeNull();

    reject(w, 1);
    const ban = await w.service.evaluateAutoBan(w.student.id);
    expect(ban).toMatchObject({ kind: 'AUTO', createdById: null, endsAt: w.inHours(24) });
    expect(ban?.reason).toContain('3 messages rejetés en 24 h');
    expect(w.kit.audit.entries).toEqual([
      expect.objectContaining({ action: 'BAN_AUTO_CREATED', actorId: null, metadata: expect.objectContaining({ userId: w.student.id, rejectedCount: 3 }) }),
    ]);
    await expect(w.service.assertNotBanned(w.student.id)).rejects.toMatchObject({ details: { kind: 'AUTO' } });
  });

  it('les rejets plus vieux que la fenêtre ne comptent pas', async () => {
    const w = await world();
    reject(w, 2, 30);
    reject(w, 1, 2);
    expect(await w.service.evaluateAutoBan(w.student.id)).toBeNull();
  });

  it('seuil, fenêtre et durée sont réglables ; un seuil à 0 désactive le ban automatique', async () => {
    const w = await world();
    w.settings.values.set('autoBanThreshold', 2);
    w.settings.values.set('autoBanWindowHours', 48);
    w.settings.values.set('autoBanDurationHours', 72);
    reject(w, 1, 40);
    reject(w, 1, 1);
    const ban = await w.service.evaluateAutoBan(w.student.id);
    expect(ban?.endsAt).toEqual(w.inHours(72));
    expect(ban?.reason).toContain('2 messages rejetés en 48 h');

    const w2 = await world();
    w2.settings.values.set('autoBanThreshold', 0);
    reject(w2, 10);
    expect(await w2.service.evaluateAutoBan(w2.student.id)).toBeNull();
  });

  it('pas de second ban tant que le premier dure', async () => {
    const w = await world();
    reject(w, 3);
    await w.service.evaluateAutoBan(w.student.id);
    reject(w, 1);
    expect(await w.service.evaluateAutoBan(w.student.id)).toBeNull();
    expect(w.bans.rows).toHaveLength(1);
  });

  it("après une levée anticipée par l'admin, les anciens rejets ne rebannissent pas ; trois nouveaux rejets, si", async () => {
    const w = await world();
    reject(w, 3, 2);
    const ban = await w.service.evaluateAutoBan(w.student.id);
    await w.service.lift(w.admin, ban!.id, null);

    w.advance(10 * 60 * 1000);
    w.bans.addRejection(w.student.id, w.clock());
    expect(await w.service.evaluateAutoBan(w.student.id)).toBeNull();

    w.advance(60 * 1000);
    w.bans.addRejection(w.student.id, w.clock());
    w.advance(60 * 1000);
    w.bans.addRejection(w.student.id, w.clock());
    expect(await w.service.evaluateAutoBan(w.student.id)).toMatchObject({ kind: 'AUTO' });
  });

  it("onMessageRejected n'échoue jamais : une panne de base est consignée dans les logs", async () => {
    const w = await world();
    reject(w, 3);
    w.bans.failCreate = true;
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(w.service.onMessageRejected(w.student.id)).resolves.toBeUndefined();
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });
});
