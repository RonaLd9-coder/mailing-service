import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createTag, deleteTag, listTags, updateTag } from '../api/tags';
import type { RoleCode } from '../api/types';

export const tagKeys = {
  all: ['tags'] as const,
  list: (role?: RoleCode) => ['tags', 'list', role ?? 'all'] as const,
};

export function useTags(role?: RoleCode) {
  return useQuery({ queryKey: tagKeys.list(role), queryFn: () => listTags(role) });
}

function useRefreshTags() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: tagKeys.all });
    // Les comptes affichent leurs étiquettes.
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  };
}

export function useCreateTag() {
  const refresh = useRefreshTags();
  return useMutation({ mutationFn: createTag, onSuccess: refresh });
}

export function useUpdateTag(id: string) {
  const refresh = useRefreshTags();
  return useMutation({
    mutationFn: (changes: { name?: string; description?: string | null }) => updateTag(id, changes),
    onSuccess: refresh,
  });
}

export function useDeleteTag() {
  const refresh = useRefreshTags();
  return useMutation({ mutationFn: (id: string) => deleteTag(id), onSuccess: refresh });
}
