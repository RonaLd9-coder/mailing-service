import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { AuditRecorder } from '../services/AuditService';
import type { MessageService } from '../services/MessageService';

export class AnnouncementController {
  constructor(private readonly messages: MessageService, private readonly audit: AuditRecorder) {}

  publish = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { subject, bodyHtml, to, cc, bcc } = req.body;
      const actor = requireUser(req);
      const result = await this.messages.sendAnnouncement(actor, { subject, bodyHtml, targets: { to, cc, bcc } });
      await this.audit.record({ actorId: actor.id, action: 'ANNOUNCEMENT_PUBLISHED', entityType: 'Message', entityId: result.message.id, metadata: { recipientCount: result.recipientCount }, ip: req.ip ?? null });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };
}
