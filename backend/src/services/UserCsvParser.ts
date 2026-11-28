import { parse } from 'csv-parse/sync';
import { ROLE_CODES, type RoleCode } from '../domain/roles';
import { emailSchema, nameSchema } from '../schemas/user.schema';
import { UnprocessableError } from '../utils/errors';

export const MAX_IMPORT_ROWS = 500;

export interface CsvUserRow {
  /** Numéro de ligne dans le fichier (l'en-tête est la ligne 1). */
  line: number;
  email: string;
  firstName: string;
  lastName: string;
  roles: RoleCode[];
}

export interface CsvRowError {
  line: number;
  email: string | null;
  message: string;
}

export interface ParsedUsersCsv {
  rows: CsvUserRow[];
  errors: CsvRowError[];
}

type CanonicalColumn = 'email' | 'firstName' | 'lastName' | 'roles';

/** Noms de colonnes acceptés (comparés sans accents, sans majuscules, sans ponctuation). */
const COLUMN_ALIASES: Record<string, CanonicalColumn> = {
  email: 'email',
  mail: 'email',
  courriel: 'email',
  adresseemail: 'email',
  adressemail: 'email',
  firstname: 'firstName',
  prenom: 'firstName',
  prenoms: 'firstName',
  lastname: 'lastName',
  nom: 'lastName',
  nomdefamille: 'lastName',
  role: 'roles',
  roles: 'roles',
};

const REQUIRED_COLUMNS: CanonicalColumn[] = ['email', 'firstName', 'lastName'];

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function normalizeHeader(header: string): string {
  const key = stripAccents(header).toLowerCase().replace(/[^a-z0-9]/g, '');
  return COLUMN_ALIASES[key] ?? key;
}

/**
 * Excel en français enregistre les CSV en Windows-1252 : on essaie d'abord l'UTF-8 strict,
 * puis on se rabat sur Windows-1252 plutôt que d'afficher des caractères corrompus.
 */
export function decodeCsv(buffer: Buffer): string {
  if (buffer.includes(0)) {
    throw new UnprocessableError('CSV_INVALID', "Ce fichier n'est pas un fichier texte CSV.");
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder('windows-1252').decode(buffer);
  }
  return text.replace(/^﻿/, '');
}

/** Le séparateur est le plus fréquent entre « ; » (Excel français), « , » et tabulation sur la ligne d'en-tête. */
function detectDelimiter(text: string): string {
  const headerLine = text.split(/\r?\n/).find((line) => line.trim() !== '') ?? '';
  const candidates = [';', ',', '\t'];
  let best = ',';
  let bestCount = 0;
  for (const candidate of candidates) {
    const count = headerLine.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

function parseRoles(cell: string, defaultRoles: RoleCode[] | undefined): { roles?: RoleCode[]; error?: string } {
  const parts = cell
    .split('|')
    .map((part) => stripAccents(part).trim().toUpperCase())
    .filter((part) => part !== '');
  if (parts.length === 0) {
    return defaultRoles && defaultRoles.length > 0
      ? { roles: defaultRoles }
      : { error: 'Rôle manquant (colonne « roles »).' };
  }
  const roles: RoleCode[] = [];
  for (const part of parts) {
    const code = ROLE_CODES.find((candidate) => candidate === part);
    if (!code) {
      return { error: `Rôle inconnu : « ${part} » (valeurs possibles : ${ROLE_CODES.join(', ')}).` };
    }
    if (!roles.includes(code)) {
      roles.push(code);
    }
  }
  return { roles };
}

interface RawRecord {
  record: Record<string, string | undefined>;
  info: { lines: number };
}

/**
 * Lit un CSV de comptes. Colonnes : email, firstName (ou prenom), lastName (ou nom), roles (facultative si un
 * rôle par défaut est fourni ; plusieurs rôles séparés par « | »).
 * Les problèmes qui rendent tout le fichier inexploitable lèvent une erreur 422 ; ceux d'une ligne
 * sont renvoyés dans `errors` pour que les autres lignes puissent être importées.
 */
export function parseUsersCsv(buffer: Buffer, defaultRoles?: RoleCode[]): ParsedUsersCsv {
  const text = decodeCsv(buffer);
  if (text.trim() === '') {
    throw new UnprocessableError('CSV_EMPTY', 'Le fichier est vide.');
  }

  let header: string[] = [];
  let records: RawRecord[];
  try {
    records = parse(text, {
      delimiter: detectDelimiter(text),
      columns: (firstLine: string[]) => {
        header = firstLine.map(normalizeHeader);
        return header;
      },
      skip_empty_lines: true,
      trim: true,
      relax_quotes: false,
      info: true,
    }) as RawRecord[];
  } catch (error) {
    const lines = (error as { lines?: number }).lines;
    throw new UnprocessableError(
      'CSV_MALFORMED',
      `Fichier CSV mal formé${lines ? ` (près de la ligne ${lines})` : ''} : vérifiez les guillemets et le nombre de colonnes de chaque ligne.`,
    );
  }

  const missing = REQUIRED_COLUMNS.filter((column) => !header.includes(column));
  if (missing.length > 0) {
    throw new UnprocessableError(
      'CSV_MISSING_COLUMNS',
      `Colonnes manquantes : ${missing.join(', ')}. En-tête attendu : email, firstName (ou prenom), lastName (ou nom), roles.`,
    );
  }
  if (records.length === 0) {
    throw new UnprocessableError('CSV_EMPTY', 'Le fichier ne contient aucune ligne de données.');
  }
  if (records.length > MAX_IMPORT_ROWS) {
    throw new UnprocessableError(
      'CSV_TOO_MANY_ROWS',
      `Le fichier contient ${records.length} lignes : le maximum est ${MAX_IMPORT_ROWS} par import. Découpez-le en plusieurs fichiers.`,
    );
  }

  const rows: CsvUserRow[] = [];
  const errors: CsvRowError[] = [];
  const seen = new Map<string, number>();

  for (const { record, info } of records) {
    const line = info.lines;
    const rawEmail = record.email ?? '';

    const email = emailSchema.safeParse(rawEmail);
    if (!email.success) {
      errors.push({ line, email: rawEmail || null, message: email.error.issues[0]?.message ?? 'Adresse e-mail invalide.' });
      continue;
    }
    const firstName = nameSchema.safeParse(record.firstName ?? '');
    if (!firstName.success) {
      errors.push({ line, email: email.data, message: `Prénom : ${firstName.error.issues[0]?.message ?? 'invalide.'}` });
      continue;
    }
    const lastName = nameSchema.safeParse(record.lastName ?? '');
    if (!lastName.success) {
      errors.push({ line, email: email.data, message: `Nom : ${lastName.error.issues[0]?.message ?? 'invalide.'}` });
      continue;
    }
    const roles = parseRoles(record.roles ?? '', defaultRoles);
    if (!roles.roles) {
      errors.push({ line, email: email.data, message: roles.error ?? 'Rôle invalide.' });
      continue;
    }
    const firstSeenAt = seen.get(email.data);
    if (firstSeenAt !== undefined) {
      errors.push({
        line,
        email: email.data,
        message: `Adresse en double : déjà présente à la ligne ${firstSeenAt} du fichier.`,
      });
      continue;
    }
    seen.set(email.data, line);
    rows.push({ line, email: email.data, firstName: firstName.data, lastName: lastName.data, roles: roles.roles });
  }

  return { rows, errors };
}
