import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getGlobalQuotaPolicy, listQuotaPolicies, updateGlobalQuota, updateRoleQuota } from '../api/quotas';
import type { RoleCode } from '../api/types';

export const quotaKeys = {
  all: ['quotas'] as const,
  roles: ['quotas', 'roles'] as const,
  global: ['quotas', 'global'] as const,
};

export function useQuotaPolicies() {
  return useQuery({ queryKey: quotaKeys.roles, queryFn: listQuotaPolicies });
}

export function useGlobalQuotaPolicy() {
  return useQuery({ queryKey: quotaKeys.global, queryFn: getGlobalQuotaPolicy });
}

export function useUpdateRoleQuota() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ role, maxMessagesPerDay, maxRecipientsPerDay }: { role: RoleCode; maxMessagesPerDay: number; maxRecipientsPerDay: number }) =>
      updateRoleQuota(role, { maxMessagesPerDay, maxRecipientsPerDay }),
    onSuccess: () => { void client.invalidateQueries({ queryKey: quotaKeys.roles }); },
  });
}

export function useUpdateGlobalQuota() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: updateGlobalQuota,
    onSuccess: () => { void client.invalidateQueries({ queryKey: quotaKeys.global }); },
  });
}
