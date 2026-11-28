import type { AdminRepository } from '../repositories/AdminRepository';
import type { AuditRecorder } from './AuditService';
import type { PublicUser } from './AuthService';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/errors';

const EDITABLE_SETTINGS = new Set(['validationExpiryHours', 'autoBanThreshold', 'autoBanWindowHours', 'autoBanDurationHours', 'studentMaxRecipients', 'filterMaxLinks', 'filterUppercaseRatio', 'filterDuplicateWindowMinutes', 'globalEmailCap', 'quotaTimezoneOffsetMinutes']);

export class AdminService {
  constructor(private readonly repo: AdminRepository, private readonly audit: AuditRecorder) {}
  private admin(actor: PublicUser) { if (!actor.roles.includes('ADMIN')) throw new ForbiddenError(); }
  async auditLog(actor: PublicUser, input: { page: number; pageSize: number; action?: string }) { this.admin(actor); return this.repo.listAudit(input); }
  async settings(actor: PublicUser) { this.admin(actor); return this.repo.getSettings(); }
  async updateSettings(actor: PublicUser, values: Record<string, number>, ip: string | null) {
    this.admin(actor);
    const entries = Object.entries(values);
    if (!entries.length || entries.some(([key, value]) => !EDITABLE_SETTINGS.has(key) || typeof value !== 'number' || !Number.isFinite(value) || (key !== 'quotaTimezoneOffsetMinutes' && value < 0) || value > 1000000 || (key === 'filterUppercaseRatio' && value > 1))) {
      throw new ValidationError([{ path: 'settings', message: 'Un ou plusieurs paramètres sont invalides.' }]);
    }
    if (values.quotaTimezoneOffsetMinutes !== undefined && (!Number.isInteger(values.quotaTimezoneOffsetMinutes) || values.quotaTimezoneOffsetMinutes < -720 || values.quotaTimezoneOffsetMinutes > 840)) throw new ValidationError([{ path: 'quotaTimezoneOffsetMinutes', message: 'Le décalage horaire doit être compris entre -720 et 840 minutes.' }]);
    const updated = await this.repo.updateSettings(values);
    await this.audit.record({ actorId: actor.id, action: 'SYSTEM_SETTINGS_UPDATED', entityType: 'SystemSetting', metadata: { keys: Object.keys(values) }, ip });
    return updated;
  }
  async statistics(actor: PublicUser) { if (!actor.roles.some((r) => r === 'ADMIN' || r === 'ADMINISTRATION')) throw new ForbiddenError(); return this.repo.statistics(); }
  async adminMessages(actor: PublicUser, input: { page: number; pageSize: number; q?: string }, ip: string | null = null) {
    this.admin(actor);
    await this.audit.record({ actorId: actor.id, action: 'ADMIN_MESSAGE_LIST', entityType: 'Message', entityId: null, metadata: { q: input.q ?? null, page: input.page }, ip });
    return this.repo.listAllMessages(input);
  }
  async adminMessage(actor: PublicUser, id: string, ip: string | null) {
    this.admin(actor);
    const row = await this.repo.getAnyMessage(id);
    if (!row) throw new NotFoundError('Message introuvable.');
    if (row.senderId !== actor.id) await this.audit.record({ actorId: actor.id, action: 'ADMIN_MESSAGE_READ', entityType: 'Message', entityId: id, metadata: { senderId: row.senderId }, ip });
    return row;
  }
}
