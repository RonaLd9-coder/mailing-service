import { z } from 'zod';
import { ROLE_CODES } from '../domain/roles';
import { roleCodeSchema } from './user.schema';

const tagName = z
  .string({ required_error: "Le nom de l'étiquette est obligatoire." })
  .trim()
  .min(1, "Le nom de l'étiquette est obligatoire.")
  .max(100, "Le nom de l'étiquette est trop long (100 caractères au maximum).");

/** Une description vide revient à « pas de description ». */
const tagDescription = z
  .string()
  .trim()
  .max(500, 'La description est trop longue (500 caractères au maximum).')
  .transform((value) => (value === '' ? null : value));

export const createTagSchema = z.object({
  name: tagName,
  description: tagDescription.nullable().optional().transform((value) => value ?? null),
  roleCode: roleCodeSchema,
});

export type CreateTagInput = z.infer<typeof createTagSchema>;

/** Le rôle d'une étiquette ne peut pas changer : les comptes qui la portent perdraient la cohérence de RG08. */
export const updateTagSchema = z
  .object({
    name: tagName.optional(),
    description: tagDescription.nullable().optional(),
  })
  .strict("Seuls le nom et la description d'une étiquette peuvent être modifiés.")
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification fournie.' });

export type UpdateTagInput = z.infer<typeof updateTagSchema>;

export const listTagsQuerySchema = z.object({
  role: z.enum(ROLE_CODES).optional(),
});

export type ListTagsQuery = z.infer<typeof listTagsQuerySchema>;

export const tagIdParamSchema = z.object({ id: z.string().uuid('Identifiant invalide.') });

export const addRoleSchema = z.object({ role: roleCodeSchema });
export const addUserTagSchema = z.object({ tagId: z.string().uuid('Identifiant invalide.') });

export const userRoleParamsSchema = z.object({
  id: z.string().uuid('Identifiant invalide.'),
  roleCode: roleCodeSchema,
});

export const userTagParamsSchema = z.object({
  id: z.string().uuid('Identifiant invalide.'),
  tagId: z.string().uuid('Identifiant invalide.'),
});
