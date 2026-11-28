import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AdminController } from '../controllers/AdminController';
import { requireRole } from '../middlewares/requireRole';
import { validateBody, validateParams } from '../middlewares/validate';
const settingsSchema = z.record(z.string(), z.number().finite().max(1000000)).superRefine((values, ctx) => { for (const [key, value] of Object.entries(values)) { if (key !== 'quotaTimezoneOffsetMinutes' && value < 0) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'La valeur doit être positive ou nulle.' }); if (key === 'quotaTimezoneOffsetMinutes' && (value < -720 || value > 840 || !Number.isInteger(value))) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'Décalage horaire invalide.' }); if (key === 'filterUppercaseRatio' && value > 1) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'Le ratio doit être compris entre 0 et 1.' }); } });
const idSchema = z.object({ id: z.string().uuid() });
export function createAdminRouter(controller: AdminController, authenticate: RequestHandler) {
  const router = Router(); router.use(authenticate);
  router.get('/statistics', requireRole('ADMIN', 'ADMINISTRATION'), controller.statistics);
  router.get('/audit', requireRole('ADMIN'), controller.audit);
  router.get('/settings', requireRole('ADMIN'), controller.settings);
  router.patch('/settings', requireRole('ADMIN'), validateBody(settingsSchema), controller.updateSettings);
  router.get('/messages', requireRole('ADMIN'), controller.messages);
  router.get('/messages/:id', requireRole('ADMIN'), validateParams(idSchema), controller.message);
  return router;
}
