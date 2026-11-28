/** Les valeurs doivent rester identiques à l'enum MessageStatus du schéma Prisma. */
export const MESSAGE_STATUSES = [
  'DRAFT',
  'PENDING_VALIDATION',
  'CHANGES_REQUESTED',
  'REJECTED',
  'EXPIRED',
  'PENDING_QUOTA',
  'SENDING',
  'SENT',
  'FAILED',
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

export const EMAIL_STATUSES = ['PENDING', 'SENT', 'FAILED'] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

/** Valeurs du champ Box stocké en base. */
export const BOXES = ['INBOX', 'SENT', 'DRAFTS'] as const;
export type Box = (typeof BOXES)[number];

/** La corbeille est une vue calculée à partir de trashedAt, pas une valeur de l'enum Prisma Box. */
export const MAILBOX_BOXES = ['INBOX', 'SENT', 'DRAFTS', 'STARRED', 'TRASH'] as const;
export type MailboxBox = (typeof MAILBOX_BOXES)[number];

/** RG13 */
export const MAX_SUBJECT_LENGTH = 200;
export const MAX_BODY_HTML_LENGTH = 200_000;

/** Objet d'une réponse : « Re: » n'est ajouté qu'une fois, et l'objet reste dans la limite de RG13. */
export function replySubject(subject: string): string {
  const base = /^\s*re\s*:/i.test(subject) ? subject.trim() : `Re: ${subject.trim()}`;
  return base.slice(0, MAX_SUBJECT_LENGTH);
}
