/**
 * Types du domaine, indépendants de Prisma : les services n'importent jamais le client Prisma.
 * Les valeurs doivent rester identiques aux enums du schéma Prisma.
 */
export const ROLE_CODES = ['ADMIN', 'ADMINISTRATION', 'PROFESSEUR', 'ELEVE'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export const USER_STATUSES = ['INVITED', 'ACTIVE', 'DISABLED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
