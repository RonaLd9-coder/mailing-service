import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ImportResult, UserDto } from '../api/types';
import { mockApi } from '../test/mockApi';
import { makeSessionUser, makeUserDto, renderRoute } from '../test/render';

function fileInput(dialog: HTMLElement): HTMLInputElement {
  const input = dialog.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('Champ fichier introuvable');
  return input;
}

function listReply(items: UserDto[], total = items.length) {
  return { body: { items, page: 1, pageSize: 20, total } };
}

const awa = makeUserDto({ firstName: 'Awa', lastName: 'Diallo', email: 'awa@test.local', roles: ['ELEVE'], tags: [{ id: 't1', name: 'Filière ASR', roleCode: 'ELEVE' }] });
const prof = makeUserDto({ firstName: 'Moussa', lastName: 'Ba', email: 'moussa@test.local', roles: ['PROFESSEUR'], status: 'INVITED' });

describe('UsersPage', () => {
  it('liste les comptes avec rôles, étiquettes et statut', async () => {
    mockApi({ 'GET /api/users': listReply([awa, prof]) });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));

    expect(await screen.findByRole('link', { name: 'Awa Diallo' })).toHaveAttribute('href', `/comptes/${awa.id}`);
    expect(screen.getByText('awa@test.local')).toBeInTheDocument();
    expect(screen.getByText('Filière ASR')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Moussa Ba/ })).getByText('Invité')).toBeInTheDocument();
    expect(screen.getByText('2 compte(s)')).toBeInTheDocument();
  });

  it('état vide et erreur de chargement avec bouton Réessayer', async () => {
    mockApi({ 'GET /api/users': listReply([]) });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    expect(await screen.findByText('Aucun compte ne correspond à votre recherche.')).toBeInTheDocument();
  });

  it('affiche l\'erreur de l\'API quand le chargement échoue', async () => {
    mockApi({ 'GET /api/users': { status: 500, body: { code: 'INTERNAL_ERROR', message: 'Une erreur interne est survenue.' } } });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    expect(await screen.findByRole('alert')).toHaveTextContent('Une erreur interne est survenue.');
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });

  it('la recherche et les filtres sont envoyés à l\'API', async () => {
    const api = mockApi({ 'GET /api/users': listReply([awa]) });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    await screen.findByRole('link', { name: 'Awa Diallo' });

    await userEvent.type(screen.getByLabelText('Rechercher'), 'diallo');
    await waitFor(() => expect(api.calls('GET /api/users').some((r) => r.url.searchParams.get('q') === 'diallo')).toBe(true));

    await userEvent.click(screen.getByRole('textbox', { name: 'Statut' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Désactivé' }));
    await waitFor(() => expect(api.calls('GET /api/users').some((r) => r.url.searchParams.get('status') === 'DISABLED')).toBe(true));
  });

  it('pagination : affiche les pages quand il y a plus de 20 comptes', async () => {
    const api = mockApi({
      'GET /api/users': (request) =>
        request.url.searchParams.get('page') === '2' ? listReply([prof], 41) : listReply([awa], 41),
    });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    await screen.findByRole('link', { name: 'Awa Diallo' });
    await userEvent.click(screen.getByRole('button', { name: '2' }));
    expect(await screen.findByRole('link', { name: 'Moussa Ba' })).toBeInTheDocument();
    expect(api.calls('GET /api/users').some((r) => r.url.searchParams.get('page') === '2')).toBe(true);
  });

  it('crée un compte : l\'ADMIN peut choisir tous les rôles', async () => {
    const api = mockApi({
      'GET /api/users': listReply([]),
      'POST /api/users': (request) => ({
        status: 201,
        body: { user: makeUserDto({ email: (request.body as { email: string }).email }), invitationQueued: true },
      }),
    });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Créer un compte' }));

    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/adresse e-mail/i), 'Nouveau@Test.local');
    await userEvent.type(within(dialog).getByLabelText(/prénom/i), 'Awa');
    await userEvent.type(within(dialog).getByLabelText(/^nom/i), 'Diallo');
    await userEvent.click(within(dialog).getByPlaceholderText('Choisir un ou plusieurs rôles'));
    expect(await screen.findByRole('option', { name: 'Administrateur du service' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'Professeur' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Créer le compte' }));

    expect(await screen.findByText(/Une invitation a été envoyée à nouveau@test.local/)).toBeInTheDocument();
    expect(api.calls('POST /api/users')[0]?.body).toEqual({
      email: 'nouveau@test.local',
      firstName: 'Awa',
      lastName: 'Diallo',
      roles: ['PROFESSEUR'],
      sendInvitation: true,
    });
  });

  it('l\'ADMINISTRATION ne peut choisir que Élève et Professeur', async () => {
    mockApi({ 'GET /api/users': listReply([]) });
    renderRoute('/comptes', makeSessionUser(['ADMINISTRATION']));
    await userEvent.click(await screen.findByRole('button', { name: 'Créer un compte' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByPlaceholderText('Choisir un ou plusieurs rôles'));
    const options = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(options).toEqual(['Élève', 'Professeur']);
  });

  it('valide le formulaire avant envoi et affiche les erreurs de l\'API sous les champs', async () => {
    const api = mockApi({
      'GET /api/users': listReply([]),
      'POST /api/users': {
        status: 409,
        body: { code: 'EMAIL_TAKEN', message: 'Un compte existe déjà avec cette adresse e-mail.', details: null },
      },
    });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Créer un compte' }));
    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Créer le compte' }));
    expect(await within(dialog).findByText('Saisissez une adresse e-mail valide.')).toBeInTheDocument();
    expect(within(dialog).getByText('Choisissez au moins un rôle.')).toBeInTheDocument();
    expect(api.calls('POST /api/users')).toHaveLength(0);

    await userEvent.type(within(dialog).getByLabelText(/adresse e-mail/i), 'pris@test.local');
    await userEvent.type(within(dialog).getByLabelText(/prénom/i), 'A');
    await userEvent.type(within(dialog).getByLabelText(/^nom/i), 'B');
    await userEvent.click(within(dialog).getByPlaceholderText('Choisir un ou plusieurs rôles'));
    await userEvent.click(await screen.findByRole('option', { name: 'Élève' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Créer le compte' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('existe déjà');
  });
});

describe('Import CSV', () => {
  const dryRun: ImportResult = {
    dryRun: true,
    totalRows: 3,
    validRows: 2,
    createdCount: 0,
    invitationsQueued: 0,
    invitationsFailed: 0,
    errors: [{ line: 4, email: 'mauvais', message: 'Adresse e-mail invalide.' }],
  };
  const real: ImportResult = { ...dryRun, dryRun: false, createdCount: 2, invitationsQueued: 2 };

  it('vérifie le fichier (rien n\'est créé), montre les lignes ignorées, puis importe après confirmation', async () => {
    const api = mockApi({
      'GET /api/users': listReply([]),
      'POST /api/users/import': (request) => ({ body: request.url.searchParams.get('dryRun') === 'true' ? dryRun : real }),
    });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Importer un CSV' }));
    const dialog = await screen.findByRole('dialog');

    expect(within(dialog).getByRole('button', { name: 'Vérifier le fichier' })).toBeDisabled();
    const file = new File(['email;prenom;nom;roles\n'], 'comptes.csv', { type: 'text/csv' });
    await userEvent.upload(fileInput(dialog), file);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Vérifier le fichier' }));

    const preview = await within(dialog).findByTestId('import-result');
    expect(preview).toHaveTextContent('2 ligne(s) valide(s) sur 3');
    expect(preview).toHaveTextContent('Adresse e-mail invalide.');
    expect(api.calls('POST /api/users/import')[0]?.url.searchParams.get('dryRun')).toBe('true');
    expect((api.calls('POST /api/users/import')[0]?.body as FormData).get('file')).toBeInstanceOf(File);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Importer 2 compte(s)' }));
    expect(await within(dialog).findByText('Import terminé')).toBeInTheDocument();
    expect(within(dialog).getByTestId('import-result')).toHaveTextContent('2 compte(s) créé(s) sur 3');
    expect(api.calls('POST /api/users/import')[1]?.url.searchParams.get('dryRun')).toBe('false');
    expect(api.calls('POST /api/users/import')[1]?.url.searchParams.get('sendInvitations')).toBe('true');
  });

  it('transmet le rôle par défaut et la case « envoyer les invitations »', async () => {
    const api = mockApi({ 'GET /api/users': listReply([]), 'POST /api/users/import': { body: dryRun } });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Importer un CSV' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.upload(fileInput(dialog), new File(['x'], 'a.csv'));
    await userEvent.click(within(dialog).getByRole('textbox', { name: 'Rôle par défaut' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Élève' }));
    await userEvent.click(within(dialog).getByLabelText(/envoyer les invitations/i));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Vérifier le fichier' }));

    await within(dialog).findByTestId('import-result');
    const params = api.calls('POST /api/users/import')[0]?.url.searchParams;
    expect(params?.get('defaultRole')).toBe('ELEVE');
    expect(params?.get('sendInvitations')).toBe('false');
  });

  it('affiche l\'erreur d\'un fichier inexploitable (422)', async () => {
    mockApi({
      'GET /api/users': listReply([]),
      'POST /api/users/import': { status: 422, body: { code: 'CSV_MISSING_COLUMNS', message: 'Colonnes manquantes : email.' } },
    });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Importer un CSV' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.upload(fileInput(dialog), new File(['x'], 'a.csv'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Vérifier le fichier' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Colonnes manquantes');
  });

  it('aucune ligne valide : l\'import est impossible', async () => {
    mockApi({ 'GET /api/users': listReply([]), 'POST /api/users/import': { body: { ...dryRun, validRows: 0 } } });
    renderRoute('/comptes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Importer un CSV' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.upload(fileInput(dialog), new File(['x'], 'a.csv'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Vérifier le fichier' }));
    expect(await within(dialog).findByRole('button', { name: 'Importer 0 compte(s)' })).toBeDisabled();
  });
});
