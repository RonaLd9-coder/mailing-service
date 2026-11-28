import type { Prisma } from '@prisma/client';
import type { BanListFilter, BanRecord, BanStore, NewBan } from './contracts';
import { prisma } from './prismaClient';

const banSelect = {
  id: true,
  kind: true,
  reason: true,
  startsAt: true,
  endsAt: true,
  liftedAt: true,
  createdById: true,
  liftedById: true,
  user: { select: { id: true, email: true, firstName: true, lastName: true } },
} satisfies Prisma.BanSelect;

type BanRow = Prisma.BanGetPayload<{ select: typeof banSelect }>;

function toRecord(row: BanRow): BanRecord {
  return {
    id: row.id,
    user: row.user,
    kind: row.kind,
    reason: row.reason,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    liftedAt: row.liftedAt,
    createdById: row.createdById,
    liftedById: row.liftedById,
  };
}

function activeWhere(now: Date): Prisma.BanWhereInput {
  return { liftedAt: null, startsAt: { lte: now }, endsAt: { gt: now } };
}

export class BanRepository implements BanStore {
  async createIfNoActive(data: NewBan, now: Date): Promise<BanRecord | null> {
    return prisma.$transaction(async (tx) => {
      // Verrou propre à l'utilisateur, libéré à la fin de la transaction : deux créations simultanées
      // pour le même compte sont sérialisées, la seconde voit donc le bannissement de la première.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ban:${data.userId}`}, 0))`;
      const existing = await tx.ban.findFirst({
        where: { userId: data.userId, ...activeWhere(now) },
        select: { id: true },
      });
      if (existing) return null;
      const row = await tx.ban.create({ data, select: banSelect });
      return toRecord(row);
    });
  }

  async findActiveByUser(userId: string, now: Date): Promise<BanRecord | null> {
    const row = await prisma.ban.findFirst({
      where: { userId, ...activeWhere(now) },
      orderBy: { endsAt: 'desc' },
      select: banSelect,
    });
    return row ? toRecord(row) : null;
  }

  async getById(id: string): Promise<BanRecord | null> {
    const row = await prisma.ban.findUnique({ where: { id }, select: banSelect });
    return row ? toRecord(row) : null;
  }

  async list(filter: BanListFilter): Promise<{ items: BanRecord[]; total: number }> {
    const where: Prisma.BanWhereInput = { ...(filter.userId ? { userId: filter.userId } : {}) };
    if (filter.state === 'active') {
      Object.assign(where, activeWhere(filter.now));
    } else if (filter.state === 'history') {
      where.OR = [{ liftedAt: { not: null } }, { endsAt: { lte: filter.now } }];
    }
    const [items, total] = await prisma.$transaction([
      prisma.ban.findMany({
        where,
        orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
        select: banSelect,
      }),
      prisma.ban.count({ where }),
    ]);
    return { items: items.map(toRecord), total };
  }

  async lift(id: string, liftedById: string, now: Date): Promise<BanRecord | null> {
    // « updateMany sous condition » : une seule levée réussit, même si deux administrateurs cliquent en même temps.
    const result = await prisma.ban.updateMany({
      where: { id, ...activeWhere(now) },
      data: { liftedAt: now, liftedById },
    });
    if (result.count !== 1) return null;
    return this.getById(id);
  }

  async lastStartedAt(userId: string): Promise<Date | null> {
    const row = await prisma.ban.findFirst({
      where: { userId },
      orderBy: { startsAt: 'desc' },
      select: { startsAt: true },
    });
    return row?.startsAt ?? null;
  }

  async countRejectedSince(userId: string, since: Date): Promise<number> {
    return prisma.validationRequest.count({
      where: { status: 'REJECTED', decidedAt: { gte: since }, message: { senderId: userId } },
    });
  }
}
