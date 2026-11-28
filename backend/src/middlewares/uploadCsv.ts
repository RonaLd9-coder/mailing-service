import type { RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { AppError, ValidationError } from '../utils/errors';

export const MAX_CSV_BYTES = 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CSV_BYTES, files: 1, fields: 10, parts: 12 },
  fileFilter: (_req, file, callback) => {
    if (/\.csv$/i.test(file.originalname)) {
      callback(null, true);
      return;
    }
    callback(new ValidationError([{ path: 'file', message: 'Le fichier doit avoir l\'extension .csv.' }]));
  },
});

/** Reçoit un seul fichier CSV (champ « file ») en mémoire et convertit les erreurs de Multer en erreurs API. */
export const uploadCsv: RequestHandler = (req, res, next) => {
  upload.single('file')(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        next(new AppError(413, 'FILE_TOO_LARGE', 'Le fichier dépasse 1 Mo.'));
        return;
      }
      next(new ValidationError([{ path: 'file', message: 'Envoi du fichier invalide (un seul fichier, champ « file »).' }]));
      return;
    }
    next(error);
  });
};
