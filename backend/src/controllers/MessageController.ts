import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type {
  CreateDraftBody,
  DraftBody,
  ReplyBody,
  MailboxQuery,
  ReplySuggestionQuery,
  SendMessageBody,
} from '../schemas/message.schema';
import type { MessageService } from '../services/MessageService';

function id(req: Request): string {
  return String(req.params.id ?? '');
}

export class MessageController {
  constructor(private readonly messageService: MessageService) {}

  listMailbox = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json(await this.messageService.listMailbox(requireUser(req), req.query as unknown as MailboxQuery));
    } catch (error) {
      next(error);
    }
  };

  setStarred = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.messageService.setStarred(requireUser(req), id(req), req.body.isStarred);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  moveToTrash = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.messageService.moveToTrash(requireUser(req), id(req));
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  restoreFromTrash = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.messageService.restoreFromTrash(requireUser(req), id(req));
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  permanentlyDeleteFromTrash = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.messageService.permanentlyDeleteFromTrash(requireUser(req), id(req));
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  getMessage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json(await this.messageService.getMessage(requireUser(req), id(req)));
    } catch (error) {
      next(error);
    }
  };

  createDraft = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { replyToId, subject, bodyHtml, to, cc, bcc } = req.body as CreateDraftBody;
      const draft = await this.messageService.createDraft(requireUser(req), {
        subject,
        bodyHtml,
        targets: { to, cc, bcc },
        replyToId,
      });
      res.status(201).json({ draft });
    } catch (error) {
      next(error);
    }
  };

  updateDraft = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { subject, bodyHtml, to, cc, bcc } = req.body as DraftBody;
      const draft = await this.messageService.updateDraft(requireUser(req), id(req), {
        subject,
        bodyHtml,
        targets: { to, cc, bcc },
      });
      res.json({ draft });
    } catch (error) {
      next(error);
    }
  };

  deleteDraft = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.messageService.deleteDraft(requireUser(req), id(req));
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };

  send = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { subject, bodyHtml, to, cc, bcc, draftId } = req.body as SendMessageBody;
      const result = await this.messageService.send(requireUser(req), {
        subject,
        bodyHtml,
        targets: { to, cc, bcc },
        draftId,
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  replySuggestion = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { mode } = req.query as unknown as ReplySuggestionQuery;
      res.json(await this.messageService.replySuggestion(requireUser(req), id(req), mode));
    } catch (error) {
      next(error);
    }
  };

  reply = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { subject, bodyHtml, to, cc, bcc, draftId } = req.body as ReplyBody;
      const result = await this.messageService.reply(requireUser(req), id(req), {
        subject,
        bodyHtml,
        targets: { to, cc, bcc },
        draftId,
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };
}
