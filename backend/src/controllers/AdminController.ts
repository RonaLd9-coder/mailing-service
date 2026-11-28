import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { AdminService } from '../services/AdminService';
export class AdminController {
  constructor(private readonly service: AdminService) {}
  audit = async (req: Request, res: Response, next: NextFunction) => { try { res.json(await this.service.auditLog(requireUser(req), { page: Math.max(1, Number(req.query.page) || 1), pageSize: Math.min(100, Math.max(1, Number(req.query.pageSize) || 25)), action: typeof req.query.action === 'string' ? req.query.action : undefined })); } catch (e) { next(e); } };
  settings = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ settings: await this.service.settings(requireUser(req)) }); } catch (e) { next(e); } };
  updateSettings = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ settings: await this.service.updateSettings(requireUser(req), req.body as Record<string, number>, req.ip ?? null) }); } catch (e) { next(e); } };
  statistics = async (req: Request, res: Response, next: NextFunction) => { try { res.json(await this.service.statistics(requireUser(req))); } catch (e) { next(e); } };
  messages = async (req: Request, res: Response, next: NextFunction) => { try { res.json(await this.service.adminMessages(requireUser(req), { page: Math.max(1, Number(req.query.page) || 1), pageSize: Math.min(50, Math.max(1, Number(req.query.pageSize) || 20)), q: typeof req.query.q === 'string' ? req.query.q : undefined })); } catch (e) { next(e); } };
  message = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ message: await this.service.adminMessage(requireUser(req), String(req.params.id), req.ip ?? null) }); } catch (e) { next(e); } };
}
