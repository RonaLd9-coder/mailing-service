import type { Prisma } from '@prisma/client';
import type { RoleCode } from '../domain/roles';
import { ConflictError } from '../utils/errors';
import type { TagRecord, TagStore } from './contracts';
import { prisma } from './prismaClient';
import { isUniqueViolation } from './prismaErrors';

const tagSelect = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  roleId: true,
  role: { select: { code: true } },
  _count: { select: { users: true } },
} satisfies Prisma.TagSelect;

type TagRow = Prisma.TagGetPayload<{ select: typeof tagSelect }>;

function toRecord(row: TagRow): TagRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    roleCode: row.role.code,
    memberCount: row._count.users,
    createdAt: row.createdAt,
  };
}

function tagExists(): ConflictError {
  return new ConflictError('TAG_EXISTS', 'Ce rôle possède déjà une étiquette portant ce nom.');
}

export class TagRepository implements TagStore {
  async list(filter: { roleCode?: RoleCode }): Promise<TagRecord[]> {
    const rows = await prisma.tag.findMany({
      where: filter.roleCode ? { role: { code: filter.roleCode } } : {},
      select: tagSelect,
      orderBy: [{ role: { code: 'asc' } }, { name: 'asc' }],
    });
    return rows.map(toRecord);
  }

  async getById(id: string): Promise<TagRecord | null> {
    const row = await prisma.tag.findUnique({ where: { id }, select: tagSelect });
    return row ? toRecord(row) : null;
  }

  async create(data: {
    name: string;
    description: string | null;
    roleCode: RoleCode;
    createdById: string;
  }): Promise<TagRecord> {
    const role = await prisma.role.findUnique({ where: { code: data.roleCode }, select: { id: true } });
    if (!role) {
      throw new Error('Rôle absent de la base : le seed a-t-il été exécuté ?');
    }
    // La contrainte unique de la base distingue les majuscules : on compare ici sans tenir compte de la casse.
    const duplicate = await prisma.tag.findFirst({
      where: { roleId: role.id, name: { equals: data.name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (duplicate) {
      throw tagExists();
    }
    try {
      const row = await prisma.tag.create({
        data: { name: data.name, description: data.description, roleId: role.id, createdById: data.createdById },
        select: tagSelect,
      });
      return toRecord(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw tagExists();
      }
      throw error;
    }
  }

  async update(id: string, changes: { name?: string; description?: string | null }): Promise<TagRecord | null> {
    const current = await prisma.tag.findUnique({ where: { id }, select: { roleId: true } });
    if (!current) {
      return null;
    }
    if (changes.name !== undefined) {
      const duplicate = await prisma.tag.findFirst({
        where: { roleId: current.roleId, id: { not: id }, name: { equals: changes.name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (duplicate) {
        throw tagExists();
      }
    }
    try {
      const row = await prisma.tag.update({ where: { id }, data: changes, select: tagSelect });
      return toRecord(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw tagExists();
      }
      throw error;
    }
  }

  async delete(id: string): Promise<{ removedMemberships: number } | null> {
    return prisma.$transaction(async (tx) => {
      const tag = await tx.tag.findUnique({ where: { id }, select: { id: true } });
      if (!tag) {
        return null;
      }
      const removedMemberships = await tx.userTag.count({ where: { tagId: id } });
      // UserTag est supprimé en cascade ; MessageRecipient.viaTagId repasse à null.
      await tx.tag.delete({ where: { id } });
      return { removedMemberships };
    });
  }
}
