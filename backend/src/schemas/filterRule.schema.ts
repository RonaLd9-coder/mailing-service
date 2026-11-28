import { z } from 'zod';

const pattern = z.string().trim().min(1, 'Le motif est obligatoire.').max(200, 'Le motif ne doit pas dépasser 200 caractères.');
const kind = z.enum(['WORD', 'REGEX']);
function validRegex(value: { kind: 'WORD' | 'REGEX'; pattern: string }, ctx: z.RefinementCtx) {
  if (value.kind !== 'REGEX') return;
  try { new RegExp(value.pattern, 'iu'); }
  catch { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pattern'], message: 'L’expression régulière est invalide.' }); }
}
export const createFilterRuleSchema = z.object({ pattern, kind, isActive: z.boolean().default(true) }).superRefine(validRegex);
export const updateFilterRuleSchema = z.object({ pattern: pattern.optional(), kind: kind.optional(), isActive: z.boolean().optional() }).superRefine((value, ctx) => {
  if (value.kind === 'REGEX' && value.pattern !== undefined) validRegex({ kind: 'REGEX', pattern: value.pattern }, ctx);
  if (value.kind === undefined && value.pattern !== undefined) { /* le service valide selon le type stocké */ }
});
export const filterRuleIdSchema = z.object({ id: z.string().uuid() });
