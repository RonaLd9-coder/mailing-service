import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addUserRole,
  addUserTag,
  createUser,
  disableUser,
  enableUser,
  getUser,
  importUsers,
  listUsers,
  removeUserRole,
  removeUserTag,
  sendInvitation,
  updateUser,
  type CreateUserInput,
  type ImportOptions,
  type ListUsersParams,
} from '../api/users';
import type { RoleCode, UserDto } from '../api/types';

export const userKeys = {
  lists: ['users', 'list'] as const,
  list: (params: ListUsersParams) => ['users', 'list', params] as const,
  detail: (id: string) => ['users', 'detail', id] as const,
};

export function useUsers(params: ListUsersParams) {
  return useQuery({
    queryKey: userKeys.list(params),
    queryFn: () => listUsers(params),
    placeholderData: keepPreviousData,
  });
}

export function useUser(id: string) {
  return useQuery({ queryKey: userKeys.detail(id), queryFn: () => getUser(id) });
}

/** Après une modification : le compte à jour remplace la version en cache et les listes sont rechargées. */
function useRefreshUser() {
  const queryClient = useQueryClient();
  return (user: UserDto) => {
    queryClient.setQueryData(userKeys.detail(user.id), user);
    void queryClient.invalidateQueries({ queryKey: userKeys.lists });
    // Les compteurs de membres des étiquettes changent avec les attributions.
    void queryClient.invalidateQueries({ queryKey: ['tags'] });
  };
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateUserInput) => createUser(input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: userKeys.lists }),
  });
}

export function useImportUsers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (options: ImportOptions) => importUsers(options),
    onSuccess: (result) => {
      if (!result.dryRun) {
        void queryClient.invalidateQueries({ queryKey: userKeys.lists });
      }
    },
  });
}

export function useUpdateUser(id: string) {
  const refresh = useRefreshUser();
  return useMutation({
    mutationFn: (changes: { email?: string; firstName?: string; lastName?: string }) => updateUser(id, changes),
    onSuccess: (result) => refresh(result.user),
  });
}

export function useDisableUser(id: string) {
  const refresh = useRefreshUser();
  return useMutation({ mutationFn: () => disableUser(id), onSuccess: refresh });
}

export function useEnableUser(id: string) {
  const refresh = useRefreshUser();
  return useMutation({ mutationFn: () => enableUser(id), onSuccess: refresh });
}

export function useSendInvitation(id: string) {
  return useMutation({ mutationFn: () => sendInvitation(id) });
}

export function useAddRole(id: string) {
  const refresh = useRefreshUser();
  return useMutation({ mutationFn: (role: RoleCode) => addUserRole(id, role), onSuccess: refresh });
}

export function useRemoveRole(id: string) {
  const refresh = useRefreshUser();
  return useMutation({ mutationFn: (role: RoleCode) => removeUserRole(id, role), onSuccess: refresh });
}

export function useAddUserTag(id: string) {
  const refresh = useRefreshUser();
  return useMutation({ mutationFn: (tagId: string) => addUserTag(id, tagId), onSuccess: refresh });
}

export function useRemoveUserTag(id: string) {
  const refresh = useRefreshUser();
  return useMutation({ mutationFn: (tagId: string) => removeUserTag(id, tagId), onSuccess: refresh });
}
