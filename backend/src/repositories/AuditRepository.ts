import type { Prisma } from '@prisma/client';
import type { AuditEntry, AuditStore } from './contracts';
import { prisma } from './prismaClient';

export class AuditRepository implements AuditStore {
  async create(entry: AuditEntry): Promise<void> {
    await prisma.auditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        ip: entry.ip ?? null,
      },
    });
  }
}
