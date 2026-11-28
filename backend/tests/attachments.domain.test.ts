import {
  checkAttachment,
  detectKind,
  fixMulterFileName,
  MAX_ATTACHMENT_BYTES,
  sanitizeFileName,
} from '../src/domain/attachments';
import { AppError } from '../src/utils/errors';

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(50, 'x')]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(20)]);
const OLE = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(20)]);
const TEXT = Buffer.from('Bonjour\nça va ?', 'utf8');
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(30)]);

function check(originalName: string, buffer: Buffer, declaredMimeType = 'application/octet-stream') {
  return checkAttachment({ originalName, declaredMimeType, buffer });
}

function failure(run: () => unknown): AppError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('Une erreur était attendue');
}

describe('formats autorisés (RG14)', () => {
  it.each([
    ['rapport.pdf', PDF, 'application/pdf', 'application/pdf'],
    ['photo.png', PNG, 'image/png', 'image/png'],
    ['photo.JPG', JPEG, 'image/jpeg', 'image/jpeg'],
    ['photo.jpeg', JPEG, 'image/jpeg', 'image/jpeg'],
    ['archive.zip', ZIP, 'application/x-zip-compressed', 'application/zip'],
    ['cours.docx', ZIP, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['notes.xlsx', ZIP, 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['expose.pptx', ZIP, '', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    ['ancien.doc', OLE, 'application/msword', 'application/msword'],
    ['ancien.xls', OLE, 'application/vnd.ms-excel', 'application/vnd.ms-excel'],
    ['ancien.ppt', OLE, 'application/vnd.ms-powerpoint', 'application/vnd.ms-powerpoint'],
    ['lisez-moi.txt', TEXT, 'text/plain; charset=utf-8', 'text/plain'],
    ['notes.csv', TEXT, 'application/vnd.ms-excel', 'text/csv'],
  ])('accepte %s', (name, buffer, declared, expectedMime) => {
    expect(check(name, buffer, declared)).toEqual({ fileName: name, mimeType: expectedMime, sizeBytes: buffer.length });
  });

  it('enregistre le type canonique, jamais celui annoncé', () => {
    expect(check('a.pdf', PDF, 'application/x-pdf').mimeType).toBe('application/pdf');
  });
});

describe('fichiers refusés', () => {
  it.each(['virus.exe', 'page.html', 'image.svg', 'script.js', 'tache.bat', 'macro.docm', 'sans-extension', 'a.pdf.exe'])(
    'extension non autorisée : %s',
    (name) => {
      const error = failure(() => check(name, PDF));
      expect(error.statusCode).toBe(422);
      expect(error.code).toBe('ATTACHMENT_TYPE_NOT_ALLOWED');
    },
  );

  it('un exécutable renommé en .pdf est refusé (signature)', () => {
    expect(failure(() => check('facture.pdf', EXE)).code).toBe('ATTACHMENT_CONTENT_MISMATCH');
  });

  it.each([
    ['photo.jpg', PNG],
    ['photo.png', JPEG],
    ['doc.docx', OLE],
    ['doc.doc', ZIP],
    ['notes.txt', PDF],
    ['notes.csv', ZIP],
    ['archive.zip', TEXT],
    ['binaire.txt', Buffer.from([0x41, 0x00, 0x42])],
  ])('contenu qui ne correspond pas à l\'extension : %s', (name, buffer) => {
    expect(failure(() => check(name, buffer)).code).toBe('ATTACHMENT_CONTENT_MISMATCH');
  });

  it('type annoncé incompatible (un .pdf annoncé comme text/html)', () => {
    expect(failure(() => check('a.pdf', PDF, 'text/html')).code).toBe('ATTACHMENT_CONTENT_MISMATCH');
    expect(failure(() => check('a.png', PNG, 'application/pdf')).code).toBe('ATTACHMENT_CONTENT_MISMATCH');
  });

  it('fichier vide', () => {
    expect(failure(() => check('vide.txt', Buffer.alloc(0))).code).toBe('ATTACHMENT_EMPTY');
  });

  it('plus de 10 Mo → 413 ; exactement 10 Mo accepté', () => {
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(MAX_ATTACHMENT_BYTES - 5, 'a')]);
    expect(check('pile.pdf', big).sizeBytes).toBe(MAX_ATTACHMENT_BYTES);
    const error = failure(() => check('trop.pdf', Buffer.concat([big, Buffer.from('a')])));
    expect(error.statusCode).toBe(413);
    expect(error.code).toBe('ATTACHMENT_TOO_LARGE');
  });

  it('le message d\'erreur nomme le fichier', () => {
    const error = failure(() => check('virus.exe', EXE));
    expect(error.message).toContain('virus.exe');
    expect(error.details).toEqual({ fileName: 'virus.exe' });
  });
});

describe('detectKind', () => {
  it('reconnaît chaque famille et refuse un binaire inconnu', () => {
    expect([PDF, PNG, JPEG, ZIP, OLE, TEXT].map(detectKind)).toEqual(['pdf', 'png', 'jpeg', 'zip', 'ole2', 'text']);
    expect(detectKind(Buffer.from([0x00, 0x01, 0x02]))).toBeNull();
    expect(detectKind(Buffer.alloc(0))).toBeNull();
  });
});

describe('sanitizeFileName', () => {
  it.each([
    ['../../etc/passwd.txt', 'passwd.txt'],
    ['C:\\Users\\awa\\rapport.pdf', 'rapport.pdf'],
    ['  rapport   final .pdf ', 'rapport final.pdf'],
    ['a<b>:c"d|e?f*.pdf', 'a_b__c_d_e_f_.pdf'],
    ['rapport\u0000\r\n.pdf', 'rapport.pdf'],
    ['.htaccess.txt', 'htaccess.txt'],
    ['.pdf', 'fichier.pdf'],
    ['rapport\u202egpj.exe', 'rapportgpj.exe'],
  ])('%j devient %j', (input, expected) => {
    expect(sanitizeFileName(input)).toBe(expected);
  });

  it('tronque les noms très longs en gardant l\'extension', () => {
    const name = sanitizeFileName(`${'a'.repeat(400)}.pdf`);
    expect(name).toHaveLength(150);
    expect(name.endsWith('.pdf')).toBe(true);
  });

  it('garde les accents et les caractères non latins', () => {
    expect(sanitizeFileName('Résumé été – 日本語.pdf')).toBe('Résumé été – 日本語.pdf');
  });
});

describe('fixMulterFileName', () => {
  it('rétablit un nom UTF-8 lu en latin1', () => {
    const garbled = Buffer.from('rapport été.pdf', 'utf8').toString('latin1');
    expect(garbled).not.toBe('rapport été.pdf');
    expect(fixMulterFileName(garbled)).toBe('rapport été.pdf');
  });

  it('laisse intacts un nom ASCII, un nom déjà correct et un nom latin1 authentique', () => {
    expect(fixMulterFileName('rapport.pdf')).toBe('rapport.pdf');
    expect(fixMulterFileName('日本語.pdf')).toBe('日本語.pdf');
    expect(fixMulterFileName('caf\u00e9')).toBe('caf\u00e9');
  });
});
