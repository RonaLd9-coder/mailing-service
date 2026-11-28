import { TEST_PASSWORD, buildAuthKit, type AuthKit } from './helpers/fakes';
import { sha256Hex } from '../src/utils/tokens';

async function setup() {
  const kit = buildAuthKit();
  const admin = await kit.addUser({ email: 'admin@test.local', roles: ['ADMIN'] });
  const administration = await kit.addUser({ email: 'adm@test.local', roles: ['ADMINISTRATION'] });
  const student = await kit.addUser({ email: 'eleve@test.local', roles: ['ELEVE'], status: 'INVITED', password: null });
  const toPublic = (u: { id: string; email: string; firstName: string; lastName: string; roles: never[] | string[] }) => ({
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    lastName: u.lastName,
    roles: u.roles as never[],
  });
  return { kit, admin: toPublic(admin), administration: toPublic(administration), student };
}

function lastToken(kit: AuthKit): string {
  const job = kit.publisher.jobs[kit.publisher.jobs.length - 1];
  if (!job) throw new Error('aucun job');
  return job.token;
}

describe('InvitationService.invite', () => {
  it("crée une invitation valable 7 jours (RG03) et met l'e-mail en file", async () => {
    const { kit, admin, student } = await setup();

    const result = await kit.invitationService.invite(admin, student.id);

    expect(result.expiresAt.getTime() - kit.clock.now().getTime()).toBe(7 * 24 * 60 * 60 * 1000);
    expect(kit.publisher.jobs).toHaveLength(1);
    const row = kit.invitationStore.rows[0];
    expect(row?.tokenHash).toBe(sha256Hex(lastToken(kit)));
    expect(row?.tokenHash).not.toBe(lastToken(kit));
    expect(row?.createdById).toBe(admin.id);
  });

  it("un nouvel envoi invalide le lien précédent", async () => {
    const { kit, admin, student } = await setup();
    await kit.invitationService.invite(admin, student.id);
    const first = lastToken(kit);
    await kit.invitationService.invite(admin, student.id);
    const second = lastToken(kit);

    await expect(kit.invitationService.validate(first)).rejects.toMatchObject({ code: 'INVITATION_INVALID' });
    await expect(kit.invitationService.validate(second)).resolves.toMatchObject({ email: 'eleve@test.local' });
  });

  it("l'administration peut inviter un élève ou un professeur", async () => {
    const { kit, administration, student } = await setup();
    await expect(kit.invitationService.invite(administration, student.id)).resolves.toBeDefined();
    const prof = await kit.addUser({ roles: ['PROFESSEUR'], status: 'INVITED', password: null });
    await expect(kit.invitationService.invite(administration, prof.id)).resolves.toBeDefined();
  });

  it("l'administration ne peut pas inviter un ADMIN ou un compte de l'administration (RG02)", async () => {
    const { kit, administration, admin } = await setup();
    await expect(kit.invitationService.invite(administration, admin.id)).rejects.toMatchObject({
      statusCode: 403,
    });
    const other = await kit.addUser({ roles: ['ELEVE', 'ADMINISTRATION'], status: 'INVITED', password: null });
    await expect(kit.invitationService.invite(administration, other.id)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(kit.publisher.jobs).toHaveLength(0);
  });

  it('refuse un acteur qui est seulement professeur ou élève', async () => {
    const { kit, student } = await setup();
    const prof = await kit.addUser({ roles: ['PROFESSEUR'] });
    await expect(
      kit.invitationService.invite(
        { id: prof.id, email: prof.email, firstName: 'a', lastName: 'b', roles: ['PROFESSEUR'] },
        student.id,
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('refuse un compte désactivé (409) et un compte inconnu (404)', async () => {
    const { kit, admin } = await setup();
    const disabled = await kit.addUser({ status: 'DISABLED' });
    await expect(kit.invitationService.invite(admin, disabled.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'ACCOUNT_DISABLED',
    });
    await expect(
      kit.invitationService.invite(admin, '99999999-9999-4999-8999-999999999999'),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('InvitationService.validate / consume', () => {
  it("consomme le lien : active le compte, enregistre un hash bcrypt, usage unique (RG03)", async () => {
    const { kit, admin, student } = await setup();
    await kit.invitationService.invite(admin, student.id);
    const token = lastToken(kit);

    const { userId } = await kit.invitationService.consume(token, 'MonMotDePasse2026');

    expect(userId).toBe(student.id);
    const stored = kit.users.users.get(student.id);
    expect(stored?.status).toBe('ACTIVE');
    expect(stored?.passwordHash).toMatch(/^\$2[aby]\$/);
    await expect(kit.invitationService.consume(token, 'AutreMotDePasse2026')).rejects.toMatchObject({
      code: 'INVITATION_INVALID',
    });
    // Le compte peut maintenant se connecter.
    await expect(kit.service.login('eleve@test.local', 'MonMotDePasse2026', null)).resolves.toBeDefined();
  });

  it('refuse un lien expiré après 7 jours', async () => {
    const { kit, admin, student } = await setup();
    await kit.invitationService.invite(admin, student.id);
    const token = lastToken(kit);
    kit.clock.advanceDays(7);
    await expect(kit.invitationService.validate(token)).rejects.toMatchObject({ statusCode: 410 });
    await expect(kit.invitationService.consume(token, 'MonMotDePasse2026')).rejects.toMatchObject({
      statusCode: 410,
    });
  });

  it('refuse un jeton inconnu, vide ou démesuré avec le même message', async () => {
    const { kit } = await setup();
    for (const token of ['inconnu', '', 'x'.repeat(500)]) {
      await expect(kit.invitationService.validate(token)).rejects.toMatchObject({
        statusCode: 410,
        message: 'Cette invitation est invalide ou a expiré.',
      });
    }
  });

  it('refuse le lien si le compte a été désactivé entre-temps', async () => {
    const { kit, admin, student } = await setup();
    await kit.invitationService.invite(admin, student.id);
    kit.users.setStatus(student.id, 'DISABLED');
    await expect(kit.invitationService.validate(lastToken(kit))).rejects.toMatchObject({ statusCode: 410 });
  });

  it("refuse un mot de passe identique à l'e-mail", async () => {
    const { kit, admin, student } = await setup();
    await kit.invitationService.invite(admin, student.id);
    await expect(kit.invitationService.consume(lastToken(kit), 'eleve@test.local')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('deux activations simultanées : une seule réussit', async () => {
    const { kit, admin, student } = await setup();
    await kit.invitationService.invite(admin, student.id);
    const token = lastToken(kit);

    const results = await Promise.allSettled([
      kit.invitationService.consume(token, 'PremierMotDePasse1'),
      kit.invitationService.consume(token, 'SecondMotDePasse22'),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });

  it("l'activation d'un compte ACTIF (mot de passe oublié, H9) change le mot de passe et ferme les sessions", async () => {
    const { kit, admin } = await setup();
    const active = await kit.addUser({ email: 'prof@test.local', roles: ['PROFESSEUR'] });
    const session = await kit.service.login('prof@test.local', TEST_PASSWORD, null);
    await kit.invitationService.invite(admin, active.id);

    await kit.invitationService.consume(lastToken(kit), 'NouveauMotDePasse2026');

    await expect(kit.service.refresh(session.refreshToken, null)).rejects.toMatchObject({ statusCode: 401 });
    await expect(kit.service.login('prof@test.local', TEST_PASSWORD, null)).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(kit.service.login('prof@test.local', 'NouveauMotDePasse2026', null)).resolves.toBeDefined();
  });
});
