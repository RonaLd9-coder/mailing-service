import { z } from 'zod';
import { MAILBOX_BOXES, MAX_BODY_HTML_LENGTH, MAX_SUBJECT_LENGTH } from '../domain/messages';
import { recipientTargetSchema } from './directory.schema';

const uuid = z.string().uuid('Identifiant invalide.');

const subject = z.string().max(MAX_SUBJECT_LENGTH, `L'objet ne doit pas dépasser ${MAX_SUBJECT_LENGTH} caractères.`);
const bodyHtml = z.string().max(MAX_BODY_HTML_LENGTH, 'Le message est trop long.');
const targets = z.array(recipientTargetSchema).max(100, 'Trop de destinataires dans ce champ.').default([]);

/** Un brouillon est enregistré tel quel, même incomplet (sauvegarde automatique). */
export const draftSchema = z.object({
  subject: subject.default(''),
  bodyHtml: bodyHtml.default(''),
  to: targets,
  cc: targets,
  bcc: targets,
});

export const createDraftSchema = draftSchema.extend({ replyToId: uuid.optional() });

export const sendMessageSchema = z.object({
  subject: subject.trim().min(1, "L'objet est obligatoire."),
  bodyHtml: bodyHtml.min(1, 'Le message est vide.'),
  to: targets,
  cc: targets,
  bcc: targets,
  draftId: uuid.optional(),
});

export const replySchema = z.object({
  subject: subject.trim().min(1, "L'objet est obligatoire.").optional(),
  bodyHtml: bodyHtml.min(1, 'Le message est vide.'),
  to: targets,
  cc: targets,
  bcc: targets,
  draftId: uuid.optional(),
});

export const starMessageSchema = z.object({ isStarred: z.boolean() });

export const replySuggestionQuerySchema = z.object({
  mode: z.enum(['reply', 'all']).default('reply'),
});

export const messageIdParamSchema = z.object({ id: uuid });

export type DraftBody = z.infer<typeof draftSchema>;
export type CreateDraftBody = z.infer<typeof createDraftSchema>;
export type SendMessageBody = z.infer<typeof sendMessageSchema>;
export type ReplyBody = z.infer<typeof replySchema>;
export type ReplySuggestionQuery = z.infer<typeof replySuggestionQuerySchema>;


export const mailboxQuerySchema = z.object({
  box: z.enum(MAILBOX_BOXES).default('INBOX'),
  q: z.string().trim().max(100, 'La recherche ne doit pas dépasser 100 caractères.').optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type MailboxQuery = z.infer<typeof mailboxQuerySchema>;
