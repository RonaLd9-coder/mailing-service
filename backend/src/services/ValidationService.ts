import { logger } from '../config/logger';
import type { ValidationDecision, ValidationStore } from '../repositories/ValidationRepository';
import type { EmailJobPublisher } from '../jobs/emailJobs';
import { ForbiddenError, ConflictError, NotFoundError, UnprocessableError } from '../utils/errors';
import type { PublicUser } from './AuthService';
import type { AuditRecorder } from './AuditService';
import type { RejectionObserver } from './BanService';
import type { AutoFilterService } from './AutoFilterService';
import type { QuotaService } from './QuotaService';
import type { NotificationService } from './NotificationService';
import { htmlToText, normalizeSubject, sanitizeMessageHtml, contentHash } from '../utils/sanitize';
import { requiresValidation, VALIDATION_TTL_MS } from '../domain/validation';

export class ValidationService {
  constructor(
    private readonly store: ValidationStore,
    private readonly publisher: Pick<EmailJobPublisher, 'enqueueMessage'>,
    private readonly audit: AuditRecorder,
    private readonly rejections: RejectionObserver,
    private readonly clock: () => Date = () => new Date(),
    private readonly autoFilter?: AutoFilterService,
    private readonly quotas?: QuotaService,
    private readonly notifications?: NotificationService,
    private readonly bans?: { assertNotBanned(userId: string): Promise<void> },
  ) {}

  async listPending(actor: PublicUser, page: number, pageSize: number) {
    this.assertAdmin(actor);
    const result = await this.store.listPending((page - 1) * pageSize, pageSize);
    return { ...result, page, pageSize };
  }

  async decide(actor: PublicUser, messageId: string, decision: ValidationDecision, reason: string | null, ip: string | null) {
    this.assertAdmin(actor);
    if (decision === 'REJECTED' && !reason?.trim()) throw new ConflictError('REJECTION_REASON_REQUIRED', 'Le motif du rejet est obligatoire.');
    if (decision === 'CHANGES_REQUESTED' && !reason?.trim()) throw new ConflictError('CHANGE_COMMENT_REQUIRED', 'Le commentaire est obligatoire.');
    const now = this.clock();
    const senderId = await this.store.decide({ messageId, reviewerId: actor.id, decision, reason: reason?.trim() || null, now });
    if (!senderId) throw new NotFoundError('Demande de validation introuvable ou déjà traitée.');
    await this.audit.record({ actorId: actor.id, action: `VALIDATION_${decision}`, entityType: 'Message', entityId: messageId, metadata: { decision, reason: reason?.trim() || null }, ip });
    if (decision === 'APPROVED') {
      let banned = false;
      try { await this.bans?.assertNotBanned(senderId); } catch { banned = true; }
      let reserved = !banned;
      if (this.quotas && !banned) {
        const message = await this.store.getEditableForQuota?.(messageId);
        reserved = message ? await this.quotas.reserve(messageId, senderId, message.roles, message.recipientCount, now) : false;
      }
      if (reserved) {
        if (this.quotas) {
          const moved = await this.store.setMessageStatus?.(messageId, 'PENDING_QUOTA', 'SENDING');
          if (moved === false) { logger.warn('Le message approuvé a déjà été libéré par le scheduler', { messageId }); return { messageId, status: decision, decidedAt: now }; }
        }
        try { await this.publisher.enqueueMessage({ messageId }); }
        catch (error) { logger.error('Impossible de mettre le message approuvé dans la file', { messageId, error: error instanceof Error ? error.message : String(error) }); }
      } else if (!banned) {
        await this.notifications?.notify(senderId, 'QUOTA_REACHED', 'Quota atteint', 'Votre message approuvé est en attente de disponibilité du quota.', { messageId });
      }
      const approvedText = reserved
        ? 'Votre message a été approuvé et part en envoi.'
        : banned
          ? 'Votre message a été approuvé mais attend la fin de votre bannissement.'
          : 'Votre message a été approuvé et attend la disponibilité du quota.';
      await this.notifications?.notify(senderId, 'MESSAGE_APPROVED', 'Message approuvé', approvedText, { messageId });
    
    }else if (decision === 'REJECTED') {
      await this.rejections.onMessageRejected(senderId);
      await this.notifications?.notify(senderId, 'MESSAGE_REJECTED', 'Message rejeté', reason ?? 'Votre message a été rejeté.', { messageId });
    } else {
      await this.notifications?.notify(senderId, 'CHANGES_REQUESTED', 'Modification demandée', reason ?? 'Une modification est demandée.', { messageId });
    }
    return { messageId, status: decision, decidedAt: now };
  }

  async getCorrection(actor: PublicUser, messageId: string) {
    this.assertStudent(actor);
    const message = await this.store.getEditable?.(messageId, actor.id);
    if (!message) throw new NotFoundError('Message à corriger introuvable.');
    const latest = await this.store.getLatestDecision?.(messageId);
    return { id: message.id, subject: message.subject, bodyHtml: message.bodyHtml, bodyText: message.bodyText, status: message.status, recipients: message.recipients, decisionReason: latest?.decisionReason ?? null };
  }

  async updateCorrection(actor: PublicUser, messageId: string, input: { subject: string; bodyHtml: string }) {
    this.assertStudent(actor);
    await this.bans?.assertNotBanned(actor.id);
    const current = await this.store.getEditable?.(messageId, actor.id);
    if (!current) throw new NotFoundError('Message à corriger introuvable.');
    const subject = normalizeSubject(input.subject);
    if (!subject || subject.length > 200) throw new UnprocessableError('INVALID_SUBJECT', 'L’objet doit contenir entre 1 et 200 caractères.');
    const bodyHtml = sanitizeMessageHtml(input.bodyHtml);
    const bodyText = htmlToText(bodyHtml);
    if (!bodyText.trim()) throw new UnprocessableError('EMPTY_MESSAGE', 'Le corps du message est obligatoire.');
    const updated = await this.store.updateCorrection?.(messageId, actor.id, { subject, bodyHtml, bodyText, contentHash: contentHash(subject, bodyText) });
    if (!updated) throw new ConflictError('MESSAGE_NOT_EDITABLE', 'Ce message ne peut plus être modifié.');
    return { id: updated.id, subject: updated.subject, status: updated.status, updatedAt: updated.updatedAt };
  }

  async resubmit(actor: PublicUser, messageId: string) {
    this.assertStudent(actor);
    const message = await this.store.getEditable?.(messageId, actor.id);
    if (!message) throw new NotFoundError('Message à renvoyer introuvable.');
    const hash = contentHash(message.subject, message.bodyText);
    if (!this.autoFilter) throw new ConflictError('VALIDATION_FILTER_UNAVAILABLE', 'Le filtre automatique est indisponible.');
    const result = await this.autoFilter.evaluate({ senderId: actor.id, subject: message.subject, bodyHtml: message.bodyHtml, bodyText: message.bodyText, contentHash: hash, now: this.clock(), excludeMessageId: messageId });
    const now = this.clock();
    const changed = await this.store.resubmit?.({ messageId, senderId: actor.id, now, passed: result.passed, reasons: result.reasons });
    if (!changed) throw new ConflictError('MESSAGE_NOT_RESUBMITTABLE', 'Ce message ne peut plus être renvoyé.');
    await this.audit.record({ actorId: actor.id, action: 'VALIDATION_RESUBMITTED', entityType: 'Message', entityId: messageId, metadata: { filterPassed: result.passed, reasons: result.reasons } });
    if (!result.passed) {
      await this.rejections.onMessageRejected(actor.id);
      await this.notifications?.notify(actor.id, 'MESSAGE_REJECTED', 'Message rejeté automatiquement', result.reasons.map((r) => r.message).join(' '), { messageId });
      return { messageId, status: 'REJECTED', reasons: result.reasons };
    }
    await this.notifications?.notifyAdmins('VALIDATION_TO_REVIEW', 'Nouvelle demande de validation', 'Un message corrigé attend votre décision.', { messageId });
    return { messageId, status: 'PENDING_VALIDATION', expiresAt: new Date(now.getTime() + VALIDATION_TTL_MS) };
  }

  async expireOverdue() {
    const now = this.clock();
    const expired = await this.store.expireOverdue?.(now) ?? [];
    for (const item of expired) await this.notifications?.notify(item.senderId, 'MESSAGE_EXPIRED', 'Demande expirée', 'Votre message n’a pas été examiné dans les 24 heures. Vous pouvez le corriger puis le renvoyer.', { messageId: item.messageId });
    return expired.length;
  }

  private assertAdmin(actor: PublicUser): void { if (!actor.roles.includes('ADMIN')) throw new ForbiddenError(); }
  private assertStudent(actor: PublicUser): void { if (!requiresValidation(actor.roles)) throw new ForbiddenError(); }
}
