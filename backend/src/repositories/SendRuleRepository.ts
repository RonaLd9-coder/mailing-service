import type { RoleCode } from '../domain/roles';
import type { SendRuleStore } from './contracts';
import { prisma } from './prismaClient';

export class SendRuleRepository implements SendRuleStore {
  async listRules(): Promise<Array<{ from: RoleCode; to: RoleCode }>> {
    const rows = await prisma.sendRule.findMany({
      select: { fromRole: { select: { code: true } }, toRole: { select: { code: true } } },
    });
    return rows.map((row) => ({ from: row.fromRole.code, to: row.toRole.code }));
  }
}
