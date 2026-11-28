import { AppError, UnprocessableError } from '../utils/errors';

/** RG14 */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_MESSAGE_ATTACHMENTS_BYTES = 20 * 1024 * 1024;

/** Familles de fichiers reconnues par leur contenu (les premiers octets), jamais par le nom ni par le type annoncé. */
export type FileKind = 'pdf' | 'png' | 'jpeg' | 'zip' | 'ole2' | 'text';

interface AllowedType {
  kind: FileKind;
  /** Type MIME enregistré et renvoyé au téléchargement (jamais celui annoncé par le navigateur). */
  mime: string;
  /** Types annoncés tolérés (les navigateurs sont peu fiables, par exemple pour les .csv). */
  declared: readonly string[];
}

const OCTET = 'application/octet-stream';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/**
 * Formats autorisés : PDF, PNG, JPEG, Office (Microsoft), ZIP et texte. Pour en ajouter un (par exemple
 * OpenDocument), il suffit d'ajouter une ligne ici ; la vérification du contenu s'applique automatiquement.
 */
export const ALLOWED_TYPES: Readonly<Record<string, AllowedType>> = {
  pdf: { kind: 'pdf', mime: 'application/pdf', declared: ['application/pdf', 'application/x-pdf', OCTET] },
  png: { kind: 'png', mime: 'image/png', declared: ['image/png', OCTET] },
  jpg: { kind: 'jpeg', mime: 'image/jpeg', declared: ['image/jpeg', 'image/pjpeg', OCTET] },
  jpeg: { kind: 'jpeg', mime: 'image/jpeg', declared: ['image/jpeg', 'image/pjpeg', OCTET] },
  zip: { kind: 'zip', mime: 'application/zip', declared: ['application/zip', 'application/x-zip-compressed', 'application/x-zip', OCTET] },
  docx: { kind: 'zip', mime: DOCX, declared: [DOCX, 'application/zip', OCTET] },
  xlsx: { kind: 'zip', mime: XLSX, declared: [XLSX, 'application/zip', OCTET] },
  pptx: { kind: 'zip', mime: PPTX, declared: [PPTX, 'application/zip', OCTET] },
  doc: { kind: 'ole2', mime: 'application/msword', declared: ['application/msword', OCTET] },
  xls: { kind: 'ole2', mime: 'application/vnd.ms-excel', declared: ['application/vnd.ms-excel', OCTET] },
  ppt: { kind: 'ole2', mime: 'application/vnd.ms-powerpoint', declared: ['application/vnd.ms-powerpoint', OCTET] },
  txt: { kind: 'text', mime: 'text/plain', declared: ['text/plain', OCTET] },
  csv: { kind: 'text', mime: 'text/csv', declared: ['text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel', OCTET] },
};

export const ALLOWED_EXTENSIONS: readonly string[] = Object.keys(ALLOWED_TYPES);

export function extensionOf(fileName: string): string {
  const match = /\.([A-Za-z0-9]+)$/.exec(fileName);
  return match?.[1]?.toLowerCase() ?? '';
}

const startsWith = (buffer: Buffer, bytes: number[]): boolean =>
  buffer.length >= bytes.length && bytes.every((byte, index) => buffer[index] === byte);

/** Reconnaît la famille d'un fichier à ses premiers octets. Un texte est un contenu sans octet nul. */
export function detectKind(buffer: Buffer): FileKind | null {
  if (startsWith(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // %PDF-
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buffer, [0x50, 0x4b, 0x05, 0x06])) return 'zip';
  if (startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole2';
  if (buffer.length > 0 && !buffer.subarray(0, 8192).includes(0x00)) return 'text';
  return null;
}

/**
 * Multer lit les noms de fichiers en latin1 : un nom UTF-8 (« rapport été.pdf ») arrive déformé.
 * On le rétablit quand la conversion donne un texte valide.
 */
export function fixMulterFileName(name: string): string {
  if (!/[\u0080-ÿ]/.test(name) || /[^\u0000-ÿ]/.test(name)) {
    return name;
  }
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('�') ? name : decoded;
}

const MAX_FILE_NAME_LENGTH = 150;

/** Nom d'affichage sûr : sans chemin, sans caractère de contrôle ni de séparateur, de longueur raisonnable. */
export function sanitizeFileName(name: string): string {
  const base = name.normalize('NFC').split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  // L'extension garde la casse saisie (« photo.JPG »).
  const suffix = /\.[A-Za-z0-9]+$/.exec(cleaned)?.[0] ?? '';
  // Pas de point en tête (fichier caché) ; un nom sans radical devient « fichier ».
  const stem = (suffix ? cleaned.slice(0, -suffix.length) : cleaned).replace(/^\.+/, '').trim();
  if (stem === '') {
    return `fichier${suffix}`;
  }
  return `${stem.slice(0, MAX_FILE_NAME_LENGTH - suffix.length).trimEnd()}${suffix}`;
}

export interface CheckedAttachment {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

/**
 * RG14 : vérifie la taille, l'extension, le type annoncé et le contenu réel du fichier.
 * Lève une erreur claire (413 ou 422) qui nomme le fichier refusé.
 */
export function checkAttachment(file: { originalName: string; declaredMimeType: string; buffer: Buffer }): CheckedAttachment {
  const fileName = sanitizeFileName(file.originalName);
  const reject = (code: string, message: string): never => {
    throw new UnprocessableError(code, message, { fileName });
  };

  if (file.buffer.length === 0) {
    return reject('ATTACHMENT_EMPTY', `Le fichier « ${fileName} » est vide.`);
  }
  if (file.buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new AppError(413, 'ATTACHMENT_TOO_LARGE', `Le fichier « ${fileName} » dépasse 10 Mo.`, { fileName });
  }
  const type = ALLOWED_TYPES[extensionOf(fileName)];
  if (!type) {
    return reject(
      'ATTACHMENT_TYPE_NOT_ALLOWED',
      `Le format du fichier « ${fileName} » n'est pas autorisé (PDF, PNG, JPEG, Office, ZIP ou texte).`,
    );
  }
  const declared = file.declaredMimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (declared !== '' && !type.declared.includes(declared)) {
    return reject('ATTACHMENT_CONTENT_MISMATCH', `Le type du fichier « ${fileName} » ne correspond pas à son extension.`);
  }
  if (detectKind(file.buffer) !== type.kind) {
    return reject('ATTACHMENT_CONTENT_MISMATCH', `Le contenu du fichier « ${fileName} » ne correspond pas à son extension.`);
  }
  return { fileName, mimeType: type.mime, sizeBytes: file.buffer.length };
}
