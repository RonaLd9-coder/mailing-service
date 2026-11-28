import { apiRequest } from './client';
import type { BanDto, MyBan, Page } from './types';

export type BanListState = 'active' | 'history' | 'all';

export interface ListBansParams {
  state: BanListState;
  userId?: string;
  page: number;
  pageSize: number;
}

export function listBans(params: ListBansParams): Promise<Page<BanDto>> {
  const search = new URLSearchParams({ state: params.state, page: String(params.page), pageSize: String(params.pageSize) });
  if (params.userId) {
    search.set('userId', params.userId);
  }
  return apiRequest<Page<BanDto>>(`/bans?${search.toString()}`);
}

export interface CreateBanInput {
  userId: string;
  /** Date et heure ISO 8601 : la date de fin est obligatoire (RG31). */
  endsAt: string;
  reason?: string | null;
}

export async function createBan(input: CreateBanInput): Promise<BanDto> {
  return (await apiRequest<{ ban: BanDto }>('/bans', { method: 'POST', json: input })).ban;
}

export async function liftBan(id: string): Promise<BanDto> {
  return (await apiRequest<{ ban: BanDto }>(`/bans/${id}/lift`, { method: 'POST' })).ban;
}

export async function getMyBan(): Promise<MyBan | null> {
  return (await apiRequest<{ ban: MyBan | null }>('/bans/me')).ban;
}
