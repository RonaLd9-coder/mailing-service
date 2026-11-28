import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { activateAccount, fetchInvitation, login, logout } from '../api/auth';
import { ApiError } from '../api/client';
import { sessionStore } from '../store/session';

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) => login(input.email, input.password),
    onSuccess: (session) => {
      queryClient.clear();
      sessionStore.setSession(session.user, session.accessToken);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logout,
    // Même si l'appel échoue (réseau), la session locale est fermée.
    onSettled: () => {
      sessionStore.clear();
      queryClient.clear();
    },
  });
}

/** Lit l'invitation pour préremplir la page d'activation. Pas de nouvelle tentative : 410 est définitif. */
export function useInvitation(token: string) {
  return useQuery({
    queryKey: ['invitation', token],
    queryFn: () => fetchInvitation(token),
    retry: (count, error) => !(error instanceof ApiError) && count < 2,
    staleTime: Infinity,
  });
}

export function useActivate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { token: string; password: string }) => activateAccount(input.token, input.password),
    onSuccess: (session) => {
      queryClient.clear();
      sessionStore.setSession(session.user, session.accessToken);
    },
  });
}
