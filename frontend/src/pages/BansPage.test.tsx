import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { BanDto } from '../api/types';
import { mockApi } from '../test/mockApi';
import { makeSessionUser, makeUserDto, renderRoute } from '../test/render';

const awa = makeUserDto({ firstName: 'Awa', lastName: 'Diallo', email: 'awa@test.local' });

function makeBan(overrides: Partial<BanDto> = {}): BanDto {
  return {
    id: 'ban-1',
    user: { id: awa.id, email: awa.email, firstName: awa.firstName, lastName: awa.lastName },
    kind: 'MANUAL',
    reason: 'Spam répété',
    startsAt: '2026-11-25T08:00:00.000Z',
    endsAt: '2026-11-27T08:00:00.000Z',
    liftedAt: null,
    state: 'ACTIVE',
    createdById: 'admin-1',
    liftedById: null,
    ...overrides,
  };
}

const page = (items: BanDto[]) => ({ items, page: 1, pageSize: 20, total: items.length });

describe('BansPage', () => {
  it('liste les bannissements en cours avec le type, le motif et le statut', async () => {
    const api = mockApi({
      'GET /api/bans': { body: page([makeBan(), makeBan({ id: 'ban-2', kind: 'AUTO', reason: null, user: { ...makeBan().user, id: 'u2', firstName: 'Ben', lastName: 'Camara', email: 'ben@test.local' } })]) },
      'GET /api/bans/me': { body: { ban: null } },
    });
    renderRoute('/bannissements', makeSessionUser(['ADMIN']));

    expect(await screen.findByText('Awa Diallo')).toBeInTheDocument();
    expect(screen.getByText('Spam répété')).toBeInTheDocument();
    expect(screen.getByText('Manuel')).toBeInTheDocument();
    expect(screen.getByText('Automatique')).toBeInTheDocument();
    expect(screen.getAllByText('En cours').length).toBeGreaterThan(0);
    expect(api.calls('GET /api/bans')[0]?.url.searchParams.get('state')).toBe('active');
  });

  it("l'onglet Historique demande les bannissements terminés ou levés, sans bouton de levée", async () => {
    const api = mockApi({
      'GET /api/bans': (request) => ({
        body: page(request.url.searchParams.get('state') === 'history' ? [makeBan({ state: 'LIFTED', liftedAt: '2026-11-25T10:00:00.000Z' })] : []),
      }),
      'GET /api/bans/me': { body: { ban: null } },
    });
    renderRoute('/bannissements', makeSessionUser(['ADMIN']));
    expect(await screen.findByText("Aucun utilisateur n’est banni actuellement.")).toBeInTheDocument();

    await userEvent.click(screen.getByText('Historique'));
    expect(await screen.findByText('Levé')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Lever le bannissement de/ })).not.toBeInTheDocument();
    await waitFor(() => expect(api.calls('GET /api/bans').some((call) => call.url.searchParams.get('state') === 'history')).toBe(true));
  });

  it('lever un bannissement demande une confirmation', async () => {
    const api = mockApi({
      'GET /api/bans': { body: page([makeBan()]) },
      'GET /api/bans/me': { body: { ban: null } },
      'POST /api/bans/ban-1/lift': { body: { ban: makeBan({ state: 'LIFTED', liftedAt: '2026-11-25T10:00:00.000Z' }) } },
    });
    renderRoute('/bannissements', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Lever le bannissement de Awa Diallo' }));

    const dialog = await screen.findByRole('dialog');
    expect(api.calls('POST /api/bans/ban-1/lift')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lever le bannissement' }));
    await waitFor(() => expect(api.calls('POST /api/bans/ban-1/lift')).toHaveLength(1));
  });

  it('bannit un compte pour 24 h (durée par défaut) sans motif', async () => {
    const api = mockApi({
      'GET /api/bans': { body: page([]) },
      'GET /api/bans/me': { body: { ban: null } },
      'GET /api/users': { body: { items: [awa], page: 1, pageSize: 10, total: 1 } },
      'POST /api/bans': { status: 201, body: { ban: makeBan() } },
    });
    renderRoute('/bannissements', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Bannir un utilisateur' }));
    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('textbox', { name: /Compte/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Awa Diallo/ }));
    const before = Date.now();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bannir' }));

    await waitFor(() => expect(api.calls('POST /api/bans')).toHaveLength(1));
    const body = api.calls('POST /api/bans')[0]?.body as { userId: string; endsAt: string; reason: string | null };
    expect(body.userId).toBe(awa.id);
    expect(body.reason).toBeNull();
    const delta = new Date(body.endsAt).getTime() - before;
    expect(delta).toBeGreaterThan(24 * 3_600_000 - 60_000);
    expect(delta).toBeLessThan(24 * 3_600_000 + 60_000);
  });

  it('envoie le motif nettoyé et la durée choisie (7 jours)', async () => {
    const api = mockApi({
      'GET /api/bans': { body: page([]) },
      'GET /api/bans/me': { body: { ban: null } },
      'GET /api/users': { body: { items: [awa], page: 1, pageSize: 10, total: 1 } },
      'POST /api/bans': { status: 201, body: { ban: makeBan() } },
    });
    renderRoute('/bannissements', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Bannir un utilisateur' }));
    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('textbox', { name: /Compte/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Awa Diallo/ }));
    await userEvent.click(within(dialog).getByRole('textbox', { name: /Durée/ }));
    await userEvent.click(await screen.findByRole('option', { name: '7 jours' }));
    await userEvent.type(within(dialog).getByLabelText(/Motif/), '  Spam  ');
    const before = Date.now();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bannir' }));

    await waitFor(() => expect(api.calls('POST /api/bans')).toHaveLength(1));
    const body = api.calls('POST /api/bans')[0]?.body as { endsAt: string; reason: string };
    expect(body.reason).toBe('Spam');
    expect(new Date(body.endsAt).getTime() - before).toBeGreaterThan(7 * 24 * 3_600_000 - 60_000);
  });

  it('refuse de soumettre sans compte choisi, et sans date de fin en mode personnalisé', async () => {
    const api = mockApi({ 'GET /api/bans': { body: page([]) }, 'GET /api/bans/me': { body: { ban: null } }, 'GET /api/users': { body: { items: [awa], page: 1, pageSize: 10, total: 1 } } });
    renderRoute('/bannissements', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Bannir un utilisateur' }));
    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Bannir' }));
    expect(await within(dialog).findByText('Choisissez le compte à bannir.')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('textbox', { name: /Compte/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Awa Diallo/ }));
    await userEvent.click(within(dialog).getByRole('textbox', { name: /Durée/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Date personnalisée' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bannir' }));
    expect(await within(dialog).findByText('La date de fin est obligatoire.')).toBeInTheDocument();
    expect(api.calls('POST /api/bans')).toHaveLength(0);
  });

  it('déjà banni (409) : le message de l\'API est affiché dans la fenêtre', async () => {
    mockApi({
      'GET /api/bans': { body: page([]) },
      'GET /api/bans/me': { body: { ban: null } },
      'GET /api/users': { body: { items: [awa], page: 1, pageSize: 10, total: 1 } },
      'POST /api/bans': { status: 409, body: { code: 'ALREADY_BANNED', message: 'Cet utilisateur est déjà banni.' } },
    });
    renderRoute('/bannissements', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Bannir un utilisateur' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('textbox', { name: /Compte/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Awa Diallo/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bannir' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('déjà banni');
  });

  it("l'administration n'a pas accès à la page et n'appelle pas la liste des bannissements", async () => {
    const api = mockApi({ 'GET /api/bans/me': { body: { ban: null } } });
    renderRoute('/bannissements', makeSessionUser(['ADMINISTRATION']));
    expect(await screen.findByRole('heading', { name: 'Accès refusé' })).toBeInTheDocument();
    expect(api.calls('GET /api/bans')).toHaveLength(0);
  });
});

describe('bandeau de bannissement (RG32)', () => {
  it("un utilisateur banni voit la date de fin et le motif sur toutes les pages", async () => {
    mockApi({
      'GET /api/bans/me': { body: { ban: { kind: 'AUTO', reason: '3 messages rejetés en 24 h.', startsAt: '2026-11-25T08:00:00.000Z', endsAt: '2026-11-26T08:00:00.000Z' } } },
      'GET /api/health': { body: { status: 'ok', checks: { database: 'up', redis: 'up' } } },
    });
    renderRoute('/', makeSessionUser(['ELEVE']));
    const banner = (await screen.findByText('Envoi de messages suspendu')).closest('[role="alert"]') as HTMLElement;
    expect(banner).toHaveTextContent('Envoi de messages suspendu');
    expect(banner).toHaveTextContent('automatique');
    expect(banner).toHaveTextContent('3 messages rejetés en 24 h.');
    expect(banner).toHaveTextContent('lire, ranger et supprimer');
  });

  it("aucun bandeau sans bannissement, ni quand le chargement échoue", async () => {
    mockApi({ 'GET /api/bans/me': { body: { ban: null } } });
    const { unmount } = renderRoute('/', makeSessionUser(['ELEVE']));
    await screen.findByRole('heading', { level: 2 });
    expect(screen.queryByText('Envoi de messages suspendu')).not.toBeInTheDocument();
    unmount();

    mockApi({ 'GET /api/bans/me': { status: 500, body: { code: 'INTERNAL_ERROR', message: 'Erreur' } } });
    renderRoute('/', makeSessionUser(['ELEVE']));
    await screen.findByRole('heading', { level: 2 });
    expect(screen.queryByText('Envoi de messages suspendu')).not.toBeInTheDocument();
  });
});

describe('carte « Bannissement » de la fiche compte', () => {
  const target = makeUserDto({ firstName: 'Awa', lastName: 'Diallo', email: 'awa2@test.local' });
  const route = `/comptes/${target.id}`;

  it("ADMIN : voit le ban en cours et peut le lever ; l'administration ne voit pas la carte", async () => {
    const ban = makeBan({ user: { id: target.id, email: target.email, firstName: 'Awa', lastName: 'Diallo' } });
    const api = mockApi({
      [`GET /api/users/${target.id}`]: { body: { user: target } },
      'GET /api/tags': { body: { tags: [] } },
      'GET /api/bans': { body: page([ban]) },
      'GET /api/bans/me': { body: { ban: null } },
    });
    renderRoute(route, makeSessionUser(['ADMIN']));
    expect(await screen.findByText(/Banni jusqu'au/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lever le bannissement' })).toBeInTheDocument();
    expect(api.calls('GET /api/bans')[0]?.url.searchParams.get('userId')).toBe(target.id);
  });

  it("ADMINISTRATION : pas de carte, aucun appel à la liste des bannissements", async () => {
    const api = mockApi({
      [`GET /api/users/${target.id}`]: { body: { user: target } },
      'GET /api/tags': { body: { tags: [] } },
      'GET /api/bans/me': { body: { ban: null } },
    });
    renderRoute(route, makeSessionUser(['ADMINISTRATION']));
    await screen.findByRole('heading', { name: 'Awa Diallo' });
    expect(screen.queryByRole('heading', { name: 'Bannissement' })).not.toBeInTheDocument();
    expect(api.calls('GET /api/bans')).toHaveLength(0);
  });

  it('ADMIN sans ban en cours : propose de bannir ce compte, verrouillé dans la fenêtre', async () => {
    mockApi({
      [`GET /api/users/${target.id}`]: { body: { user: target } },
      'GET /api/tags': { body: { tags: [] } },
      'GET /api/bans': { body: page([]) },
      'GET /api/bans/me': { body: { ban: null } },
      'GET /api/users': { body: { items: [], page: 1, pageSize: 10, total: 0 } },
    });
    renderRoute(route, makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Bannir ce compte' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: /Compte/ })).toBeDisabled();
  });
});
