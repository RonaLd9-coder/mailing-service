import type { NextFunction, Request, Response } from 'express';
import { pipeline } from 'node:stream';
import { fixMulterFileName } from '../domain/attachments';
import { requireUser } from '../middlewares/authenticate';
import type { AttachmentService } from '../services/AttachmentService';

export class AttachmentController {
  constructor(private readonly attachmentService: AttachmentService) {}

  upload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const files = ((req.files as Express.Multer.File[] | undefined) ?? []).map((file) => ({
        originalName: fixMulterFileName(file.originalname),
        declaredMimeType: file.mimetype,
        buffer: file.buffer,
      }));
      const attachments = await this.attachmentService.upload(requireUser(req), String(req.params.id), files);
      res.status(201).json({ attachments });
    } catch (error) {
      next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.attachmentService.remove(requireUser(req), String(req.params.id), String(req.params.attachmentId));
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  download = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const file = await this.attachmentService.download(
        requireUser(req),
        String(req.params.id),
        String(req.params.attachmentId),
      );
      // Toujours en téléchargement (jamais affiché dans la page) et sans deviner le type : pas de script exécutable.
      res.attachment(file.fileName);
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Length', String(file.sizeBytes));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      pipeline(file.stream, res, (error) => {
        if (error && !res.headersSent) {
          next(error);
        }
      });
    } catch (error) {
      next(error);
    }
  };
}
