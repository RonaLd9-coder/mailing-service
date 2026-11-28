import type { RoleCode, SessionUser, UserStatus } from '../api/types';

export const ROLE_LABELS: Record<RoleCode, string> = {
  ADMIN: 'Administrateur du service',
  ADMINISTRATION: 'Administration',
  PROFESSEUR: 'Professeur',
  ELEVE: 'Élève',
};

export const ROLE_COLORS: Record<RoleCode, string> = {
  ADMIN: 'red',
  ADMINISTRATION: 'grape',
  PROFESSEUR: 'blue',
  ELEVE: 'teal',
};

export const STATUS_LABELS: Record<UserStatus, string> = {
  INVITED: 'Invité',
  ACTIVE: 'Actif',
  DISABLED: 'Désactivé',
};

export const STATUS_COLORS: Record<UserStatus, string> = {
  INVITED: 'yellow',
  ACTIVE: 'green',
  DISABLED: 'gray',
};

/** Rôles que l'administration a le droit de gérer (RG02) ; l'ADMIN gère tous les rôles. */
const ADMINISTRATION_MANAGEABLE: readonly RoleCode[] = ['ELEVE', 'PROFESSEUR'];

export function hasAnyRole(user: SessionUser | null, roles: readonly RoleCode[]): boolean {
  return user !== null && user.roles.some((role) => roles.includes(role));
}

export function isAdmin(user: SessionUser | null): boolean {
  return hasAnyRole(user, ['ADMIN']);
}

export function canManageAccounts(user: SessionUser | null): boolean {
  return hasAnyRole(user, ['ADMIN', 'ADMINISTRATION']);
}

/** Rôles que cet utilisateur peut attribuer en créant un compte. */
export function assignableRoles(user: SessionUser | null): RoleCode[] {
  if (isAdmin(user)) {
    return ['ELEVE', 'PROFESSEUR', 'ADMINISTRATION', 'ADMIN'];
  }
  if (hasAnyRole(user, ['ADMINISTRATION'])) {
    return [...ADMINISTRATION_MANAGEABLE];
  }
  return [];
}

/** Même règle que le backend : l'administration ne gère que des comptes dont tous les rôles sont ELEVE / PROFESSEUR. */
export function canManageTarget(actor: SessionUser | null, targetRoles: readonly RoleCode[]): boolean {
  if (isAdmin(actor)) {
    return true;
  }
  return hasAnyRole(actor, ['ADMINISTRATION']) && targetRoles.every((role) => ADMINISTRATION_MANAGEABLE.includes(role));
}
