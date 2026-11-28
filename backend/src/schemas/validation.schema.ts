import { z } from 'zod';

export const validationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const validationIdParamSchema = z.object({ id: z.string().uuid() });
export const validationDecisionSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVED') }),
  z.object({ decision: z.literal('REJECTED'), reason: z.string().trim().min(1, 'Le motif du rejet est obligatoire.').max(1000) }),
  z.object({ decision: z.literal('CHANGES_REQUESTED'), reason: z.string().trim().min(1, 'Le commentaire est obligatoire.').max(1000) }),
]);
export type ValidationListQuery = z.infer<typeof validationListQuerySchema>;
export type ValidationDecisionBody = z.infer<typeof validationDecisionSchema>;

export const validationCorrectionSchema = z.object({ subject: z.string().trim().min(1).max(200), bodyHtml: z.string().min(1).max(200_000) });
