import type { NextFunction, Request, Response } from 'express';
import type { RoleCode } from '../domain/roles';
import { requireUser } from '../middlewares/authenticate';
import type { UserAssignmentService } from '../services/UserAssignmentService';

export class UserAssignmentController {
  constructor(private readonly service: UserAssignmentService) {}

  addRole = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { role } = req.body as { role: RoleCode };
      res.json({ user: await this.service.addRole(requireUser(req), String(req.params.id), role, req.ip ?? null) });
    } catch (error) {
      next(error);
    }
  };

  removeRole = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.service.removeRole(
        requireUser(req),
        String(req.params.id),
        String(req.params.roleCode) as RoleCode,
        req.ip ?? null,
      );
      res.json({ user });
    } catch (error) {
      next(error);
    }
  };

  addTag = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tagId } = req.body as { tagId: string };
      res.json({ user: await this.service.addTag(requireUser(req), String(req.params.id), tagId, req.ip ?? null) });
    } catch (error) {
      next(error);
    }
  };

  removeTag = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.service.removeTag(
        requireUser(req),
        String(req.params.id),
        String(req.params.tagId),
        req.ip ?? null,
      );
      res.json({ user });
    } catch (error) {
      next(error);
    }
  };
}
