import type { RoleCode } from './roles';

/** RG02 : l'administration ne gère que les comptes ELEVE et PROFESSEUR. */
export const ADMINISTRATION_MANAGEABLE_ROLES: readonly RoleCode[] = ['ELEVE', 'PROFESSEUR'];

/** Qui peut créer, modifier, désactiver ou inviter un compte portant ces rôles. */
export function canManageRoles(actorRoles: readonly RoleCode[], targetRoles: readonly RoleCode[]): boolean {
  if (actorRoles.includes('ADMIN')) {
    return true;
  }
  if (actorRoles.includes('ADMINISTRATION')) {
    return targetRoles.every((role) => ADMINISTRATION_MANAGEABLE_ROLES.includes(role));
  }
  return false;
}

export function isAccountManager(actorRoles: readonly RoleCode[]): boolean {
  return actorRoles.includes('ADMIN') || actorRoles.includes('ADMINISTRATION');
}
