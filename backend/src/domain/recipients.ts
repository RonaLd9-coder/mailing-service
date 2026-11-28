import type { RecipientType } from './visibility';

/** Une cible saisie par l'expéditeur : un utilisateur précis ou une étiquette (groupe). */
export type RecipientTarget = { userId: string; tagId?: undefined } | { tagId: string; userId?: undefined };

export interface RecipientsInput {
  to: RecipientTarget[];
  cc: RecipientTarget[];
  bcc: RecipientTarget[];
}

export interface ResolvedRecipient {
  userId: string;
  firstName: string;
  lastName: string;
  type: RecipientType;
  /** Étiquette qui a amené ce destinataire (null si l'expéditeur l'a désigné directement). */
  viaTag: { id: string; name: string } | null;
}

export interface ResolvedGroup {
  tagId: string;
  name: string;
  /** Nombre de destinataires apportés par cette étiquette après dédoublonnage. */
  count: number;
}

export interface ResolvedRecipients {
  recipients: ResolvedRecipient[];
  groups: ResolvedGroup[];
  /** RG27 : nombre réel de destinataires, pour le quota. */
  total: number;
}
