import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../test/mockApi';
import { makeSessionUser, makeUserDto, renderRoute } from '../test/render';

const target = makeUserDto({
  firstName: 'Awa',
  lastName: 'Diallo',
  email: 'awa@test.local',
  roles: ['ELEVE', 'PROFESSEUR'],
  tags: [{ id: 'tag-1', name: 'Filière ASR', roleCode: 'ELEVE' }],
});
const path = `/api/users/${target.id}`;
const route = `/comptes/${target.id}`;

describe('UserDetailPage', () => {
  it('ADMIN : peut modifier le profil, les rôles et les étiquettes', async () => {
    mockApi({
      [`GET ${path}`]: { body: { user: target } },
      'GET /api/tags': { body: { tags: [] } },
    });
    renderRoute(route, makeSessionUser(['ADMIN']));

    expect(await screen.findByRole('heading', { name: 'Awa Diallo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retirer le rôle Élève' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Retirer l'étiquette Filière ASR" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Désactiver le compte' })).toBeInTheDocument();
  });

  it('ADMINISTRATION : voit les rôles et étiquettes mais ne peut pas les modifier', async () => {
    mockApi({ [`GET ${path}`]: { body: { user: target } }, 'GET /api/tags': { body: { tags: [] } } });
    renderRoute(route, makeSessionUser(['ADMINISTRATION']));

    await screen.findByRole('heading', { name: 'Awa Diallo' });
    expect(screen.getByText('Filière ASR')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Retirer le rôle/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Retirer l'étiquette/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Rôle à ajouter')).not.toBeInTheDocument();
  });

  it('un compte INVITED propose « Renvoyer l\'invitation » ; la confirmation est demandée avant l\'envoi', async () => {
    const invited = makeUserDto({ status: 'INVITED', roles: ['ELEVE'] });
    const api = mockApi({
      [`GET /api/users/${invited.id}`]: { body: { user: invited } },
      [`POST /api/users/${invited.id}/invitation`]: { body: { invitationExpiresAt: '2026-12-01T00:00:00.000Z' } },
    });
    renderRoute(`/comptes/${invited.id}`, makeSessionUser(['ADMINISTRATION']));

    await userEvent.click(await screen.findByRole('button', { name: "Renvoyer l'invitation" }));
    expect(api.calls(`POST /api/users/${invited.id}/invitation`)).toHaveLength(0);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    await waitFor(() => expect(api.calls(`POST /api/users/${invited.id}/invitation`)).toHaveLength(1));
  });

  it('désactivation : annuler ne fait rien, confirmer appelle l\'API', async () => {
    const api = mockApi({
      [`GET ${path}`]: { body: { user: target } },
      'GET /api/tags': { body: { tags: [] } },
      [`POST ${path}/disable`]: { body: { user: { ...target, status: 'DISABLED' } } },
    });
    renderRoute(route, makeSessionUser(['ADMIN']));

    await userEvent.click(await screen.findByRole('button', { name: 'Désactiver le compte' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Annuler' }));
    expect(api.calls(`POST ${path}/disable`)).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Désactiver le compte' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Désactiver' }));
    await waitFor(() => expect(api.calls(`POST ${path}/disable`)).toHaveLength(1));
  });

  it('un administrateur ne peut pas désactiver son propre compte', async () => {
    const me = makeSessionUser(['ADMIN']);
    const self = makeUserDto({ id: me.id, roles: ['ADMIN'], firstName: 'Moi', lastName: 'Même' });
    mockApi({ [`GET /api/users/${me.id}`]: { body: { user: self } }, 'GET /api/tags': { body: { tags: [] } } });
    renderRoute(`/comptes/${me.id}`, me);

    await screen.findByRole('heading', { name: 'Moi Même' });
    expect(screen.queryByRole('button', { name: 'Désactiver le compte' })).not.toBeInTheDocument();
  });

  it('un compte DISABLED propose la réactivation, sans renvoi d\'invitation', async () => {
    const disabled = makeUserDto({ status: 'DISABLED' });
    mockApi({ [`GET /api/users/${disabled.id}`]: { body: { user: disabled } } });
    renderRoute(`/comptes/${disabled.id}`, makeSessionUser(['ADMIN']));

    expect(await screen.findByRole('button', { name: 'Réactiver le compte' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /invitation/i })).not.toBeInTheDocument();
  });

  it('retrait d\'un rôle : confirmation puis appel DELETE', async () => {
    const api = mockApi({
      [`GET ${path}`]: { body: { user: target } },
      'GET /api/tags': { body: { tags: [] } },
      [`DELETE ${path}/roles/ELEVE`]: { body: { user: { ...target, roles: ['PROFESSEUR'], tags: [] } } },
    });
    renderRoute(route, makeSessionUser(['ADMIN']));

    await userEvent.click(await screen.findByRole('button', { name: 'Retirer le rôle Élève' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Les étiquettes liées à ce rôle seront aussi retirées');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Retirer le rôle' }));
    await waitFor(() => expect(api.calls(`DELETE ${path}/roles/ELEVE`)).toHaveLength(1));
  });

  it('ajout d\'un rôle : seuls les rôles que le compte n\'a pas sont proposés', async () => {
    const api = mockApi({
      [`GET ${path}`]: { body: { user: target } },
      'GET /api/tags': { body: { tags: [] } },
      [`POST ${path}/roles`]: { body: { user: { ...target, roles: [...target.roles, 'ADMINISTRATION'] } } },
    });
    renderRoute(route, makeSessionUser(['ADMIN']));

    await screen.findByRole('heading', { name: 'Awa Diallo' });
    await userEvent.click(screen.getByRole('textbox', { name: 'Rôle à ajouter' }));
    const options = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(options).toEqual(['Administrateur du service', 'Administration']);
    await userEvent.click(screen.getByRole('option', { name: 'Administration' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Ajouter' })[0]!);
    await waitFor(() => expect(api.calls(`POST ${path}/roles`)[0]?.body).toEqual({ role: 'ADMINISTRATION' }));
  });

  it('ajout d\'une étiquette : propose celles des rôles du compte', async () => {
    const api = mockApi({
      [`GET ${path}`]: { body: { user: target } },
      'GET /api/tags': {
        body: {
          tags: [
            { id: 'tag-1', name: 'Filière ASR', description: null, roleCode: 'ELEVE', memberCount: 1, createdAt: '2026-11-01T00:00:00.000Z' },
            { id: 'tag-2', name: 'Licence 3', description: null, roleCode: 'ELEVE', memberCount: 4, createdAt: '2026-11-01T00:00:00.000Z' },
            { id: 'tag-3', name: 'Département maths', description: null, roleCode: 'PROFESSEUR', memberCount: 2, createdAt: '2026-11-01T00:00:00.000Z' },
            { id: 'tag-4', name: 'Direction', description: null, roleCode: 'ADMINISTRATION', memberCount: 2, createdAt: '2026-11-01T00:00:00.000Z' },
          ],
        },
      },
      [`POST ${path}/tags`]: { body: { user: target } },
    });
    renderRoute(route, makeSessionUser(['ADMIN']));

    await screen.findByRole('heading', { name: 'Awa Diallo' });
    await userEvent.click(await screen.findByRole('textbox', { name: 'Étiquette à ajouter' }));
    const labels = (await screen.findAllByRole('option')).map((option) => option.textContent ?? '');
    expect(labels.some((label) => label.includes('Licence 3'))).toBe(true);
    expect(labels.some((label) => label.includes('Département maths'))).toBe(true);
    expect(labels.some((label) => label.includes('Direction'))).toBe(false);
    expect(labels.some((label) => label.includes('Filière ASR'))).toBe(false);
    await userEvent.click(screen.getByRole('option', { name: /Licence 3/ }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Ajouter' })[1]!);
    await waitFor(() => expect(api.calls(`POST ${path}/tags`)[0]?.body).toEqual({ tagId: 'tag-2' }));
  });

  it('modification du profil : seuls les champs changés sont envoyés', async () => {
    const api = mockApi({
      [`GET ${path}`]: { body: { user: target } },
      'GET /api/tags': { body: { tags: [] } },
      [`PATCH ${path}`]: { body: { user: { ...target, firstName: 'Awatif' }, invitationQueued: false } },
    });
    renderRoute(route, makeSessionUser(['ADMIN']));

    const save = await screen.findByRole('button', { name: 'Enregistrer' });
    expect(save).toBeDisabled();
    const first = screen.getByLabelText('Prénom');
    await userEvent.clear(first);
    await userEvent.type(first, 'Awatif');
    await userEvent.click(save);
    await waitFor(() => expect(api.calls(`PATCH ${path}`)[0]?.body).toEqual({ firstName: 'Awatif' }));
  });

  it('compte introuvable (404) et accès refusé (403)', async () => {
    mockApi({ [`GET ${path}`]: { status: 404, body: { code: 'NOT_FOUND', message: 'Utilisateur introuvable' } } });
    renderRoute(route, makeSessionUser(['ADMIN']));
    expect(await screen.findByText('Compte introuvable')).toBeInTheDocument();
  });

  it('accès refusé (403) : message dédié', async () => {
    mockApi({ [`GET ${path}`]: { status: 403, body: { code: 'FORBIDDEN', message: 'Interdit' } } });
    renderRoute(route, makeSessionUser(['ADMINISTRATION']));
    expect(await screen.findByText('Accès refusé')).toBeInTheDocument();
    expect(screen.getByText("Vous n'avez pas accès à ce compte.")).toBeInTheDocument();
  });

  it('un élève ne voit pas la page : accès refusé sans appel API', async () => {
    const api = mockApi({});
    renderRoute(route, makeSessionUser(['ELEVE']));
    expect(await screen.findByRole('heading', { name: 'Accès refusé' })).toBeInTheDocument();
    expect(api.calls(`GET ${path}`)).toHaveLength(0);
  });
});
