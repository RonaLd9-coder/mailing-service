import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { sessionStore } from '../../store/session';
import { mockApi } from '../../test/mockApi';
import { makeSessionUser, renderRoute } from '../../test/render';

describe('mise en page par rôle', () => {
  it('ADMIN : la barre latérale propose Comptes et Étiquettes', async () => {
    mockApi({ 'GET /api/health': { body: { status: 'ok', checks: { database: 'up', redis: 'up' }, uptimeSeconds: 1, timestamp: '' } } });
    renderRoute('/', makeSessionUser(['ADMIN']));
    const nav = await screen.findByRole('navigation', { name: 'Navigation principale' });
    expect(within(nav).getByText('Comptes')).toBeInTheDocument();
    expect(within(nav).getByText('Étiquettes')).toBeInTheDocument();
    expect(await screen.findByText('Base de données')).toBeInTheDocument();
  });

  it('ELEVE : aucune fonction d\'administration n\'est affichée, ni sur le tableau de bord', async () => {
    renderRoute('/', makeSessionUser(['ELEVE']));
    const nav = await screen.findByRole('navigation', { name: 'Navigation principale' });
    expect(within(nav).queryByText('Comptes')).not.toBeInTheDocument();
    expect(within(nav).queryByText('Étiquettes')).not.toBeInTheDocument();
    expect(screen.queryByText('État du système')).not.toBeInTheDocument();
    expect(screen.getByText('Messagerie à venir')).toBeInTheDocument();
  });

  it('l\'URL d\'une page interdite affiche « Accès refusé » (le backend refuse aussi)', async () => {
    renderRoute('/comptes', makeSessionUser(['ELEVE']));
    expect(await screen.findByRole('heading', { name: 'Accès refusé' })).toBeInTheDocument();
    renderRoute('/etiquettes', makeSessionUser(['ADMINISTRATION']));
    expect((await screen.findAllByRole('heading', { name: 'Accès refusé' })).length).toBeGreaterThan(0);
  });

  it('une adresse inconnue affiche la page 404 dans la mise en page', async () => {
    renderRoute('/nimporte-quoi', makeSessionUser(['ELEVE']));
    expect(await screen.findByText('Cette page n\'existe pas.')).toBeInTheDocument();
  });

  it('se déconnecter ferme la session et ramène à la connexion', async () => {
    const api = mockApi({ 'POST /api/auth/logout': { status: 204 } });
    renderRoute('/', makeSessionUser(['ELEVE'], { firstName: 'Awa' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Menu du compte' }));
    await userEvent.click(await screen.findByText('Se déconnecter'));
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument();
    expect(api.calls('POST /api/auth/logout')).toHaveLength(1);
    expect(sessionStore.getState().status).toBe('anonymous');
  });
});
