import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFilterRule, deleteFilterRule, listFilterRules, updateFilterRule } from '../api/filterRules';
export const filterRuleKeys = { all: ['filter-rules'] as const };
export function useFilterRules() { return useQuery({ queryKey: filterRuleKeys.all, queryFn: listFilterRules }); }
function useRefresh() { const client = useQueryClient(); return () => { void client.invalidateQueries({ queryKey: filterRuleKeys.all }); }; }
export function useCreateFilterRule() { const refresh = useRefresh(); return useMutation({ mutationFn: createFilterRule, onSuccess: refresh }); }
export function useUpdateFilterRule(id: string) { const refresh = useRefresh(); return useMutation({ mutationFn: (input: { pattern?: string; kind?: 'WORD' | 'REGEX'; isActive?: boolean }) => updateFilterRule(id, input), onSuccess: refresh }); }
export function useDeleteFilterRule() { const refresh = useRefresh(); return useMutation({ mutationFn: deleteFilterRule, onSuccess: refresh }); }
