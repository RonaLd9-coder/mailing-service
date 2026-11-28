import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { sessionStore } from '../store/session';
import { mockApi } from '../test/mockApi';
import { makeSessionUser, renderRoute } from '../test/render';

const invitation = { email: 'awa@test.local', firstName: 'Awa', lastName: 'Diallo' };

describe('ActivatePage', () => {
  it('affiche l\'identité de l\'invitation et active le compte', async () => {
    const user = makeSessionUser(['ELEVE'], { firstName: 'Awa' });
    const api = mockApi({
      'GET /api/auth/invitations/tok123': { body: { invitation } },
      'POST /api/auth/activate': { body: { accessToken: 'jwt', expiresIn: 900, user } },
    });
    renderRoute('/activate/tok123', null);

    expect(await screen.findByRole('heading', { name: 'Bienvenue, Awa' })).toBeInTheDocument();
    expect(screen.getByLabelText('Adresse e-mail')).toHaveValue('awa@test.local');
    expect(screen.getByLabelText('Adresse e-mail')).toHaveAttribute('readonly');

    await userEvent.type(screen.getByLabelText('Mot de passe'), 'MonMotDePasse2026');
    await userEvent.type(screen.getByLabelText('Confirmer le mot de passe'), 'MonMotDePasse2026');
    await userEvent.click(screen.getByRole('button', { name: 'Activer mon compte' }));

    expect(await screen.findByText('Bonjour Awa')).toBeInTheDocument();
    expect(api.calls('POST /api/auth/activate')[0]?.body).toEqual({ token: 'tok123', password: 'MonMotDePasse2026' });
    expect(sessionStore.getState().status).toBe('authenticated');
  });

  it('refuse un mot de passe trop court ou différent de sa confirmation, sans appeler l\'API', async () => {
    const api = mockApi({ 'GET /api/auth/invitations/tok': { body: { invitation } } });
    renderRoute('/activate/tok', null);
    await screen.findByRole('heading', { name: 'Bienvenue, Awa' });

    await userEvent.type(screen.getByLabelText('Mot de passe'), 'court');
    await userEvent.type(screen.getByLabelText('Confirmer le mot de passe'), 'autre');
    await userEvent.click(screen.getByRole('button', { name: 'Activer mon compte' }));

    expect(await screen.findByText('Le mot de passe doit contenir au moins 10 caractères.')).toBeInTheDocument();
    expect(screen.getByText('Les deux mots de passe ne correspondent pas.')).toBeInTheDocument();
    expect(api.calls('POST /api/auth/activate')).toHaveLength(0);
  });

  it('refuse un mot de passe identique à l\'adresse e-mail', async () => {
    mockApi({ 'GET /api/auth/invitations/tok': { body: { invitation: { ...invitation, email: 'awa-diallo@test.local' } } } });
    renderRoute('/activate/tok', null);
    await screen.findByRole('heading', { name: 'Bienvenue, Awa' });
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'awa-diallo@test.local');
    await userEvent.type(screen.getByLabelText('Confirmer le mot de passe'), 'awa-diallo@test.local');
    await userEvent.click(screen.getByRole('button', { name: 'Activer mon compte' }));
    expect(await screen.findByText(/identique à votre adresse e-mail/i)).toBeInTheDocument();
  });

  it('lien invalide ou expiré (410) : message clair et retour à la connexion', async () => {
    mockApi({
      'GET /api/auth/invitations/vieux': {
        status: 410,
        body: { code: 'INVITATION_INVALID', message: 'Cette invitation est invalide ou a expiré.' },
      },
    });
    renderRoute('/activate/vieux', null);
    expect(await screen.findByRole('alert')).toHaveTextContent('invalide ou a expiré');
    expect(screen.getByRole('button', { name: 'Aller à la connexion' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Mot de passe')).not.toBeInTheDocument();
  });

  it('si le lien est utilisé entre-temps, l\'activation affiche l\'erreur de l\'API', async () => {
    mockApi({
      'GET /api/auth/invitations/tok': { body: { invitation } },
      'POST /api/auth/activate': { status: 410, body: { code: 'INVITATION_INVALID', message: 'x' } },
    });
    renderRoute('/activate/tok', null);
    await screen.findByRole('heading', { name: 'Bienvenue, Awa' });
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'MonMotDePasse2026');
    await userEvent.type(screen.getByLabelText('Confirmer le mot de passe'), 'MonMotDePasse2026');
    await userEvent.click(screen.getByRole('button', { name: 'Activer mon compte' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("n'est plus valable");
  });
});
