import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { CreateBanInput, ListBansQuery } from '../schemas/ban.schema';
import type { BanService } from '../services/BanService';

export class BanController {
  constructor(private readonly banService: BanService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json(await this.banService.list(requireUser(req), req.query as unknown as ListBansQuery));
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ban = await this.banService.create(requireUser(req), req.body as CreateBanInput, req.ip ?? null);
      res.status(201).json({ ban });
    } catch (error) {
      next(error);
    }
  };

  lift = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ ban: await this.banService.lift(requireUser(req), String(req.params.id ?? ''), req.ip ?? null) });
    } catch (error) {
      next(error);
    }
  };

  /** Le bannissement en cours de l'utilisateur connecté (null s'il n'est pas banni). */
  mine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ ban: await this.banService.myBan(requireUser(req)) });
    } catch (error) {
      next(error);
    }
  };
}
