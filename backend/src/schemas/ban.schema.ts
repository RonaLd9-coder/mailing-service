import { z } from 'zod';
import { MAX_BAN_REASON_LENGTH } from '../domain/bans';

const uuid = z.string().uuid('Identifiant invalide.');

export const banIdParamSchema = z.object({ id: uuid });

/** RG31 : date de fin obligatoire (date et heure ISO 8601), motif facultatif. */
export const createBanSchema = z.object({
  userId: z.string({ required_error: "L'utilisateur est obligatoire." }).uuid('Identifiant invalide.'),
  endsAt: z
    .string({ required_error: 'La date de fin est obligatoire.' })
    .datetime({ offset: true, message: 'Date de fin invalide (format ISO 8601 attendu).' })
    .transform((value) => new Date(value)),
  reason: z
    .string()
    .trim()
    .max(MAX_BAN_REASON_LENGTH, `Le motif est trop long (${MAX_BAN_REASON_LENGTH} caractères au maximum).`)
    .nullish()
    .transform((value) => (value ? value : null)),
});

export type CreateBanInput = z.infer<typeof createBanSchema>;

export const listBansQuerySchema = z.object({
  state: z.enum(['active', 'history', 'all'], { errorMap: () => ({ message: 'Valeur attendue : active, history ou all.' }) }).default('active'),
  userId: uuid.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export type ListBansQuery = z.infer<typeof listBansQuerySchema>;
