import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { decideValidation, listPendingValidations, type ValidationDecision } from '../api/validations';

export const validationKeys = { all: ['validations'] as const, pending: (page: number) => ['validations', 'pending', page] as const };

export function usePendingValidations(page: number) {
  return useQuery({ queryKey: validationKeys.pending(page), queryFn: () => listPendingValidations(page), placeholderData: keepPreviousData, refetchInterval: 30_000 });
}

export function useDecideValidation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (args: { id: string; input: ValidationDecision }) => decideValidation(args.id, args.input),
    onSuccess: () => void client.invalidateQueries({ queryKey: validationKeys.all }),
  });
}
