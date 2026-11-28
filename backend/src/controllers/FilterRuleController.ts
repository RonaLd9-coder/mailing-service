import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { FilterRuleService } from '../services/FilterRuleService';
export class FilterRuleController {
  constructor(private readonly service: FilterRuleService) {}
  list = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ items: await this.service.list(requireUser(req)) }); } catch (error) { next(error); } };
  create = async (req: Request, res: Response, next: NextFunction) => { try { res.status(201).json({ item: await this.service.create(requireUser(req), req.body, req.ip ?? null) }); } catch (error) { next(error); } };
  update = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ item: await this.service.update(requireUser(req), String(req.params.id ?? ''), req.body, req.ip ?? null) }); } catch (error) { next(error); } };
  delete = async (req: Request, res: Response, next: NextFunction) => { try { await this.service.delete(requireUser(req), String(req.params.id ?? ''), req.ip ?? null); res.status(204).end(); } catch (error) { next(error); } };
}
