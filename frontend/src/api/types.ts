/** Types partagés avec l'API (voir les DTO du backend). */
export const ROLE_CODES = ['ADMIN', 'ADMINISTRATION', 'PROFESSEUR', 'ELEVE'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export const USER_STATUSES = ['INVITED', 'ACTIVE', 'DISABLED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface SessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: RoleCode[];
}

export interface SessionResponse {
  accessToken: string;
  expiresIn: number;
  user: SessionUser;
}

export interface InvitationInfo {
  email: string;
  firstName: string;
  lastName: string;
}

export interface TagRef {
  id: string;
  name: string;
  roleCode: RoleCode;
}

export interface UserDto {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: UserStatus;
  roles: RoleCode[];
  tags: TagRef[];
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface TagDto {
  id: string;
  name: string;
  description: string | null;
  roleCode: RoleCode;
  memberCount: number;
  createdAt: string;
}

export interface CsvRowError {
  line: number;
  email: string | null;
  message: string;
}

export interface ImportResult {
  dryRun: boolean;
  totalRows: number;
  validRows: number;
  createdCount: number;
  invitationsQueued: number;
  invitationsFailed: number;
  errors: CsvRowError[];
}

export type BanKind = 'MANUAL' | 'AUTO';
export type BanState = 'ACTIVE' | 'ENDED' | 'LIFTED';

export interface BanDto {
  id: string;
  user: { id: string; email: string; firstName: string; lastName: string };
  kind: BanKind;
  reason: string | null;
  startsAt: string;
  endsAt: string;
  liftedAt: string | null;
  state: BanState;
  createdById: string | null;
  liftedById: string | null;
}

/** La sanction en cours de l'utilisateur connecté. */
export interface MyBan {
  kind: BanKind;
  reason: string | null;
  startsAt: string;
  endsAt: string;
}
