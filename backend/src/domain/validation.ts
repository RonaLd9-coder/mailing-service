import type { RoleCode } from './roles';

export const ROLES_REQUIRING_VALIDATION: RoleCode[] = ['ELEVE'];

/** Un utilisateur est soumis à validation seulement si tous ses rôles l'exigent. */
export function requiresValidation(roles: RoleCode[]): boolean {
  return roles.length > 0 && roles.every((role) => ROLES_REQUIRING_VALIDATION.includes(role));
}
export const VALIDATION_TTL_MS = 24 * 60 * 60 * 1000;