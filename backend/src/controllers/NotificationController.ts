import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { NotificationService } from '../services/NotificationService';
import { NotFoundError } from '../utils/errors';
export class NotificationController {
  constructor(private readonly service: NotificationService) {}
  list = async (req: Request, res: Response, next: NextFunction) => { try { const page = Math.max(1, Number(req.query.page) || 1); const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 20)); res.json(await this.service.list(requireUser(req).id, page, pageSize)); } catch (e) { next(e); } };
  read = async (req: Request, res: Response, next: NextFunction) => { try { if (!(await this.service.markRead(requireUser(req).id, String(req.params.id)))) throw new NotFoundError('Notification introuvable.'); res.status(204).end(); } catch (e) { next(e); } };
  readAll = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ updated: await this.service.markAllRead(requireUser(req).id) }); } catch (e) { next(e); } };
}
