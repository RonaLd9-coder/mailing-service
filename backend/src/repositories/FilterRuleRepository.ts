import type { Prisma } from '@prisma/client';
import type { FilterRuleAdminStore, FilterRuleRecord, StoredFilterRule } from './contracts';
import { prisma } from './prismaClient';

const select = { id: true, pattern: true, kind: true, isActive: true, createdAt: true } as const;
type Row = Prisma.FilterRuleGetPayload<{ select: typeof select }>; 
function record(row: Row): FilterRuleRecord {
  return { id: row.id, pattern: row.pattern, kind: row.kind, isActive: row.isActive, createdAt: row.createdAt };
}

/** Règles de filtrage utilisées par le contrôle automatique et gérées par l'ADMIN. */
export class FilterRuleRepository implements FilterRuleAdminStore {
  async findActive(): Promise<StoredFilterRule[]> {
    return prisma.filterRule.findMany({ where: { isActive: true }, select: { id: true, pattern: true, kind: true }, orderBy: { createdAt: 'asc' } });
  }
  async listAll(): Promise<FilterRuleRecord[]> {
    const rows = await prisma.filterRule.findMany({ select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return rows.map(record);
  }
  async create(input: { pattern: string; kind: 'WORD' | 'REGEX'; isActive: boolean; createdById: string }): Promise<FilterRuleRecord> {
    return record(await prisma.filterRule.create({ data: input, select }));
  }
  async update(id: string, input: { pattern?: string; kind?: 'WORD' | 'REGEX'; isActive?: boolean }): Promise<FilterRuleRecord | null> {
    const changed = await prisma.filterRule.updateMany({ where: { id }, data: input });
    if (changed.count !== 1) return null;
    const row = await prisma.filterRule.findUnique({ where: { id }, select });
    return row ? record(row) : null;
  }
  async delete(id: string): Promise<boolean> {
    const result = await prisma.filterRule.deleteMany({ where: { id } });
    return result.count === 1;
  }
}
