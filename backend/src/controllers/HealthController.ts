import type { NextFunction, Request, Response } from 'express';
import type { HealthService } from '../services/HealthService';

export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  get = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const report = await this.healthService.check();
      res.status(report.status === 'ok' ? 200 : 503).json(report);
    } catch (error) {
      next(error);
    }
  };
}