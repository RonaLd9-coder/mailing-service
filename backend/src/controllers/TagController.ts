import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { CreateTagInput, ListTagsQuery, UpdateTagInput } from '../schemas/tag.schema';
import type { TagService } from '../services/TagService';

export class TagController {
  constructor(private readonly tagService: TagService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ tags: await this.tagService.list(req.query as unknown as ListTagsQuery) });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tag = await this.tagService.create(requireUser(req), req.body as CreateTagInput, req.ip ?? null);
      res.status(201).json({ tag });
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tag = await this.tagService.update(
        requireUser(req),
        String(req.params.id ?? ''),
        req.body as UpdateTagInput,
        req.ip ?? null,
      );
      res.json({ tag });
    } catch (error) {
      next(error);
    }
  };

  delete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.tagService.delete(requireUser(req), String(req.params.id ?? ''), req.ip ?? null);
      res.json(result);
    } catch (error) {
      next(error);
    }
  };
}
