import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { ValidationDecisionBody, ValidationListQuery } from '../schemas/validation.schema';
import type { ValidationService } from '../services/ValidationService';

export class ValidationController {
  constructor(private readonly service: ValidationService) {}

  listPending = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = req.query as unknown as ValidationListQuery;
      res.json(await this.service.listPending(requireUser(req), query.page, query.pageSize));
    } catch (error) { next(error); }
  };

  getCorrection = async (req: Request, res: Response, next: NextFunction): Promise<void> => { try { res.json(await this.service.getCorrection(requireUser(req), String(req.params.id ?? ''))); } catch (error) { next(error); } };
  updateCorrection = async (req: Request, res: Response, next: NextFunction): Promise<void> => { try { res.json(await this.service.updateCorrection(requireUser(req), String(req.params.id ?? ''), req.body)); } catch (error) { next(error); } };
  resubmit = async (req: Request, res: Response, next: NextFunction): Promise<void> => { try { res.json(await this.service.resubmit(requireUser(req), String(req.params.id ?? ''))); } catch (error) { next(error); } };

  decide = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = req.body as ValidationDecisionBody;
      const reason = 'reason' in body ? body.reason : null;
      res.json({ decision: await this.service.decide(requireUser(req), String(req.params.id ?? ''), body.decision, reason, req.ip ?? null) });
    } catch (error) { next(error); }
  };
}
