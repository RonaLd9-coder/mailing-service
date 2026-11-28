import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { QuotaService } from '../services/QuotaService';
import { ForbiddenError } from '../utils/errors';
import type { RoleCode } from '../domain/roles';
export class QuotaController {
  constructor(private readonly service: QuotaService) {}
  private admin(req: Request) { if (!requireUser(req).roles.includes('ADMIN')) throw new ForbiddenError(); }
  list = async (req: Request, res: Response, next: NextFunction) => { try { this.admin(req); res.json({ items: await this.service.listPolicies() }); } catch (e) { next(e); } };
  setRole = async (req: Request, res: Response, next: NextFunction) => { try { this.admin(req); const b = req.body; res.json(await this.service.setRolePolicy(req.params.role as RoleCode, b.maxMessagesPerDay, b.maxRecipientsPerDay, requireUser(req).id)); } catch (e) { next(e); } };
  getGlobal = async (req: Request, res: Response, next: NextFunction) => { try { this.admin(req); res.json(await this.service.getGlobalPolicy()); } catch (e) { next(e); } };
  setGlobal = async (req: Request, res: Response, next: NextFunction) => { try { this.admin(req); res.json(await this.service.setGlobalCap(req.body.globalEmailCap, req.body.timezoneOffsetMinutes, requireUser(req).id)); } catch (e) { next(e); } };
  setUser = async (req: Request, res: Response, next: NextFunction) => {
    try {
      this.admin(req);
      const b = req.body;
      res.json(
        await this.service.setUserPolicy(
          req.params.userId!,
          b.maxMessagesPerDay,
          b.maxRecipientsPerDay,
          requireUser(req).id
        )
      );
    } catch (e) {
      next(e);
    }
  };

  clearUser = async (req: Request, res: Response, next: NextFunction) => {
    try {
      this.admin(req);
      await this.service.clearUserPolicy(
        req.params.userId!,
        requireUser(req).id
      );
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  };

  usage = async (req: Request, res: Response, next: NextFunction) => {
    try {
      this.admin(req);
      res.json(await this.service.getUsage(req.params.userId!));
    } catch (e) {
      next(e);
    }
  };
}
