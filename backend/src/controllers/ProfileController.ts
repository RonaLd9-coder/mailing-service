import type { NextFunction, Request, Response } from 'express';
import { requireUser } from '../middlewares/authenticate';
import { prisma } from '../repositories/prismaClient';
import { ValidationError } from '../utils/errors';
import type { AuditRecorder } from '../services/AuditService';
export class ProfileController {
  constructor(private readonly audit?: AuditRecorder) {}
  get = async (req: Request, res: Response, next: NextFunction) => { try { const user = await prisma.user.findUnique({ where: { id: requireUser(req).id }, select: { id: true, email: true, firstName: true, lastName: true, signature: true } }); if (!user) throw new Error('Compte introuvable.'); res.json({ user }); } catch (error) { next(error); } };
  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const signature = req.body.signature;
      if (typeof signature !== 'string' || signature.length > 2000) throw new ValidationError([{ path: 'signature', message: 'La signature doit être un texte de 2 000 caractères maximum.' }]);
      const user = await prisma.user.update({ where: { id: requireUser(req).id }, data: { signature: signature.trim() || null }, select: { id: true, signature: true } });
      await this.audit?.record({ actorId: user.id, action: 'PROFILE_SIGNATURE_UPDATED', entityType: 'User', entityId: user.id, metadata: { signatureLength: user.signature?.length ?? 0 }, ip: req.ip ?? null });
      res.json({ profile: user });
    } catch (error) { next(error); }
  };
}
