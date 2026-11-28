import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { DirectoryUsersQuery, RecipientsBody } from '../schemas/directory.schema';
import type { DirectoryService } from '../services/DirectoryService';

export class DirectoryController {
  constructor(private readonly directoryService: DirectoryService) {}

  users = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = req.query as unknown as DirectoryUsersQuery;
      const users = await this.directoryService.searchUsers(requireUser(req), query.q, query.limit);
      // Jamais d'adresse e-mail dans l'annuaire : seulement ce qu'il faut pour reconnaître la personne.
      res.json({
        users: users.map((user) => ({
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          roles: user.roles,
          tags: user.tags,
        })),
      });
    } catch (error) {
      next(error);
    }
  };

  groups = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ groups: await this.directoryService.listGroups(requireUser(req)) });
    } catch (error) {
      next(error);
    }
  };

  resolve = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json(await this.directoryService.resolveRecipients(requireUser(req), req.body as RecipientsBody));
    } catch (error) {
      next(error);
    }
  };
}
