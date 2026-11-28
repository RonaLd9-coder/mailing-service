import type { Prisma } from '@prisma/client';
import { ADMINISTRATION_MANAGEABLE_ROLES } from '../domain/users';
import type { RoleCode } from '../domain/roles';
import { ConflictError, UnprocessableError } from '../utils/errors';
import type {
  AuthUserRecord,
  NewUser,
  UserAssignmentStore,
  UserAuthStore,
  UserDirectoryStore,
  UserListFilter,
  UserRecord,
} from './contracts';
import { isUniqueViolation } from './prismaErrors';
import { prisma } from './prismaClient';

const authInclude = {
  roles: { select: { role: { select: { code: true } } } },
} satisfies Prisma.UserInclude;

const directoryInclude = {
  roles: { select: { role: { select: { code: true } } } },
  tags: { select: { tag: { select: { id: true, name: true, role: { select: { code: true } } } } } },
} satisfies Prisma.UserInclude;

type UserRow = Prisma.UserGetPayload<{ include: typeof authInclude }>;
type DirectoryRow = Prisma.UserGetPayload<{ include: typeof directoryInclude }>;

function toRecord(row: UserRow): AuthUserRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.passwordHash,
    firstName: row.firstName,
    lastName: row.lastName,
    status: row.status,
    roles: row.roles.map((userRole) => userRole.role.code),
  };
}

/** Sans passwordHash : cette vue sert aux réponses de l'API. */
function toUserRecord(row: DirectoryRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    firstName: row.firstName,
    lastName: row.lastName,
    status: row.status,
    roles: row.roles.map((userRole) => userRole.role.code),
    tags: row.tags
      .map((userTag) => ({ id: userTag.tag.id, name: userTag.tag.name, roleCode: userTag.tag.role.code }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    emailVerifiedAt: row.emailVerifiedAt,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
  };
}

function emailTaken(): ConflictError {
  return new ConflictError('EMAIL_TAKEN', 'Un compte existe déjà avec cette adresse e-mail.');
}

export class UserRepository implements UserAuthStore, UserDirectoryStore, UserAssignmentStore {
  async findByEmail(email: string): Promise<AuthUserRecord | null> {
    const row = await prisma.user.findUnique({ where: { email }, include: authInclude });
    return row ? toRecord(row) : null;
  }

  async findById(id: string): Promise<AuthUserRecord | null> {
    const row = await prisma.user.findUnique({ where: { id }, include: authInclude });
    return row ? toRecord(row) : null;
  }

  async getById(id: string): Promise<UserRecord | null> {
    const row = await prisma.user.findUnique({ where: { id }, include: directoryInclude });
    return row ? toUserRecord(row) : null;
  }

  async touchLastLogin(id: string, at: Date): Promise<void> {
    await prisma.user.update({ where: { id }, data: { lastLoginAt: at } });
  }

  async list(filter: UserListFilter): Promise<{ items: UserRecord[]; total: number }> {
    const conditions: Prisma.UserWhereInput[] = [];
    if (filter.q) {
      conditions.push({
        OR: [
          { email: { contains: filter.q, mode: 'insensitive' } },
          { firstName: { contains: filter.q, mode: 'insensitive' } },
          { lastName: { contains: filter.q, mode: 'insensitive' } },
        ],
      });
    }
    if (filter.role) {
      conditions.push({ roles: { some: { role: { code: filter.role } } } });
    }
    if (filter.manageableOnly) {
      conditions.push({
        roles: { none: { role: { code: { notIn: [...ADMINISTRATION_MANAGEABLE_ROLES] } } } },
      });
    }
    const where: Prisma.UserWhereInput = { ...(filter.status ? { status: filter.status } : {}), AND: conditions };

    const [rows, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        include: directoryInclude,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { email: 'asc' }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      prisma.user.count({ where }),
    ]);
    return { items: rows.map(toUserRecord), total };
  }

  async findExistingEmails(emails: string[]): Promise<Set<string>> {
    if (emails.length === 0) {
      return new Set();
    }
    const rows = await prisma.user.findMany({ where: { email: { in: emails } }, select: { email: true } });
    return new Set(rows.map((row) => row.email));
  }

  async create(data: NewUser): Promise<UserRecord> {
    const wanted = [...new Set(data.roles)];
    const roles = await prisma.role.findMany({ where: { code: { in: wanted } }, select: { id: true } });
    if (roles.length !== wanted.length) {
      throw new Error('Rôle absent de la base : le seed a-t-il été exécuté ?');
    }
    try {
      const row = await prisma.user.create({
        data: {
          email: data.email,
          firstName: data.firstName,
          lastName: data.lastName,
          status: 'INVITED',
          roles: { create: roles.map((role) => ({ roleId: role.id })) },
        },
        include: directoryInclude,
      });
      return toUserRecord(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw emailTaken();
      }
      throw error;
    }
  }

  async updateProfile(
    id: string,
    changes: { firstName?: string; lastName?: string; email?: string },
    now: Date,
  ): Promise<{ user: UserRecord; invalidatedInvitations: number } | null> {
    try {
      return await prisma.$transaction(async (tx) => {
        const current = await tx.user.findUnique({ where: { id }, select: { email: true } });
        if (!current) {
          return null;
        }
        const row = await tx.user.update({ where: { id }, data: changes, include: directoryInclude });
        let invalidatedInvitations = 0;
        if (changes.email !== undefined && changes.email !== current.email) {
          const result = await tx.invitation.updateMany({
            where: { userId: id, usedAt: null, expiresAt: { gt: now } },
            data: { expiresAt: now },
          });
          invalidatedInvitations = result.count;
        }
        return { user: toUserRecord(row), invalidatedInvitations };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw emailTaken();
      }
      throw error;
    }
  }

  async disable(id: string, now: Date): Promise<UserRecord | null> {
    return prisma.$transaction(async (tx) => {
      const exists = await tx.user.findUnique({ where: { id }, select: { id: true } });
      if (!exists) {
        return null;
      }
      const row = await tx.user.update({ where: { id }, data: { status: 'DISABLED' }, include: directoryInclude });
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } });
      return toUserRecord(row);
    });
  }

  async enable(id: string): Promise<UserRecord | null> {
    return prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({ where: { id }, select: { passwordHash: true } });
      if (!current) {
        return null;
      }
      const row = await tx.user.update({
        where: { id },
        data: { status: current.passwordHash ? 'ACTIVE' : 'INVITED' },
        include: directoryInclude,
      });
      return toUserRecord(row);
    });
  }

  async addRole(userId: string, role: RoleCode): Promise<{ changed: boolean; user: UserRecord } | null> {
    return prisma.$transaction(async (tx) => {
      const roleRow = await tx.role.findUnique({ where: { code: role }, select: { id: true } });
      if (!roleRow) {
        throw new Error('Rôle absent de la base : le seed a-t-il été exécuté ?');
      }
      const exists = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!exists) {
        return null;
      }
      const already = await tx.userRole.findUnique({
        where: { userId_roleId: { userId, roleId: roleRow.id } },
        select: { userId: true },
      });
      if (!already) {
        await tx.userRole.create({ data: { userId, roleId: roleRow.id } });
      }
      const row = await tx.user.findUniqueOrThrow({ where: { id: userId }, include: directoryInclude });
      return { changed: !already, user: toUserRecord(row) };
    });
  }

  async removeRole(
    userId: string,
    role: RoleCode,
  ): Promise<{ changed: boolean; removedTags: number; user: UserRecord } | null> {
    return prisma.$transaction(async (tx) => {
      const roleRow = await tx.role.findUnique({ where: { code: role }, select: { id: true } });
      if (!roleRow) {
        throw new Error('Rôle absent de la base : le seed a-t-il été exécuté ?');
      }
      const exists = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!exists) {
        return null;
      }
      const removed = await tx.userRole.deleteMany({ where: { userId, roleId: roleRow.id } });
      // RG08 : un compte ne porte que des étiquettes des rôles qu'il possède.
      const removedTags = await tx.userTag.deleteMany({ where: { userId, tag: { roleId: roleRow.id } } });
      const remaining = await tx.userRole.count({ where: { userId } });
      if (remaining === 0) {
        // L'exception annule toute la transaction : rien n'est retiré.
        throw new ConflictError('LAST_ROLE', 'Un compte doit conserver au moins un rôle.');
      }
      const row = await tx.user.findUniqueOrThrow({ where: { id: userId }, include: directoryInclude });
      return { changed: removed.count > 0, removedTags: removedTags.count, user: toUserRecord(row) };
    });
  }

  async addTag(userId: string, tagId: string): Promise<{ changed: boolean; user: UserRecord } | null> {
    return prisma.$transaction(async (tx) => {
      const tag = await tx.tag.findUnique({ where: { id: tagId }, select: { roleId: true } });
      const exists = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!tag || !exists) {
        return null;
      }
      const hasRole = await tx.userRole.findUnique({
        where: { userId_roleId: { userId, roleId: tag.roleId } },
        select: { userId: true },
      });
      if (!hasRole) {
        throw new UnprocessableError(
          'TAG_ROLE_MISMATCH',
          "Cette étiquette appartient à un rôle que le compte ne possède pas.",
        );
      }
      const already = await tx.userTag.findUnique({
        where: { userId_tagId: { userId, tagId } },
        select: { userId: true },
      });
      if (!already) {
        await tx.userTag.create({ data: { userId, tagId } });
      }
      const row = await tx.user.findUniqueOrThrow({ where: { id: userId }, include: directoryInclude });
      return { changed: !already, user: toUserRecord(row) };
    });
  }

  async removeTag(userId: string, tagId: string): Promise<{ changed: boolean; user: UserRecord } | null> {
    return prisma.$transaction(async (tx) => {
      const exists = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!exists) {
        return null;
      }
      const removed = await tx.userTag.deleteMany({ where: { userId, tagId } });
      const row = await tx.user.findUniqueOrThrow({ where: { id: userId }, include: directoryInclude });
      return { changed: removed.count > 0, user: toUserRecord(row) };
    });
  }
}
