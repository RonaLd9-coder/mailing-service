import bcrypt from 'bcrypt';
import type { RoleCode, UserStatus } from '../../src/domain/roles';
import type { EmailJobPublisher, InvitationJobPayload, MessageJobPayload } from '../../src/jobs/emailJobs';
import type {
  AuditEntry,
  AuthUserRecord,
  InvitationStore,
  InvitationWithUser,
  NewRefreshToken,
  RefreshTokenStore,
  TagRecord,
  TagStore,
  UserAssignmentStore,
  UserAuthStore,
  UserDirectoryStore,
  UserListFilter,
  UserRecord,
} from '../../src/repositories/contracts';
import { AuthService } from '../../src/services/AuthService';
import { ADMINISTRATION_MANAGEABLE_ROLES } from '../../src/domain/users';
import type { AuditRecorder } from '../../src/services/AuditService';
import { InvitationService } from '../../src/services/InvitationService';
import { UserService } from '../../src/services/UserService';
import { TagService } from '../../src/services/TagService';
import { UserAssignmentService } from '../../src/services/UserAssignmentService';
import { ConflictError, UnprocessableError } from '../../src/utils/errors';
import { TokenService } from '../../src/services/TokenService';

export const TEST_ACCESS_SECRET = 'test-access-secret-test-access-secret-0123456789';
export const TEST_REFRESH_SECRET = 'test-refresh-secret-test-refresh-secret-0123456789';
export const TEST_PASSWORD = 'Secret123!';

const DAY_MS = 24 * 60 * 60 * 1000;

export class FakeClock {
  private current: Date;

  constructor(start: Date = new Date('2026-11-21T08:00:00.000Z')) {
    this.current = start;
  }

  now = (): Date => new Date(this.current.getTime());

  advanceDays(days: number): void {
    this.current = new Date(this.current.getTime() + days * DAY_MS);
  }
}

export class InMemoryUserStore implements UserAuthStore {
  readonly users = new Map<string, AuthUserRecord>();
  readonly lastLogins = new Map<string, Date>();

  async findByEmail(email: string): Promise<AuthUserRecord | null> {
    return [...this.users.values()].find((user) => user.email === email) ?? null;
  }

  async findById(id: string): Promise<AuthUserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async touchLastLogin(id: string, at: Date): Promise<void> {
    this.lastLogins.set(id, at);
  }

  setStatus(id: string, status: UserStatus): void {
    const user = this.users.get(id);
    if (user) user.status = status;
  }

  setRoles(id: string, roles: RoleCode[]): void {
    const user = this.users.get(id);
    if (user) user.roles = roles;
  }
}

export interface StoredRefreshToken {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  userAgent: string | null;
}

export class InMemoryRefreshTokenStore implements RefreshTokenStore {
  readonly rows: StoredRefreshToken[] = [];
  private counter = 0;

  async create(data: NewRefreshToken & { userId: string }): Promise<void> {
    this.counter += 1;
    this.rows.push({ id: `rt-${this.counter}`, revokedAt: null, ...data });
  }

  async findActiveByHash(tokenHash: string, now: Date): Promise<{ id: string; userId: string } | null> {
    const row = this.rows.find(
      (item) => item.tokenHash === tokenHash && item.revokedAt === null && item.expiresAt > now,
    );
    return row ? { id: row.id, userId: row.userId } : null;
  }

  // Aucun « await » dans le corps : la vérification et la révocation sont atomiques, comme en SQL.
  async rotate(args: {
    oldHash: string;
    now: Date;
    userId: string;
    next: NewRefreshToken;
  }): Promise<boolean> {
    const row = this.rows.find(
      (item) => item.tokenHash === args.oldHash && item.revokedAt === null && item.expiresAt > args.now,
    );
    if (!row) return false;
    row.revokedAt = args.now;
    this.counter += 1;
    this.rows.push({ id: `rt-${this.counter}`, revokedAt: null, userId: args.userId, ...args.next });
    return true;
  }

  async revokeByHash(tokenHash: string, now: Date): Promise<void> {
    for (const row of this.rows) {
      if (row.tokenHash === tokenHash && row.revokedAt === null) row.revokedAt = now;
    }
  }
}

export interface StoredInvitation {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdById: string | null;
}

/** Reproduit le comportement du repository Prisma (remplacement, consommation atomique, effets sur le compte). */
export class InMemoryInvitationStore implements InvitationStore {
  readonly rows: StoredInvitation[] = [];
  private counter = 0;

  constructor(
    private readonly users: InMemoryUserStore,
    private readonly refreshStore: InMemoryRefreshTokenStore,
  ) {}

  async replacePending(args: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    createdById: string | null;
    now: Date;
  }): Promise<{ id: string }> {
    for (const row of this.rows) {
      if (row.userId === args.userId && row.usedAt === null && row.expiresAt > args.now) {
        row.expiresAt = args.now;
      }
    }
    this.counter += 1;
    const id = `10000000-0000-4000-8000-${String(this.counter).padStart(12, '0')}`;
    this.rows.push({
      id,
      userId: args.userId,
      tokenHash: args.tokenHash,
      expiresAt: args.expiresAt,
      usedAt: null,
      createdById: args.createdById,
    });
    return { id };
  }

  async findByTokenHash(tokenHash: string): Promise<InvitationWithUser | null> {
    return this.toRecord(this.rows.find((row) => row.tokenHash === tokenHash));
  }

  async findById(id: string): Promise<InvitationWithUser | null> {
    return this.toRecord(this.rows.find((row) => row.id === id));
  }

  // Aucun « await » dans le corps : la vérification et la mise à jour sont atomiques, comme la transaction SQL.
  async consume(args: {
    tokenHash: string;
    now: Date;
    passwordHash: string;
  }): Promise<{ userId: string } | null> {
    const row = this.rows.find((item) => item.tokenHash === args.tokenHash);
    const user = row ? this.users.users.get(row.userId) : undefined;
    if (!row || !user || user.status === 'DISABLED') return null;
    if (row.usedAt !== null || row.expiresAt <= args.now) return null;
    row.usedAt = args.now;
    user.passwordHash = args.passwordHash;
    user.status = 'ACTIVE';
    for (const token of this.refreshStore.rows) {
      if (token.userId === user.id && token.revokedAt === null) token.revokedAt = args.now;
    }
    return { userId: user.id };
  }

  private toRecord(row: StoredInvitation | undefined): InvitationWithUser | null {
    if (!row) return null;
    const user = this.users.users.get(row.userId);
    if (!user) return null;
    return {
      id: row.id,
      tokenHash: row.tokenHash,
      userId: row.userId,
      expiresAt: row.expiresAt,
      usedAt: row.usedAt,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        status: user.status,
      },
    };
  }
}

export class FakeAudit implements AuditRecorder {
  readonly entries: AuditEntry[] = [];

  async record(entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
  }

  actions(): string[] {
    return this.entries.map((entry) => entry.action);
  }
}

export interface StoredTag {
  id: string;
  name: string;
  description: string | null;
  roleCode: RoleCode;
  createdAt: Date;
}

export class InMemoryTagStore implements TagStore {
  readonly tags = new Map<string, StoredTag>();
  /** Rattachements « userId|tagId », partagés avec l'annuaire. */
  readonly memberships = new Set<string>();
  private counter = 0;

  constructor(private readonly now: () => Date) {}

  private toRecord(tag: StoredTag): TagRecord {
    const memberCount = [...this.memberships].filter((key) => key.endsWith(`|${tag.id}`)).length;
    return { ...tag, memberCount };
  }

  private nameTaken(roleCode: RoleCode, name: string, exceptId?: string): boolean {
    return [...this.tags.values()].some(
      (tag) => tag.roleCode === roleCode && tag.id !== exceptId && tag.name.toLowerCase() === name.toLowerCase(),
    );
  }

  async list(filter: { roleCode?: RoleCode }): Promise<TagRecord[]> {
    return [...this.tags.values()]
      .filter((tag) => !filter.roleCode || tag.roleCode === filter.roleCode)
      .sort((a, b) => a.roleCode.localeCompare(b.roleCode) || a.name.localeCompare(b.name))
      .map((tag) => this.toRecord(tag));
  }

  async getById(id: string): Promise<TagRecord | null> {
    const tag = this.tags.get(id);
    return tag ? this.toRecord(tag) : null;
  }

  async create(data: { name: string; description: string | null; roleCode: RoleCode }): Promise<TagRecord> {
    if (this.nameTaken(data.roleCode, data.name)) {
      throw new ConflictError('TAG_EXISTS', 'Ce rôle possède déjà une étiquette portant ce nom.');
    }
    this.counter += 1;
    const tag: StoredTag = {
      id: `30000000-0000-4000-8000-${String(this.counter).padStart(12, '0')}`,
      name: data.name,
      description: data.description,
      roleCode: data.roleCode,
      createdAt: this.now(),
    };
    this.tags.set(tag.id, tag);
    return this.toRecord(tag);
  }

  async update(id: string, changes: { name?: string; description?: string | null }): Promise<TagRecord | null> {
    const tag = this.tags.get(id);
    if (!tag) return null;
    if (changes.name !== undefined && this.nameTaken(tag.roleCode, changes.name, id)) {
      throw new ConflictError('TAG_EXISTS', 'Ce rôle possède déjà une étiquette portant ce nom.');
    }
    Object.assign(tag, changes);
    return this.toRecord(tag);
  }

  async delete(id: string): Promise<{ removedMemberships: number } | null> {
    if (!this.tags.has(id)) return null;
    const keys = [...this.memberships].filter((key) => key.endsWith(`|${id}`));
    keys.forEach((key) => this.memberships.delete(key));
    this.tags.delete(id);
    return { removedMemberships: keys.length };
  }
}

/** Reproduit UserRepository (annuaire des comptes) au-dessus des mêmes données que l'authentification. */
export class InMemoryDirectoryStore implements UserDirectoryStore, UserAssignmentStore {
  private counter = 1000;
  readonly createdAt = new Map<string, Date>();

  constructor(
    private readonly users: InMemoryUserStore,
    private readonly refreshStore: InMemoryRefreshTokenStore,
    private readonly invitationStore: InMemoryInvitationStore,
    private readonly tagStore: InMemoryTagStore,
    private readonly now: () => Date,
  ) {}

  private toRecord(user: AuthUserRecord): UserRecord {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      status: user.status,
      roles: [...user.roles],
      tags: [...this.tagStore.tags.values()]
        .filter((tag) => this.tagStore.memberships.has(`${user.id}|${tag.id}`))
        .map((tag) => ({ id: tag.id, name: tag.name, roleCode: tag.roleCode }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      emailVerifiedAt: user.status === 'ACTIVE' ? this.now() : null,
      lastLoginAt: this.users.lastLogins.get(user.id) ?? null,
      createdAt: this.createdAt.get(user.id) ?? this.now(),
    };
  }

  async list(filter: UserListFilter): Promise<{ items: UserRecord[]; total: number }> {
    const q = filter.q?.toLowerCase();
    const matching = [...this.users.users.values()]
      .filter((user) => !filter.status || user.status === filter.status)
      .filter((user) => !filter.role || user.roles.includes(filter.role))
      .filter(
        (user) =>
          !filter.manageableOnly || user.roles.every((role) => ADMINISTRATION_MANAGEABLE_ROLES.includes(role)),
      )
      .filter(
        (user) =>
          !q ||
          user.email.toLowerCase().includes(q) ||
          user.firstName.toLowerCase().includes(q) ||
          user.lastName.toLowerCase().includes(q),
      )
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName) || a.email.localeCompare(b.email));
    const start = (filter.page - 1) * filter.pageSize;
    return {
      items: matching.slice(start, start + filter.pageSize).map((user) => this.toRecord(user)),
      total: matching.length,
    };
  }

  async getById(id: string): Promise<UserRecord | null> {
    const user = this.users.users.get(id);
    return user ? this.toRecord(user) : null;
  }

  async findExistingEmails(emails: string[]): Promise<Set<string>> {
    const known = new Set([...this.users.users.values()].map((user) => user.email));
    return new Set(emails.filter((email) => known.has(email)));
  }

  // Aucun « await » entre la vérification et l'insertion : comme la contrainte d'unicité de la base.
  async create(data: { email: string; firstName: string; lastName: string; roles: RoleCode[] }): Promise<UserRecord> {
    if ([...this.users.users.values()].some((user) => user.email === data.email)) {
      throw new ConflictError('EMAIL_TAKEN', 'Un compte existe déjà avec cette adresse e-mail.');
    }
    this.counter += 1;
    const user: AuthUserRecord = {
      id: `20000000-0000-4000-8000-${String(this.counter).padStart(12, '0')}`,
      email: data.email,
      passwordHash: null,
      firstName: data.firstName,
      lastName: data.lastName,
      status: 'INVITED',
      roles: [...data.roles],
    };
    this.users.users.set(user.id, user);
    this.createdAt.set(user.id, this.now());
    return this.toRecord(user);
  }

  async updateProfile(
    id: string,
    changes: { firstName?: string; lastName?: string; email?: string },
    now: Date,
  ): Promise<{ user: UserRecord; invalidatedInvitations: number } | null> {
    const user = this.users.users.get(id);
    if (!user) return null;
    if (
      changes.email !== undefined &&
      [...this.users.users.values()].some((other) => other.id !== id && other.email === changes.email)
    ) {
      throw new ConflictError('EMAIL_TAKEN', 'Un compte existe déjà avec cette adresse e-mail.');
    }
    let invalidated = 0;
    if (changes.email !== undefined && changes.email !== user.email) {
      for (const row of this.invitationStore.rows) {
        if (row.userId === id && row.usedAt === null && row.expiresAt > now) {
          row.expiresAt = now;
          invalidated += 1;
        }
      }
    }
    Object.assign(user, changes);
    return { user: this.toRecord(user), invalidatedInvitations: invalidated };
  }

  async disable(id: string, now: Date): Promise<UserRecord | null> {
    const user = this.users.users.get(id);
    if (!user) return null;
    user.status = 'DISABLED';
    for (const token of this.refreshStore.rows) {
      if (token.userId === id && token.revokedAt === null) token.revokedAt = now;
    }
    return this.toRecord(user);
  }

  async enable(id: string): Promise<UserRecord | null> {
    const user = this.users.users.get(id);
    if (!user) return null;
    user.status = user.passwordHash ? 'ACTIVE' : 'INVITED';
    return this.toRecord(user);
  }

  async addRole(userId: string, role: RoleCode): Promise<{ changed: boolean; user: UserRecord } | null> {
    const user = this.users.users.get(userId);
    if (!user) return null;
    const changed = !user.roles.includes(role);
    if (changed) user.roles.push(role);
    return { changed, user: this.toRecord(user) };
  }

  async removeRole(
    userId: string,
    role: RoleCode,
  ): Promise<{ changed: boolean; removedTags: number; user: UserRecord } | null> {
    const user = this.users.users.get(userId);
    if (!user) return null;
    const changed = user.roles.includes(role);
    const remaining = user.roles.filter((code) => code !== role);
    if (remaining.length === 0) {
      throw new ConflictError('LAST_ROLE', 'Un compte doit conserver au moins un rôle.');
    }
    let removedTags = 0;
    for (const tag of this.tagStore.tags.values()) {
      if (tag.roleCode === role && this.tagStore.memberships.delete(`${userId}|${tag.id}`)) removedTags += 1;
    }
    user.roles = remaining;
    return { changed, removedTags, user: this.toRecord(user) };
  }

  async addTag(userId: string, tagId: string): Promise<{ changed: boolean; user: UserRecord } | null> {
    const user = this.users.users.get(userId);
    const tag = this.tagStore.tags.get(tagId);
    if (!user || !tag) return null;
    if (!user.roles.includes(tag.roleCode)) {
      throw new UnprocessableError('TAG_ROLE_MISMATCH', "Cette étiquette appartient à un rôle que le compte ne possède pas.");
    }
    const key = `${userId}|${tagId}`;
    const changed = !this.tagStore.memberships.has(key);
    this.tagStore.memberships.add(key);
    return { changed, user: this.toRecord(user) };
  }

  async removeTag(userId: string, tagId: string): Promise<{ changed: boolean; user: UserRecord } | null> {
    const user = this.users.users.get(userId);
    if (!user) return null;
    const changed = this.tagStore.memberships.delete(`${userId}|${tagId}`);
    return { changed, user: this.toRecord(user) };
  }
}

export class FakeEmailPublisher implements EmailJobPublisher {
  readonly jobs: InvitationJobPayload[] = [];
  readonly messageJobs: MessageJobPayload[] = [];
  failMessageJobs = false;

  async enqueueInvitation(payload: InvitationJobPayload): Promise<void> {
    this.jobs.push(payload);
  }

  async enqueueMessage(payload: MessageJobPayload): Promise<void> {
    if (this.failMessageJobs) {
      throw new Error('Redis indisponible');
    }
    this.messageJobs.push(payload);
  }
}

export interface NewTestUser {
  email?: string;
  /** null = compte invité sans mot de passe. */
  password?: string | null;
  status?: UserStatus;
  roles?: RoleCode[];
  firstName?: string;
  lastName?: string;
}

export function buildAuthKit() {
  const users = new InMemoryUserStore();
  const refreshStore = new InMemoryRefreshTokenStore();
  const clock = new FakeClock();
  const tokens = new TokenService({
    accessSecret: TEST_ACCESS_SECRET,
    refreshSecret: TEST_REFRESH_SECRET,
    accessTtlSeconds: 900,
  });
  const service = new AuthService(
    users,
    refreshStore,
    tokens,
    { refreshTtlDays: 7, bcryptRounds: 4 },
    clock.now,
  );

  const invitationStore = new InMemoryInvitationStore(users, refreshStore);
  const publisher = new FakeEmailPublisher();
  const invitationService = new InvitationService(
    invitationStore,
    users,
    publisher,
    { ttlDays: 7, bcryptRounds: 4 },
    clock.now,
  );

  const tagStore = new InMemoryTagStore(clock.now);
  const directory = new InMemoryDirectoryStore(users, refreshStore, invitationStore, tagStore, clock.now);
  const audit = new FakeAudit();
  const userService = new UserService(directory, invitationService, audit, clock.now);
  const tagService = new TagService(tagStore, audit);
  const assignmentService = new UserAssignmentService(directory, tagStore, audit);

  let counter = 0;
  async function addUser(input: NewTestUser = {}): Promise<AuthUserRecord> {
    counter += 1;
    const password = input.password === undefined ? TEST_PASSWORD : input.password;
    const user: AuthUserRecord = {
      id: `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
      email: input.email ?? `user${counter}@test.local`,
      passwordHash: password === null ? null : await bcrypt.hash(password, 4),
      firstName: input.firstName ?? 'Awa',
      lastName: input.lastName ?? 'Diallo',
      status: input.status ?? 'ACTIVE',
      roles: input.roles ?? ['ELEVE'],
    };
    users.users.set(user.id, user);
    return user;
  }

  return {
    users,
    refreshStore,
    clock,
    tokens,
    service,
    invitationStore,
    publisher,
    invitationService,
    directory,
    audit,
    userService,
    tagStore,
    tagService,
    assignmentService,
    addUser,
  };
}

export type AuthKit = ReturnType<typeof buildAuthKit>;
