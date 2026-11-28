import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { RoleCode, SessionUser, UserDto } from '../api/types';
import { AppRouter } from '../routes/AppRouter';
import { sessionStore } from '../store/session';
import { theme } from '../theme/theme';

export function makeSessionUser(roles: RoleCode[], overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: '00000000-0000-4000-8000-0000000000aa',
    email: 'me@test.local',
    firstName: 'Moi',
    lastName: 'Même',
    roles,
    ...overrides,
  };
}

let counter = 0;
export function makeUserDto(overrides: Partial<UserDto> = {}): UserDto {
  counter += 1;
  return {
    id: `10000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    email: `user${counter}@test.local`,
    firstName: 'Awa',
    lastName: 'Diallo',
    status: 'ACTIVE',
    roles: ['ELEVE'],
    tags: [],
    emailVerifiedAt: '2026-11-01T08:00:00.000Z',
    lastLoginAt: null,
    createdAt: '2026-11-01T08:00:00.000Z',
    ...overrides,
  };
}

export function newQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
}

/** Rend l'application complète (routes, thème, requêtes, modales) à l'adresse donnée, avec une session simulée. */
export function renderRoute(route: string, user: SessionUser | null): RenderResult {
  if (user) {
    sessionStore.setSession(user, 'test-token');
  } else {
    sessionStore.clear();
  }
  return render(
    <MantineProvider theme={theme} env="test">
      <Notifications />
      <ModalsProvider>
        <QueryClientProvider client={newQueryClient()}>
          <MemoryRouter initialEntries={[route]}>
            <AppRouter />
          </MemoryRouter>
        </QueryClientProvider>
      </ModalsProvider>
    </MantineProvider>,
  );
}
