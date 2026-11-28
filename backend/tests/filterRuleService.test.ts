import { FilterRuleService } from '../src/services/FilterRuleService';
import type { FilterRuleAdminStore, FilterRuleRecord } from '../src/repositories/contracts';
import type { PublicUser } from '../src/services/AuthService';
import type { AuditEntry } from '../src/repositories/contracts';

const admin: PublicUser = { id: 'admin-id', email: 'admin@test.local', firstName: 'Admin', lastName: 'Test', roles: ['ADMIN'] };
const student: PublicUser = { ...admin, id: 'student-id', roles: ['ELEVE'] };

function setup() {
  const rows: FilterRuleRecord[] = [];
  const store: FilterRuleAdminStore = {
    findActive: async () => rows.filter((row) => row.isActive).map(({ id, pattern, kind }) => ({ id, pattern, kind })),
    listAll: async () => [...rows],
    create: async (input) => {
      const row: FilterRuleRecord = { id: `rule-${rows.length + 1}`, ...input, createdAt: new Date('2026-01-01T00:00:00.000Z') };
      rows.push(row);
      return row;
    },
    update: async (id, input) => {
      const row = rows.find((item) => item.id === id);
      if (!row) return null;
      Object.assign(row, input);
      return row;
    },
    delete: async (id) => {
      const index = rows.findIndex((item) => item.id === id);
      if (index < 0) return false;
      rows.splice(index, 1);
      return true;
    },
  };
  const auditEntries: AuditEntry[] = [];
  const audit = { record: async (entry: AuditEntry) => { auditEntries.push(entry); } };
  return { service: new FilterRuleService(store, audit), rows, auditEntries };
}

describe('FilterRuleService', () => {
  it('réserve la gestion des règles à ADMIN', async () => {
    const { service } = setup();
    await expect(service.list(student)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('crée une règle normalisée et journalise l’action', async () => {
    const { service, rows, auditEntries } = setup();
    const result = await service.create(admin, { pattern: '  spam  ', kind: 'WORD', isActive: true }, '127.0.0.1');
    expect(result.pattern).toBe('spam');
    expect(rows).toHaveLength(1);
    expect(auditEntries[0]).toMatchObject({ action: 'FILTER_RULE_CREATED', entityId: result.id, ip: '127.0.0.1' });
  });

  it('refuse une expression régulière invalide avant écriture', async () => {
    const { service, rows } = setup();
    await expect(service.create(admin, { pattern: '[', kind: 'REGEX', isActive: true }, null)).rejects.toMatchObject({ code: 'INVALID_FILTER_REGEX' });
    expect(rows).toHaveLength(0);
  });

  it('valide le type et le motif combinés lors de la modification', async () => {
    const { service } = setup();
    const rule = await service.create(admin, { pattern: 'spam', kind: 'WORD', isActive: true }, null);
    await expect(service.update(admin, rule.id, { kind: 'REGEX', pattern: '(' }, null)).rejects.toMatchObject({ code: 'INVALID_FILTER_REGEX' });
  });
});
