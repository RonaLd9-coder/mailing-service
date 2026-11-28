import type { BanKind, BanState } from '../api/types';

export const BAN_KIND_LABELS: Record<BanKind, string> = {
  MANUAL: 'Manuel',
  AUTO: 'Automatique',
};

export const BAN_STATE_LABELS: Record<BanState, string> = {
  ACTIVE: 'En cours',
  ENDED: 'Terminé',
  LIFTED: 'Levé',
};

export const BAN_STATE_COLORS: Record<BanState, string> = {
  ACTIVE: 'red',
  ENDED: 'gray',
  LIFTED: 'teal',
};

export interface BanDuration {
  value: string;
  label: string;
  hours: number;
}

/** Durées proposées dans la fenêtre de bannissement ; « custom » ouvre un sélecteur de date et d'heure. */
export const BAN_DURATIONS: readonly BanDuration[] = [
  { value: '1', label: '1 heure', hours: 1 },
  { value: '24', label: '24 heures', hours: 24 },
  { value: '168', label: '7 jours', hours: 168 },
  { value: '720', label: '30 jours', hours: 720 },
];

export const CUSTOM_DURATION = 'custom';

/** Convertit la valeur d'un champ « datetime-local » (heure locale du navigateur) en date ISO 8601, ou null si invalide. */
export function localInputToIso(value: string): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Valeur pour un champ « datetime-local » : l'heure locale, sans secondes. */
export function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
