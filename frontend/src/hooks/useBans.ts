import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createBan, getMyBan, liftBan, listBans, type CreateBanInput, type ListBansParams } from '../api/bans';

export const banKeys = {
  all: ['bans'] as const,
  list: (params: ListBansParams) => ['bans', 'list', params] as const,
  mine: ['bans', 'me'] as const,
};

export function useBans(params: ListBansParams, enabled = true) {
  return useQuery({
    queryKey: banKeys.list(params),
    queryFn: () => listBans(params),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Sanction en cours de l'utilisateur connecté. Une erreur réseau ne doit jamais bloquer l'interface : on n'affiche simplement rien. */
export function useMyBan() {
  return useQuery({
    queryKey: banKeys.mine,
    queryFn: getMyBan,
    staleTime: 60_000,
    retry: false,
  });
}

export function useCreateBan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBanInput) => createBan(input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: banKeys.all }),
  });
}

export function useLiftBan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => liftBan(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: banKeys.all }),
  });
}
