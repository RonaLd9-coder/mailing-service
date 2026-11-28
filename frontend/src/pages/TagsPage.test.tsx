import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { TagDto } from '../api/types';
import { mockApi } from '../test/mockApi';
import { makeSessionUser, renderRoute } from '../test/render';

const asr: TagDto = { id: 'tag-1', name: 'Filière ASR', description: 'Réseaux', roleCode: 'ELEVE', memberCount: 12, createdAt: '2026-11-01T00:00:00.000Z' };

describe('TagsPage', () => {
  it('regroupe les étiquettes par rôle avec le nombre de membres', async () => {
    mockApi({ 'GET /api/tags': { body: { tags: [asr] } } });
    renderRoute('/etiquettes', makeSessionUser(['ADMIN']));

    expect(await screen.findByText('Filière ASR')).toBeInTheDocument();
    expect(screen.getByText('Réseaux')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getAllByText('Aucune étiquette pour ce rôle.')).toHaveLength(3);
  });

  it('crée une étiquette (rôle, nom, description)', async () => {
    const api = mockApi({
      'GET /api/tags': { body: { tags: [] } },
      'POST /api/tags': { status: 201, body: { tag: asr } },
    });
    renderRoute('/etiquettes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Nouvelle étiquette' }));
    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('button', { name: "Créer l'étiquette" }));
    expect(await within(dialog).findByText('Choisissez un rôle.')).toBeInTheDocument();
    expect(api.calls('POST /api/tags')).toHaveLength(0);

    await userEvent.click(within(dialog).getByRole('textbox', { name: /Rôle/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Élève' }));
    await userEvent.type(within(dialog).getByLabelText(/Nom/), '  Filière ASR ');
    await userEvent.type(within(dialog).getByLabelText(/Description/), 'Réseaux');
    await userEvent.click(within(dialog).getByRole('button', { name: "Créer l'étiquette" }));

    await waitFor(() =>
      expect(api.calls('POST /api/tags')[0]?.body).toEqual({ name: 'Filière ASR', description: 'Réseaux', roleCode: 'ELEVE' }),
    );
  });

  it('doublon (409) : le message de l\'API est affiché dans la fenêtre', async () => {
    mockApi({
      'GET /api/tags': { body: { tags: [] } },
      'POST /api/tags': { status: 409, body: { code: 'TAG_EXISTS', message: 'Cette étiquette existe déjà pour ce rôle.' } },
    });
    renderRoute('/etiquettes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Nouvelle étiquette' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('textbox', { name: /Rôle/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Élève' }));
    await userEvent.type(within(dialog).getByLabelText(/Nom/), 'Filière ASR');
    await userEvent.click(within(dialog).getByRole('button', { name: "Créer l'étiquette" }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('existe déjà');
  });

  it('modification : le rôle est verrouillé', async () => {
    const api = mockApi({
      'GET /api/tags': { body: { tags: [asr] } },
      'PATCH /api/tags/tag-1': { body: { tag: { ...asr, name: 'ASR' } } },
    });
    renderRoute('/etiquettes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Modifier Filière ASR' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: /Rôle/ })).toBeDisabled();
    const name = within(dialog).getByLabelText(/Nom/);
    await userEvent.clear(name);
    await userEvent.type(name, 'ASR');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(api.calls('PATCH /api/tags/tag-1')[0]?.body).toEqual({ name: 'ASR', description: 'Réseaux' }));
  });

  it('suppression : confirmation obligatoire', async () => {
    const api = mockApi({
      'GET /api/tags': { body: { tags: [asr] } },
      'DELETE /api/tags/tag-1': { body: { removedMemberships: 12 } },
    });
    renderRoute('/etiquettes', makeSessionUser(['ADMIN']));
    await userEvent.click(await screen.findByRole('button', { name: 'Supprimer Filière ASR' }));
    const dialog = await screen.findByRole('dialog');
    expect(api.calls('DELETE /api/tags/tag-1')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(api.calls('DELETE /api/tags/tag-1')).toHaveLength(1));
  });

  it('l\'administration n\'a pas accès à la gestion des étiquettes', async () => {
    const api = mockApi({});
    renderRoute('/etiquettes', makeSessionUser(['ADMINISTRATION']));
    expect(await screen.findByRole('heading', { name: 'Accès refusé' })).toBeInTheDocument();
    expect(api.calls('GET /api/tags')).toHaveLength(0);
  });
});
