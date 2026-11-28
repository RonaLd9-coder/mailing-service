import { z } from 'zod';
import { passwordSchema } from './password.schema';

export const loginSchema = z.object({
  email: z
    .string({ required_error: "L'adresse e-mail est obligatoire." })
    .trim()
    .toLowerCase()
    .email('Adresse e-mail invalide.')
    .max(254, 'Adresse e-mail trop longue.'),
  password: z
    .string({ required_error: 'Le mot de passe est obligatoire.' })
    .min(1, 'Le mot de passe est obligatoire.')
    .max(128, 'Mot de passe trop long.'),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const activateSchema = z.object({
  token: z
    .string({ required_error: "Le jeton d'invitation est obligatoire." })
    .min(1, "Le jeton d'invitation est obligatoire.")
    .max(200, "Jeton d'invitation invalide."),
  password: passwordSchema,
});

export type ActivateInput = z.infer<typeof activateSchema>;

export const userIdParamSchema = z.object({
  id: z.string().uuid('Identifiant invalide.'),
});
