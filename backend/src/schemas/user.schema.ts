import { z } from 'zod';
import { ROLE_CODES, USER_STATUSES } from '../domain/roles';

export const emailSchema = z
  .string({ required_error: "L'adresse e-mail est obligatoire." })
  .trim()
  .toLowerCase()
  .email('Adresse e-mail invalide.')
  .max(254, 'Adresse e-mail trop longue.');

export const nameSchema = z
  .string({ required_error: 'Ce champ est obligatoire.' })
  .trim()
  .min(1, 'Ce champ est obligatoire.')
  .max(100, 'Ce champ est trop long (100 caractères au maximum).');

export const roleCodeSchema = z.enum(ROLE_CODES, {
  errorMap: () => ({ message: `Rôle inconnu (valeurs possibles : ${ROLE_CODES.join(', ')}).` }),
});

export const createUserSchema = z.object({
  email: emailSchema,
  firstName: nameSchema,
  lastName: nameSchema,
  roles: z
    .array(roleCodeSchema, { required_error: 'Au moins un rôle est obligatoire.' })
    .min(1, 'Au moins un rôle est obligatoire.')
    .refine((roles) => new Set(roles).size === roles.length, { message: 'Rôles en double.' }),
  sendInvitation: z.boolean().default(true),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    email: emailSchema.optional(),
    firstName: nameSchema.optional(),
    lastName: nameSchema.optional(),
  })
  .strict('Seuls l\'e-mail, le prénom et le nom peuvent être modifiés ici.')
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification fournie.' });

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

const booleanText = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'], { errorMap: () => ({ message: 'Valeur attendue : true ou false.' }) })
    .default(fallback)
    .transform((value) => value === 'true');

export const listUsersQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(USER_STATUSES).optional(),
  role: z.enum(ROLE_CODES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const importUsersQuerySchema = z.object({
  /** Rôle appliqué aux lignes dont la colonne « roles » est vide ou absente. */
  defaultRole: roleCodeSchema.optional(),
  sendInvitations: booleanText('true'),
  /** true : vérifie le fichier et annonce le résultat sans rien créer. */
  dryRun: booleanText('false'),
});

export type ImportUsersQuery = z.infer<typeof importUsersQuerySchema>;
