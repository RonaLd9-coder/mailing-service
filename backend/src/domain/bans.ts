/** Valeurs identiques à l'enum BanKind du schéma Prisma. */
export const BAN_KINDS = ['MANUAL', 'AUTO'] as const;
export type BanKind = (typeof BAN_KINDS)[number];

/** Réglages de SystemSetting (RG33). Les valeurs par défaut sont celles du seed. */
export const AUTO_BAN_THRESHOLD_KEY = 'autoBanThreshold';
export const AUTO_BAN_WINDOW_HOURS_KEY = 'autoBanWindowHours';
export const AUTO_BAN_DURATION_HOURS_KEY = 'autoBanDurationHours';

export const DEFAULT_AUTO_BAN_THRESHOLD = 3;
export const DEFAULT_AUTO_BAN_WINDOW_HOURS = 24;
export const DEFAULT_AUTO_BAN_DURATION_HOURS = 24;

/** Garde-fou : un bannissement manuel ne dépasse pas un an (la date de fin reste obligatoire, RG31). */
export const MAX_BAN_DAYS = 365;
export const MAX_BAN_REASON_LENGTH = 500;

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** ACTIVE : en cours. ENDED : la date de fin est passée. LIFTED : levé avant la date de fin par l'admin (RG34). */
export type BanState = 'ACTIVE' | 'ENDED' | 'LIFTED';

export interface BanTiming {
  startsAt: Date;
  endsAt: Date;
  liftedAt: Date | null;
}

export function banState(ban: BanTiming, now: Date): BanState {
  if (ban.liftedAt !== null) return 'LIFTED';
  if (ban.endsAt.getTime() <= now.getTime()) return 'ENDED';
  return 'ACTIVE';
}

export function isBanActive(ban: BanTiming, now: Date): boolean {
  return banState(ban, now) === 'ACTIVE' && ban.startsAt.getTime() <= now.getTime();
}
