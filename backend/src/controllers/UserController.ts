import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type {
  CreateUserInput,
  ImportUsersQuery,
  ListUsersQuery,
  UpdateUserInput,
} from '../schemas/user.schema';
import type { UserService } from '../services/UserService';
import { ValidationError } from '../utils/errors';

function clientIp(req: Request): string | null {
  return req.ip ?? null;
}

function idParam(req: Request): string {
  return String(req.params.id ?? '');
}

export class UserController {
  constructor(private readonly userService: UserService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json(await this.userService.list(requireUser(req), req.query as unknown as ListUsersQuery));
    } catch (error) {
      next(error);
    }
  };

  get = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ user: await this.userService.get(requireUser(req), idParam(req)) });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.userService.create(requireUser(req), req.body as CreateUserInput, clientIp(req));
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  importUsers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.file) {
        throw new ValidationError([{ path: 'file', message: 'Fichier CSV manquant (champ « file »).' }]);
      }
      const result = await this.userService.importCsv(
        requireUser(req),
        req.file.buffer,
        req.query as unknown as ImportUsersQuery,
        clientIp(req),
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.userService.update(
        requireUser(req),
        idParam(req),
        req.body as UpdateUserInput,
        clientIp(req),
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  };

  disable = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ user: await this.userService.disable(requireUser(req), idParam(req), clientIp(req)) });
    } catch (error) {
      next(error);
    }
  };

  enable = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ user: await this.userService.enable(requireUser(req), idParam(req), clientIp(req)) });
    } catch (error) {
      next(error);
    }
  };

  /** UC03 : (ré)envoie une invitation. L'e-mail part en arrière-plan : réponse 202. */
  sendInvitation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { expiresAt } = await this.userService.resendInvitation(requireUser(req), idParam(req), clientIp(req));
      res.status(202).json({ invitationExpiresAt: expiresAt.toISOString() });
    } catch (error) {
      next(error);
    }
  };
}
