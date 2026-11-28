import type { Prisma } from '@prisma/client';
import type { RoleCode } from '../domain/roles';
import type { DirectoryGroup, DirectoryUser, RecipientDirectoryStore } from './contracts';
import { prisma } from './prismaClient';

const userSelect = {
  id: true,
  firstName: true,
  lastName: true,
  status: true,
  roles: { select: { role: { select: { code: true } } } },
  tags: { select: { tag: { select: { id: true, name: true } } } },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

function toDirectoryUser(row: UserRow): DirectoryUser {
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    status: row.status,
    roles: row.roles.map((entry) => entry.role.code),
    tags: row.tags.map((entry) => entry.tag).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
  };
}

export class DirectoryRepository implements RecipientDirectoryStore {
  async findUsersByIds(ids: string[]): Promise<DirectoryUser[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await prisma.user.findMany({ where: { id: { in: ids } }, select: userSelect });
    return rows.map(toDirectoryUser);
  }

  async searchActiveUsers(filter: {
    q?: string;
    roles: RoleCode[];
    excludeUserId: string;
    limit: number;
  }): Promise<DirectoryUser[]> {
    if (filter.roles.length === 0) {
      return [];
    }
    const words = (filter.q ?? '')
      .split(/\s+/)
      .map((word) => word.trim())
      .filter((word) => word.length > 0);
    const rows = await prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        id: { not: filter.excludeUserId },
        roles: { some: { role: { code: { in: filter.roles } } } },
        // Chaque mot saisi doit se retrouver dans le prénom ou le nom (« awa dia » trouve « Awa Diallo »).
        AND: words.map((word) => ({
          OR: [
            { firstName: { contains: word, mode: 'insensitive' as const } },
            { lastName: { contains: word, mode: 'insensitive' as const } },
          ],
        })),
      },
      select: userSelect,
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      take: filter.limit,
    });
    return rows.map(toDirectoryUser);
  }

  async listGroups(): Promise<DirectoryGroup[]> {
    const rows = await prisma.tag.findMany({
      select: {
        id: true,
        name: true,
        description: true,
        role: { select: { code: true } },
        _count: { select: { users: { where: { user: { status: 'ACTIVE' } } } } },
      },
      orderBy: [{ role: { code: 'asc' } }, { name: 'asc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      roleCode: row.role.code,
      memberCount: row._count.users,
    }));
  }

  async findGroupsByIds(ids: string[]): Promise<Array<{ id: string; name: string; roleCode: RoleCode }>> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await prisma.tag.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, role: { select: { code: true } } },
    });
    return rows.map((row) => ({ id: row.id, name: row.name, roleCode: row.role.code }));
  }

  async listActiveGroupMembers(tagIds: string[]): Promise<Array<{ tagId: string; user: DirectoryUser }>> {
    if (tagIds.length === 0) {
      return [];
    }
    const rows = await prisma.userTag.findMany({
      where: { tagId: { in: tagIds }, user: { status: 'ACTIVE' } },
      select: { tagId: true, user: { select: userSelect } },
    });
    return rows.map((row) => ({ tagId: row.tagId, user: toDirectoryUser(row.user) }));
  }
}
