import { apiRequest } from './client';
export type FilterRuleKind = 'WORD' | 'REGEX';
export interface FilterRule { id: string; pattern: string; kind: FilterRuleKind; isActive: boolean; createdAt: string }
export function listFilterRules(): Promise<{ items: FilterRule[] }> { return apiRequest<{ items: FilterRule[] }>('/filter-rules'); }
export function createFilterRule(input: { pattern: string; kind: FilterRuleKind; isActive: boolean }): Promise<{ item: FilterRule }> { return apiRequest<{ item: FilterRule }>('/filter-rules', { method: 'POST', json: input }); }
export function updateFilterRule(id: string, input: { pattern?: string; kind?: FilterRuleKind; isActive?: boolean }): Promise<{ item: FilterRule }> { return apiRequest<{ item: FilterRule }>(`/filter-rules/${id}`, { method: 'PATCH', json: input }); }
export function deleteFilterRule(id: string): Promise<void> { return apiRequest<void>(`/filter-rules/${id}`, { method: 'DELETE' }); }
