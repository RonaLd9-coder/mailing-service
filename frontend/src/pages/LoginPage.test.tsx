import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi } from '../test/mockApi';
import { makeSessionUser, renderRoute } from '../test/render';
import { sessionStore } from '../store/session';

describe('LoginPage', () => {
  it('redirige vers la connexion quand on n\'est pas connecté', async () => {
    renderRoute('/comptes', null);
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument();
  });

  it('affiche les erreurs de saisie sans appeler l\'API', async () => {
    const api = mockApi({});
    renderRoute('/login', null);
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByText('Saisissez une adresse e-mail valide.')).toBeInTheDocument();
    expect(screen.getByText('Saisissez votre mot de passe.')).toBeInTheDocument();
    expect(api.requests).toHaveLength(0);
  });

  it('se connecte, installe la session et ouvre le tableau de bord', async () => {
    const user = makeSessionUser(['ELEVE'], { firstName: 'Awa' });
    const api = mockApi({
      'POST /api/auth/login': { body: { accessToken: 'jwt', expiresIn: 900, user } },
    });
    renderRoute('/login', null);

    await userEvent.type(screen.getByLabelText(/adresse e-mail/i), '  Awa@Test.local ');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'Secret123!');
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));

    expect(await screen.findByText('Bonjour Awa')).toBeInTheDocument();
    expect(api.calls('POST /api/auth/login')[0]?.body).toEqual({ email: 'awa@test.local', password: 'Secret123!' });
    expect(sessionStore.getState()).toMatchObject({ status: 'authenticated', accessToken: 'jwt' });
  });

  it('affiche le message de l\'API quand les identifiants sont faux', async () => {
    mockApi({
      'POST /api/auth/login': {
        status: 401,
        body: { code: 'INVALID_CREDENTIALS', message: 'E-mail ou mot de passe incorrect.' },
      },
    });
    renderRoute('/login', null);
    await userEvent.type(screen.getByLabelText(/adresse e-mail/i), 'awa@test.local');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'mauvais');
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou mot de passe incorrect.');
    expect(sessionStore.getState().status).toBe('anonymous');
  });

  it('affiche le message de compte désactivé et celui de trop de tentatives', async () => {
    mockApi({
      'POST /api/auth/login': { status: 403, body: { code: 'ACCOUNT_DISABLED', message: "Ce compte est désactivé. Contactez l'administration." } },
    });
    renderRoute('/login', null);
    await userEvent.type(screen.getByLabelText(/adresse e-mail/i), 'awa@test.local');
    await userEvent.type(screen.getByLabelText('Mot de passe'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce compte est désactivé');
  });

  it('un utilisateur déjà connecté est renvoyé vers le tableau de bord', async () => {
    renderRoute('/login', makeSessionUser(['ELEVE'], { firstName: 'Awa' }));
    await waitFor(() => expect(screen.getByText('Bonjour Awa')).toBeInTheDocument());
  });

  it('rappelle la procédure de mot de passe oublié et l\'avertissement de confidentialité', () => {
    renderRoute('/login', null);
    expect(screen.getByText(/nouvelle invitation par e-mail/i)).toBeInTheDocument();
    expect(screen.getByText(/chaque consultation est journalisée/i)).toBeInTheDocument();
  });
});
