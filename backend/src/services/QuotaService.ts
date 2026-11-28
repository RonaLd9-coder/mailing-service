import { prisma } from '../repositories/prismaClient';
import type { RoleCode } from '../domain/roles';
import { ConflictError, UnprocessableError } from '../utils/errors';
import type { NotificationService } from './NotificationService';
import type { AuditRecorder } from './AuditService';

export const DEFAULT_ROLE_QUOTAS: Record<RoleCode, { messages: number; recipients: number }> = {
  ELEVE: { messages: 10, recipients: 20 }, PROFESSEUR: { messages: 50, recipients: 300 },
  ADMINISTRATION: { messages: 100, recipients: 400 }, ADMIN: { messages: 100, recipients: 400 },
};
export const GLOBAL_RECIPIENT_CAP_KEY = 'globalEmailCap';
export const QUOTA_TIMEZONE_OFFSET_KEY = 'quotaTimezoneOffsetMinutes';
const DAY = 86_400_000;

export interface QuotaPolicyView { role: RoleCode | null; userId: string | null; maxMessagesPerDay: number; maxRecipientsPerDay: number }
function dayKey(now: Date, offsetMinutes: number): Date {
  const shifted = new Date(now.getTime() + offsetMinutes * 60_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

export class QuotaService {
  constructor(private readonly notifications: NotificationService, private readonly audit?: AuditRecorder, private readonly clock: () => Date = () => new Date()) {}

  private async limits(userId: string, roles: RoleCode[]) {
    const [userPolicy, rolePolicies, globalCapRow, offsetRow] = await Promise.all([
      prisma.quotaPolicy.findUnique({ where: { userId } }),
      prisma.quotaPolicy.findMany({ where: { role: { code: { in: roles } } }, include: { role: true } }),
      prisma.systemSetting.findUnique({ where: { key: GLOBAL_RECIPIENT_CAP_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: QUOTA_TIMEZONE_OFFSET_KEY } }),
    ]);
    let maxMessagesPerDay = 0, maxRecipientsPerDay = 0;
    if (userPolicy) { maxMessagesPerDay = userPolicy.maxMessagesPerDay; maxRecipientsPerDay = userPolicy.maxRecipientsPerDay; }
    else {
      for (const role of roles) {
        const policy = rolePolicies.find((p) => p.role?.code === role);
        const fallback = DEFAULT_ROLE_QUOTAS[role];
        maxMessagesPerDay = Math.max(maxMessagesPerDay, policy?.maxMessagesPerDay ?? fallback.messages);
        maxRecipientsPerDay = Math.max(maxRecipientsPerDay, policy?.maxRecipientsPerDay ?? fallback.recipients);
      }
    }
    const capValue = globalCapRow?.value;
    const offsetValue = offsetRow?.value;
    return { maxMessagesPerDay, maxRecipientsPerDay, globalCap: typeof capValue === 'number' && capValue >= 0 ? capValue : 450, offsetMinutes: typeof offsetValue === 'number' ? offsetValue : 180 };
  }

  async assertRecipientCeiling(userId: string, roles: RoleCode[], recipientCount: number) {
    const policy = await this.limits(userId, roles);
    if (recipientCount > policy.maxRecipientsPerDay) throw new UnprocessableError('RECIPIENTS_EXCEED_DAILY_LIMIT', 'Le nombre de destinataires de ce message dépasse à lui seul votre plafond journalier.');
    if (recipientCount > policy.globalCap) throw new UnprocessableError('RECIPIENTS_EXCEED_GLOBAL_LIMIT', 'Le nombre de destinataires dépasse le plafond global journalier.');
  }

  async reserve(messageId: string, userId: string, roles: RoleCode[], recipientCount: number, now = this.clock()): Promise<boolean> {
    const policy = await this.limits(userId, roles);
    const day = dayKey(now, policy.offsetMinutes);
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${userId}:${day.toISOString()}`}, 0))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`global:${day.toISOString()}`}, 0))`;
      const existing = await tx.quotaReservation.findUnique({ where: { messageId } });
      if (existing && existing.state !== 'RELEASED') return true;
      const usage = await tx.quotaUsage.upsert({ where: { userId_day: { userId, day } }, create: { userId, day }, update: {} });
      const global = await tx.globalQuotaUsage.upsert({ where: { day }, create: { day }, update: {} });
      if (usage.messageCount + 1 > policy.maxMessagesPerDay || usage.recipientCount + recipientCount > policy.maxRecipientsPerDay || global.recipientCount + recipientCount > policy.globalCap) return false;
      await tx.quotaUsage.update({ where: { id: usage.id }, data: { messageCount: { increment: 1 }, recipientCount: { increment: recipientCount } } });
      await tx.globalQuotaUsage.update({ where: { day }, data: { recipientCount: { increment: recipientCount } } });
      await tx.quotaReservation.upsert({ where: { messageId }, create: { messageId, userId, day, recipientCount, state: 'CONSUMED' }, update: { userId, day, recipientCount, state: 'CONSUMED', releasedAt: null } });
      return true;
    });
  }

  async release(messageId: string) {
    const senderId = await prisma.message.findUnique({ where: { id: messageId }, select: { senderId: true } });
    await prisma.$transaction(async (tx) => {
      const reservation = await tx.quotaReservation.findUnique({ where: { messageId } });
      if (!reservation || reservation.state !== 'CONSUMED') return;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${reservation.userId}:${reservation.day.toISOString()}`}, 0))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`global:${reservation.day.toISOString()}`}, 0))`;
      await tx.quotaUsage.updateMany({ where: { userId: reservation.userId, day: reservation.day }, data: { messageCount: { decrement: 1 }, recipientCount: { decrement: reservation.recipientCount } } });
      await tx.globalQuotaUsage.updateMany({ where: { day: reservation.day }, data: { recipientCount: { decrement: reservation.recipientCount } } });
      await tx.quotaReservation.update({ where: { messageId }, data: { state: 'RELEASED', releasedAt: this.clock() } });
    });
    if (senderId) await this.notifications.notify(senderId.senderId, 'SEND_FAILED', 'Échec de l’envoi', 'L’envoi du message a définitivement échoué. Votre quota a été restitué.', { messageId });
  }

  async listPolicies() {
    const rows = await prisma.quotaPolicy.findMany({ include: { role: true } });
    const configured = new Map<RoleCode, { maxMessagesPerDay: number; maxRecipientsPerDay: number }>();
    for (const row of rows) { if (row.role) configured.set(row.role.code, { maxMessagesPerDay: row.maxMessagesPerDay, maxRecipientsPerDay: row.maxRecipientsPerDay }); }
    return (Object.keys(DEFAULT_ROLE_QUOTAS) as RoleCode[]).map((role) => ({ role, maxMessagesPerDay: configured.get(role)?.maxMessagesPerDay ?? DEFAULT_ROLE_QUOTAS[role].messages, maxRecipientsPerDay: configured.get(role)?.maxRecipientsPerDay ?? DEFAULT_ROLE_QUOTAS[role].recipients }));
  }

  async setRolePolicy(role: RoleCode, maxMessagesPerDay: number, maxRecipientsPerDay: number, actorId?: string) {
    const roleRow = await prisma.role.findUnique({ where: { code: role } });
    if (!roleRow) throw new ConflictError('ROLE_NOT_FOUND', 'Rôle introuvable.');
    const policy = await prisma.quotaPolicy.upsert({ where: { roleId: roleRow.id }, create: { roleId: roleRow.id, maxMessagesPerDay, maxRecipientsPerDay }, update: { maxMessagesPerDay, maxRecipientsPerDay } });
    await this.audit?.record({ actorId: actorId ?? null, action: 'QUOTA_ROLE_UPDATED', entityType: 'Role', entityId: roleRow.id, metadata: { role, maxMessagesPerDay, maxRecipientsPerDay } });
    return policy;
  }

  async setUserPolicy(userId: string, maxMessagesPerDay: number, maxRecipientsPerDay: number, actorId?: string) {
    if (!(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) throw new ConflictError('USER_NOT_FOUND', 'Utilisateur introuvable.');
    const policy = await prisma.quotaPolicy.upsert({ where: { userId }, create: { userId, maxMessagesPerDay, maxRecipientsPerDay }, update: { maxMessagesPerDay, maxRecipientsPerDay } });
    await this.audit?.record({ actorId: actorId ?? null, action: 'QUOTA_USER_UPDATED', entityType: 'User', entityId: userId, metadata: { maxMessagesPerDay, maxRecipientsPerDay } });
    return policy;
  }

  async clearUserPolicy(userId: string, actorId?: string) { await prisma.quotaPolicy.deleteMany({ where: { userId } }); await this.audit?.record({ actorId: actorId ?? null, action: 'QUOTA_USER_OVERRIDE_CLEARED', entityType: 'User', entityId: userId }); }

  async getUsage(userId: string) {
    const [roles, usageRows, policy] = await Promise.all([prisma.userRole.findMany({ where: { userId }, include: { role: true } }), prisma.quotaUsage.findMany({ where: { userId }, orderBy: { day: 'desc' }, take: 2 }), prisma.quotaPolicy.findUnique({ where: { userId } })]);
    const codes = roles.map((r) => r.role.code);
    const limits = await this.limits(userId, codes);
    const day = dayKey(this.clock(), limits.offsetMinutes);
    const usage = usageRows.find((r) => r.day.getTime() === day.getTime());
    return { userId, day, roles: codes, maxMessagesPerDay: limits.maxMessagesPerDay, maxRecipientsPerDay: limits.maxRecipientsPerDay, messageCount: usage?.messageCount ?? 0, recipientCount: usage?.recipientCount ?? 0, individualOverride: Boolean(policy) };
  }

  async getGlobalPolicy() {
    const [capRow, offsetRow] = await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: GLOBAL_RECIPIENT_CAP_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: QUOTA_TIMEZONE_OFFSET_KEY } }),
    ]);
    const cap = capRow?.value;
    const offset = offsetRow?.value;
    return {
      globalEmailCap: typeof cap === 'number' && cap >= 0 ? cap : 450,
      timezoneOffsetMinutes: typeof offset === 'number' && offset >= -720 && offset <= 840 ? offset : 180,
    };
  }

  async setGlobalCap(value: number, timezoneOffsetMinutes?: number, actorId?: string) {
    await prisma.systemSetting.upsert({ where: { key: 'globalEmailCap' }, create: { key: 'globalEmailCap', value: value as never }, update: { value: value as never } });
    if (timezoneOffsetMinutes !== undefined) {
      if (timezoneOffsetMinutes < -720 || timezoneOffsetMinutes > 840) throw new UnprocessableError('INVALID_TIMEZONE_OFFSET', 'Le décalage horaire doit être compris entre -720 et 840 minutes.');
      await prisma.systemSetting.upsert({ where: { key: 'quotaTimezoneOffsetMinutes' }, create: { key: 'quotaTimezoneOffsetMinutes', value: timezoneOffsetMinutes as never }, update: { value: timezoneOffsetMinutes as never } });
    }
    await this.audit?.record({ actorId: actorId ?? null, action: 'QUOTA_GLOBAL_UPDATED', entityType: 'SystemSetting', entityId: 'globalEmailCap', metadata: { globalEmailCap: value, timezoneOffsetMinutes } });
    return { globalEmailCap: value, ...(timezoneOffsetMinutes === undefined ? {} : { timezoneOffsetMinutes }) };
  }

  async reconcileUnreserved(enqueue: (messageId: string) => Promise<void>, limit = 100) {
    const olderThan = new Date(this.clock().getTime() - 2 * 60_000);
    const stuck = await prisma.message.findMany({
      where: { status: 'SENDING', sentAt: { lt: olderThan }, quotaReservation: { is: null }, sender: { bans: { none: { liftedAt: null, startsAt: { lte: this.clock() }, endsAt: { gt: this.clock() } } } } },
      orderBy: [{ sentAt: 'asc' }, { id: 'asc' }], take: limit,
      select: { id: true, senderId: true, recipients: { select: { recipientId: true } }, sender: { select: { roles: { select: { role: { select: { code: true } } } } } } },
    });
    for (const message of stuck) {
      const roles = message.sender.roles.map((r) => r.role.code);
      const reserved = await this.reserve(message.id, message.senderId, roles, message.recipients.length);
      if (!reserved) {
        await prisma.message.updateMany({ where: { id: message.id, status: 'SENDING' }, data: { status: 'PENDING_QUOTA' } });
        await this.notifications.notify(message.senderId, 'QUOTA_REACHED', 'Quota atteint', 'Votre message est en attente de disponibilité du quota.', { messageId: message.id });
        continue;
      }
      try { await enqueue(message.id); } catch { /* La récupération périodique remettra le job en file. */ }
    }
    return stuck.length;
  }

  async releasePending(enqueue: (messageId: string) => Promise<void>, limit = 100) {
    const pending = await prisma.message.findMany({ where: { status: 'PENDING_QUOTA', sender: { bans: { none: { liftedAt: null, startsAt: { lte: this.clock() }, endsAt: { gt: this.clock() } } } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: limit, select: { id: true, senderId: true, recipients: { select: { recipientId: true } }, sender: { select: { roles: { select: { role: { select: { code: true } } } } } } } });
    let released = 0;
    const blockedUsers = new Set<string>();
    for (const message of pending) {
      if (blockedUsers.has(message.senderId)) continue;
      const roles = message.sender.roles.map((r) => r.role.code);
      const ok = await this.reserve(message.id, message.senderId, roles, message.recipients.length);
      if (!ok) { blockedUsers.add(message.senderId); continue; } // FIFO par utilisateur : un utilisateur bloqué n'empêche pas les autres.
      const changed = await prisma.message.updateMany({ where: { id: message.id, status: 'PENDING_QUOTA' }, data: { status: 'SENDING' } });
      if (changed.count !== 1) {
        const current = await prisma.message.findUnique({ where: { id: message.id }, select: { status: true } });
        if (current?.status !== 'SENDING') await this.release(message.id);
        continue;
      }
      try { await enqueue(message.id); released += 1; await this.notifications.notify(message.senderId, 'MESSAGE_RELEASED', 'Message libéré', 'Votre message est maintenant en cours d’envoi.', { messageId: message.id }); }
      catch { /* La récupération SENDING existante réessaiera le job. */ }
    }
    return released;
  }
}
