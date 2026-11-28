import type { RoleCode } from './roles';

export const RECIPIENT_TYPES = ['TO', 'CC', 'BCC'] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];

export interface RecipientTypeView {
  recipientId: string;
  type: RecipientType;
}

/**
 * RG17 : les destinataires en copie cachée ne sont visibles que de l'expéditeur, d'eux-mêmes et de l'ADMIN.
 * Les destinataires TO et CC sont visibles de tous les participants.
 */
export function visibleRecipients<T extends RecipientTypeView>(
  viewer: { id: string; roles: readonly RoleCode[] },
  senderId: string,
  recipients: readonly T[],
): T[] {
  if (viewer.id === senderId || viewer.roles.includes('ADMIN')) {
    return [...recipients];
  }
  return recipients.filter((recipient) => recipient.type !== 'BCC' || recipient.recipientId === viewer.id);
}
