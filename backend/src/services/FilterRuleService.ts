import type { FilterRuleAdminStore } from '../repositories/contracts';
import type { PublicUser } from './AuthService';
import type { AuditRecorder } from './AuditService';
import { ForbiddenError, NotFoundError, UnprocessableError } from '../utils/errors';

export class FilterRuleService {
  constructor(private readonly store: FilterRuleAdminStore, private readonly audit: AuditRecorder) {}
  private assertAdmin(actor: PublicUser) { if (!actor.roles.includes('ADMIN')) throw new ForbiddenError(); }
  async list(actor: PublicUser) { this.assertAdmin(actor); return this.store.listAll(); }
  async create(actor: PublicUser, input: { pattern: string; kind: 'WORD' | 'REGEX'; isActive: boolean }, ip: string | null) {
    this.assertAdmin(actor);
    this.assertPattern(input.kind, input.pattern);
    const row = await this.store.create({ ...input, pattern: input.pattern.trim(), createdById: actor.id });
    await this.audit.record({ actorId: actor.id, action: 'FILTER_RULE_CREATED', entityType: 'FilterRule', entityId: row.id, metadata: { kind: row.kind, isActive: row.isActive }, ip });
    return row;
  }
  async update(actor: PublicUser, id: string, input: { pattern?: string; kind?: 'WORD' | 'REGEX'; isActive?: boolean }, ip: string | null) {
    this.assertAdmin(actor);
    const current = (await this.store.listAll()).find((item) => item.id === id);
    if (!current) throw new NotFoundError('Règle de filtrage introuvable.');
    const kind = input.kind ?? current.kind;
    const pattern = input.pattern?.trim() ?? current.pattern;
    this.assertPattern(kind, pattern);
    const row = await this.store.update(id, { ...input, ...(input.pattern === undefined ? {} : { pattern }), ...(input.kind === undefined ? {} : { kind }) });
    if (!row) throw new NotFoundError('Règle de filtrage introuvable.');
    await this.audit.record({ actorId: actor.id, action: 'FILTER_RULE_UPDATED', entityType: 'FilterRule', entityId: id, metadata: { kind: row.kind, isActive: row.isActive }, ip });
    return row;
  }
  async delete(actor: PublicUser, id: string, ip: string | null) {
    this.assertAdmin(actor);
    if (!(await this.store.delete(id))) throw new NotFoundError('Règle de filtrage introuvable.');
    await this.audit.record({ actorId: actor.id, action: 'FILTER_RULE_DELETED', entityType: 'FilterRule', entityId: id, ip });
  }
  private assertPattern(kind: 'WORD' | 'REGEX', pattern: string) {
    if (!pattern.trim()) throw new UnprocessableError('INVALID_FILTER_PATTERN', 'Le motif est obligatoire.');
    if (kind === 'REGEX') { try { new RegExp(pattern, 'iu'); } catch { throw new UnprocessableError('INVALID_FILTER_REGEX', 'L’expression régulière est invalide.'); } }
  }
}
