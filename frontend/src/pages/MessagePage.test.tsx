import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MessageThreadItem } from '../api/messages';
import { mockApi } from '../test/mockApi';
import { makeSessionUser, renderRoute } from '../test/render';

const base: MessageThreadItem = {
  id: 'm1',
  conversationId: 'c1',
  parentMessageId: null,
  subject: 'Réunion',
  bodyHtml: '<p>Bonjour</p>',
  bodyText: 'Bonjour',
  status: 'SENT',
  createdAt: '2026-11-24T08:00:00.000Z',
  updatedAt: '2026-11-24T08:00:00.000Z',
  sentAt: '2026-11-24T08:00:00.000Z',
  targets: null,
  recipients: [],
  attachments: [],
  sender: { id: 'u1', firstName: 'Moussa', lastName: 'Ba' },
  readAt: null,
  isStarred: false,
};

function open(recipients: MessageThreadItem['recipients']) {
  const message = { ...base, recipients };
  mockApi({ 'GET /api/messages/m1': { body: { message, thread: [message] } } });
  renderRoute('/messages/m1', makeSessionUser(['PROFESSEUR']));
}

describe('MessagePage : accusés de lecture', () => {
  it("montre à l'expéditeur qui a lu le message et qui ne l'a pas encore lu", async () => {
    open([
      { userId: 'u2', firstName: 'Awa', lastName: 'Diallo', type: 'TO', readAt: '2026-11-24T09:00:00.000Z' },
      { userId: 'u3', firstName: 'Ben', lastName: 'Camara', type: 'CC', readAt: null },
    ]);
    expect(await screen.findByText(/Awa Diallo/)).toBeInTheDocument();
    expect(screen.getByText(/Lu le/)).toBeInTheDocument();
    expect(screen.getByText('Pas encore lu')).toBeInTheDocument();
  });

  it("n'affiche aucun accusé de lecture quand l'API n'en renvoie pas (destinataire)", async () => {
    open([{ userId: 'u2', firstName: 'Awa', lastName: 'Diallo', type: 'TO' }]);
    expect(await screen.findByText(/Awa Diallo/)).toBeInTheDocument();
    expect(screen.queryByText(/Lu le/)).not.toBeInTheDocument();
    expect(screen.queryByText('Pas encore lu')).not.toBeInTheDocument();
  });
});
