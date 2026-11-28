import { randomUUID } from 'node:crypto';
import { isBanActive } from '../../src/domain/bans';
import type { BanListFilter, BanRecord, BanStore, NewBan } from '../../src/repositories/contracts';
import type { InMemoryUserStore } from './fakes';

/**
 * Reproduit le comportement du repository Prisma : création conditionnelle atomique (aucun « await » entre la
 * vérification et l'insertion), levée conditionnelle, comptage des rejets.
 */
export class InMemoryBanStore implements BanStore {
  readonly rows: BanRecord[] = [];
  /** Rejets simulés (filtre automatique ou administrateur) : { userId, at }. */
  readonly rejections: Array<{ userId: string; at: Date }> = [];
  /** Permet à un test de brancher le comptage sur un autre magasin (par exemple les messages). */
  rejectedCounter: ((userId: string, since: Date) => number) | null = null;
  failCreate = false;

  constructor(private readonly users: InMemoryUserStore) {}

  addRejection(userId: string, at: Date): void {
    this.rejections.push({ userId, at });
  }

  async createIfNoActive(data: NewBan, now: Date): Promise<BanRecord | null> {
    if (this.failCreate) throw new Error('base indisponible');
    if (this.rows.some((ban) => ban.user.id === data.userId && isBanActive(ban, now))) return null;
    const user = this.users.users.get(data.userId);
    const record: BanRecord = {
      id: randomUUID(),
      user: {
        id: data.userId,
        email: user?.email ?? 'inconnu@test.local',
        firstName: user?.firstName ?? 'Inconnu',
        lastName: user?.lastName ?? 'Inconnu',
      },
      kind: data.kind,
      reason: data.reason,
      startsAt: data.startsAt,
      endsAt: data.endsAt,
      liftedAt: null,
      createdById: data.createdById,
      liftedById: null,
    };
    this.rows.push(record);
    return { ...record };
  }

  async findActiveByUser(userId: string, now: Date): Promise<BanRecord | null> {
    const ban = this.rows.find((row) => row.user.id === userId && isBanActive(row, now));
    return ban ? { ...ban } : null;
  }

  async getById(id: string): Promise<BanRecord | null> {
    const ban = this.rows.find((row) => row.id === id);
    return ban ? { ...ban } : null;
  }

  async list(filter: BanListFilter): Promise<{ items: BanRecord[]; total: number }> {
    const matching = this.rows
      .filter((ban) => !filter.userId || ban.user.id === filter.userId)
      .filter((ban) => {
        if (filter.state === 'all') return true;
        const active = isBanActive(ban, filter.now);
        return filter.state === 'active' ? active : !active;
      })
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
    const start = (filter.page - 1) * filter.pageSize;
    return { items: matching.slice(start, start + filter.pageSize).map((ban) => ({ ...ban })), total: matching.length };
  }

  async lift(id: string, liftedById: string, now: Date): Promise<BanRecord | null> {
    const ban = this.rows.find((row) => row.id === id);
    if (!ban || !isBanActive(ban, now)) return null;
    ban.liftedAt = now;
    ban.liftedById = liftedById;
    return { ...ban };
  }

  async lastStartedAt(userId: string): Promise<Date | null> {
    const starts = this.rows.filter((ban) => ban.user.id === userId).map((ban) => ban.startsAt.getTime());
    return starts.length > 0 ? new Date(Math.max(...starts)) : null;
  }

  async countRejectedSince(userId: string, since: Date): Promise<number> {
    if (this.rejectedCounter) return this.rejectedCounter(userId, since);
    return this.rejections.filter((item) => item.userId === userId && item.at.getTime() >= since.getTime()).length;
  }
}
