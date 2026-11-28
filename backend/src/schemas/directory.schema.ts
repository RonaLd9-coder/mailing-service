import { z } from 'zod';

export const directoryUsersQuerySchema = z.object({
  q: z.string().trim().max(100, 'La recherche est trop longue.').optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type DirectoryUsersQuery = z.infer<typeof directoryUsersQuerySchema>;

const uuid = z.string().uuid('Identifiant invalide.');

/** Une cible est soit { userId }, soit { tagId } : jamais les deux, jamais aucune. */
export const recipientTargetSchema = z.union(
  [z.object({ userId: uuid }).strict(), z.object({ tagId: uuid }).strict()],
  { errorMap: () => ({ message: 'Un destinataire doit contenir userId ou tagId.' }) },
);

const targets = z.array(recipientTargetSchema).max(100, 'Trop de destinataires dans ce champ.').default([]);

export const recipientsSchema = z.object({ to: targets, cc: targets, bcc: targets });

export type RecipientsBody = z.infer<typeof recipientsSchema>;
