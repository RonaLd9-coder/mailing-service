import type { RoleCode } from './roles';

/** RG11 : seuls ces rôles peuvent écrire à une étiquette (groupe). */
export const GROUP_SENDER_ROLES: readonly RoleCode[] = ['ADMIN', 'ADMINISTRATION', 'PROFESSEUR'];

/** Une règle de la matrice d'envoi (table SendRule) : un utilisateur ayant le rôle `from` peut écrire au rôle `to`. */
export interface SendRuleRow {
  from: RoleCode;
  to: RoleCode;
}

/** Union des rôles : un utilisateur cumulant plusieurs rôles a les droits de chacun d'eux (décision confirmée). */
export function canSendToGroups(senderRoles: readonly RoleCode[]): boolean {
  return senderRoles.some((role) => GROUP_SENDER_ROLES.includes(role));
}

/**
 * RG12 : l'expéditeur dont aucun rôle ne permet les groupes (un élève) est limité à un nombre
 * de destinataires individuels par message (paramètre studentMaxRecipients).
 */
export function hasIndividualRecipientCap(senderRoles: readonly RoleCode[]): boolean {
  return !canSendToGroups(senderRoles);
}

/** RG10 : rôles auxquels l'expéditeur a le droit d'écrire (union des règles de tous ses rôles). */
export function allowedTargetRoles(rules: readonly SendRuleRow[], senderRoles: readonly RoleCode[]): Set<RoleCode> {
  const allowed = new Set<RoleCode>();
  for (const rule of rules) {
    if (senderRoles.includes(rule.from)) {
      allowed.add(rule.to);
    }
  }
  return allowed;
}

/**
 * Un destinataire est joignable si au moins un de ses rôles est autorisé (décision confirmée) :
 * un élève peut écrire à quelqu'un qui est à la fois PROFESSEUR et ADMIN.
 */
export function canReach(allowedRoles: ReadonlySet<RoleCode>, targetRoles: readonly RoleCode[]): boolean {
  return targetRoles.some((role) => allowedRoles.has(role));
}
