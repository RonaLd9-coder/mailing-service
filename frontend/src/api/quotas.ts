import { apiRequest } from './client';
import type { RoleCode } from './types';

export interface QuotaPolicy {
  role: RoleCode;
  maxMessagesPerDay: number;
  maxRecipientsPerDay: number;
}

export interface GlobalQuotaPolicy {
  globalEmailCap: number;
  timezoneOffsetMinutes: number;
}

export function listQuotaPolicies(): Promise<{ items: QuotaPolicy[] }> {
  return apiRequest<{ items: QuotaPolicy[] }>('/quotas/roles');
}

export function getGlobalQuotaPolicy(): Promise<GlobalQuotaPolicy> {
  return apiRequest<GlobalQuotaPolicy>('/quotas/global');
}

export function updateRoleQuota(role: RoleCode, input: Omit<QuotaPolicy, 'role'>): Promise<unknown> {
  return apiRequest<unknown>(`/quotas/roles/${role}`,  { method: 'PUT', json: input });
}

export function updateGlobalQuota(input: GlobalQuotaPolicy): Promise<GlobalQuotaPolicy> {
  return apiRequest<GlobalQuotaPolicy>('/quotas/global', { method: 'PUT', json: input });
}
