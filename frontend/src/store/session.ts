import type { SessionUser } from '../api/types';

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

export interface SessionState {
  status: SessionStatus;
  user: SessionUser | null;
  accessToken: string | null;
}

/**
 * Session en mémoire (jamais dans localStorage) : le jeton d'accès disparaît à la fermeture de l'onglet
 * et se reconstruit au chargement grâce au cookie de rafraîchissement httpOnly.
 */
let state: SessionState = { status: 'loading', user: null, accessToken: null };
const listeners = new Set<() => void>();

function publish(next: SessionState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

export const sessionStore = {
  getState: (): SessionState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  setSession(user: SessionUser, accessToken: string): void {
    publish({ status: 'authenticated', user, accessToken });
  },
  clear(): void {
    publish({ status: 'anonymous', user: null, accessToken: null });
  },
  /** Réservé aux tests. */
  reset(): void {
    publish({ status: 'loading', user: null, accessToken: null });
  },
};
