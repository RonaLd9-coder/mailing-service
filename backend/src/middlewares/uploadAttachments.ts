import type { RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { MAX_ATTACHMENT_BYTES } from '../domain/attachments';
import { AppError, ValidationError } from '../utils/errors';

/** Au plus 10 fichiers par requête : l'ensemble est gardé en mémoire le temps du contrôle. */
export const MAX_FILES_PER_REQUEST = 10;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: MAX_FILES_PER_REQUEST, fields: 0, parts: MAX_FILES_PER_REQUEST + 1 },
});

/**
 * Reçoit des fichiers (champ « files ») en mémoire et convertit les erreurs de Multer en erreurs API.
 * Le type et le contenu de chaque fichier sont contrôlés ensuite par AttachmentService.
 */
export const uploadAttachments: RequestHandler = (req, res, next) => {
  upload.array('files', MAX_FILES_PER_REQUEST)(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        next(new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Un fichier dépasse 10 Mo.'));
        return;
      }
      next(
        new ValidationError([
          { path: 'files', message: `Envoi invalide : ${MAX_FILES_PER_REQUEST} fichiers au maximum, dans le champ « files ».` },
        ]),
      );
      return;
    }
    next(error);
  });
};
