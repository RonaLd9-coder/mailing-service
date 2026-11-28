import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import type { FolderService } from '../services/FolderService';
export class FolderController {
  constructor(private readonly folders: FolderService) {}
  list = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ folders: await this.folders.list(requireUser(req)) }); } catch (e) { next(e); } };
  create = async (req: Request, res: Response, next: NextFunction) => { try { res.status(201).json({ folder: await this.folders.create(requireUser(req), req.body.name) }); } catch (e) { next(e); } };
  rename = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ folder: await this.folders.rename(requireUser(req), String(req.params.id), req.body.name) }); } catch (e) { next(e); } };
  delete = async (req: Request, res: Response, next: NextFunction) => { try { await this.folders.delete(requireUser(req), String(req.params.id)); res.status(204).end(); } catch (e) { next(e); } };
  messages = async (req: Request, res: Response, next: NextFunction) => { try { const q = req.query as unknown as { page: number; pageSize: number }; res.json(await this.folders.listMessages(requireUser(req), String(req.params.id), q.page, q.pageSize)); } catch (e) { next(e); } };
  moveMessage = async (req: Request, res: Response, next: NextFunction) => { try { await this.folders.moveMessage(requireUser(req), String(req.params.messageId), req.body.folderId); res.status(204).end(); } catch (e) { next(e); } };
}
