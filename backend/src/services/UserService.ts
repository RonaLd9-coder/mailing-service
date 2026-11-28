import { logger } from '../config/logger';
import type { RoleCode } from '../domain/roles';
import { canManageRoles, isAccountManager } from '../domain/users';
import type { TagRef, UserDirectoryStore, UserRecord } from '../repositories/contracts';
import type { CreateUserInput, ImportUsersQuery, ListUsersQuery, UpdateUserInput } from '../schemas/user.schema';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import type { Page } from '../utils/pagination';
import type { PublicUser } from './AuthService';
import type { AuditRecorder } from './AuditService';
import type { InvitationService } from './InvitationService';
import { parseUsersCsv, type CsvRowError } from './UserCsvParser';

/** Ce que l'API expose d'un compte : jamais de hash, jamais de jeton. */
export interface UserDto {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  roles: RoleCode[];
  tags: TagRef[];
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export function toUserDto(user: UserRecord): UserDto {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    status: user.status,
    roles: [...user.roles],
    tags: user.tags.map((tag) => ({ ...tag })),
    emailVerifiedAt: user.emailVerifiedAt,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export interface ImportResult {
  dryRun: boolean;
  totalRows: number;
  validRows: number;
  createdCount: number;
  invitationsQueued: number;
  invitationsFailed: number;
  errors: CsvRowError[];
}

export class UserService {
  constructor(
    private readonly users: UserDirectoryStore,
    private readonly invitations: Pick<InvitationService, 'invite'>,
    private readonly audit: AuditRecorder,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** L'administration ne voit que les comptes qu'elle a le droit de gérer ; l'ADMIN voit tout. */
  async list(actor: PublicUser, query: ListUsersQuery): Promise<Page<UserDto>> {
    this.assertManager(actor);
    const { items, total } = await this.users.list({
      q: query.q,
      status: query.status,
      role: query.role,
      manageableOnly: !actor.roles.includes('ADMIN'),
      page: query.page,
      pageSize: query.pageSize,
    });
    return { items: items.map(toUserDto), page: query.page, pageSize: query.pageSize, total };
  }

  async get(actor: PublicUser, id: string): Promise<UserDto> {
    return toUserDto(await this.loadManageable(actor, id));
  }

  /** UC03 : création d'un compte INVITED (RG02, RG03) et, par défaut, envoi de l'invitation. */
  async create(
    actor: PublicUser,
    input: CreateUserInput,
    ip: string | null,
  ): Promise<{ user: UserDto; invitationQueued: boolean }> {
    this.assertManager(actor);
    this.assertCanAssign(actor, input.roles);

    const user = await this.users.create({
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      roles: input.roles,
    });
    const invitationQueued = input.sendInvitation ? await this.tryInvite(actor, user.id) : false;

    await this.audit.record({
      actorId: actor.id,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: user.id,
      metadata: { email: user.email, roles: user.roles, invitationQueued },
      ip,
    });
    return { user: toUserDto(user), invitationQueued };
  }

  /**
   * UC03 : import CSV. Les lignes valides sont créées, les autres sont rapportées avec leur numéro de ligne.
   * Avec dryRun, rien n'est créé : on annonce seulement ce qui se passerait.
   */
  async importCsv(
    actor: PublicUser,
    file: Buffer,
    options: ImportUsersQuery,
    ip: string | null,
  ): Promise<ImportResult> {
    this.assertManager(actor);
    const parsed = parseUsersCsv(file, options.defaultRole ? [options.defaultRole] : undefined);
    const errors: CsvRowError[] = [...parsed.errors];
    const candidates = [];

    for (const row of parsed.rows) {
      if (!canManageRoles(actor.roles, row.roles)) {
        errors.push({
          line: row.line,
          email: row.email,
          message: "Vous n'avez pas le droit de créer un compte avec ce rôle.",
        });
      } else {
        candidates.push(row);
      }
    }

    const existing = await this.users.findExistingEmails(candidates.map((row) => row.email));
    const toCreate = [];
    for (const row of candidates) {
      if (existing.has(row.email)) {
        errors.push({ line: row.line, email: row.email, message: 'Un compte existe déjà avec cette adresse e-mail.' });
      } else {
        toCreate.push(row);
      }
    }

    const totalRows = parsed.rows.length + parsed.errors.length;
    if (options.dryRun) {
      return {
        dryRun: true,
        totalRows,
        validRows: toCreate.length,
        createdCount: 0,
        invitationsQueued: 0,
        invitationsFailed: 0,
        errors: sortErrors(errors),
      };
    }

    const created: UserRecord[] = [];
    for (const row of toCreate) {
      try {
        created.push(
          await this.users.create({
            email: row.email,
            firstName: row.firstName,
            lastName: row.lastName,
            roles: row.roles,
          }),
        );
      } catch (error) {
        // Une adresse créée entre-temps par quelqu'un d'autre : cette ligne échoue, pas tout l'import.
        if (error instanceof ConflictError && error.code === 'EMAIL_TAKEN') {
          errors.push({ line: row.line, email: row.email, message: 'Un compte existe déjà avec cette adresse e-mail.' });
        } else {
          throw error;
        }
      }
    }

    let invitationsQueued = 0;
    let invitationsFailed = 0;
    if (options.sendInvitations) {
      for (const user of created) {
        if (await this.tryInvite(actor, user.id)) {
          invitationsQueued += 1;
        } else {
          invitationsFailed += 1;
        }
      }
    }

    await this.audit.record({
      actorId: actor.id,
      action: 'USERS_IMPORTED',
      entityType: 'User',
      metadata: {
        totalRows,
        created: created.length,
        rejectedRows: errors.length,
        invitationsQueued,
        invitationsFailed,
        userIds: created.map((user) => user.id),
      },
      ip,
    });

    return {
      dryRun: false,
      totalRows,
      validRows: toCreate.length,
      createdCount: created.length,
      invitationsQueued,
      invitationsFailed,
      errors: sortErrors(errors),
    };
  }

  /**
   * Modifie prénom, nom, e-mail. L'e-mail n'est modifiable que tant que le compte n'a jamais été activé
   * (adresse non vérifiée). Si l'adresse change et qu'une invitation était en attente, elle est annulée
   * (le lien envoyé à l'ancienne adresse ne doit plus servir) et une nouvelle part vers la nouvelle adresse.
   */
  async update(
    actor: PublicUser,
    id: string,
    changes: UpdateUserInput,
    ip: string | null,
  ): Promise<{ user: UserDto; invitationQueued: boolean }> {
    const target = await this.loadManageable(actor, id);
    const emailChanges = changes.email !== undefined && changes.email !== target.email;
    if (emailChanges && target.status !== 'INVITED') {
      throw new ConflictError(
        'EMAIL_LOCKED',
        "L'adresse e-mail ne peut être modifiée que tant que le compte n'a pas été activé.",
      );
    }

    const result = await this.users.updateProfile(id, changes, this.clock());
    if (!result) {
      throw new NotFoundError('Utilisateur introuvable');
    }
    const invitationQueued = result.invalidatedInvitations > 0 ? await this.tryInvite(actor, id) : false;

    await this.audit.record({
      actorId: actor.id,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: id,
      metadata: {
        fields: Object.keys(changes),
        ...(emailChanges ? { previousEmail: target.email, newEmail: changes.email } : {}),
        invitationQueued,
      },
      ip,
    });
    return { user: toUserDto(result.user), invitationQueued };
  }

  /** RG06 : un compte désactivé ne peut plus se connecter ; ses sessions sont fermées. Sans effet s'il l'est déjà. */
  async disable(actor: PublicUser, id: string, ip: string | null): Promise<UserDto> {
    if (actor.id === id) {
      throw new ConflictError('CANNOT_DISABLE_SELF', 'Vous ne pouvez pas désactiver votre propre compte.');
    }
    const target = await this.loadManageable(actor, id);
    if (target.status === 'DISABLED') {
      return toUserDto(target);
    }
    const updated = await this.users.disable(id, this.clock());
    if (!updated) {
      throw new NotFoundError('Utilisateur introuvable');
    }
    await this.audit.record({
      actorId: actor.id,
      action: 'USER_DISABLED',
      entityType: 'User',
      entityId: id,
      metadata: { email: updated.email },
      ip,
    });
    return toUserDto(updated);
  }

  /** Réactive un compte désactivé : ACTIVE s'il avait déjà un mot de passe, sinon INVITED. Sans effet sinon. */
  async enable(actor: PublicUser, id: string, ip: string | null): Promise<UserDto> {
    const target = await this.loadManageable(actor, id);
    if (target.status !== 'DISABLED') {
      return toUserDto(target);
    }
    const updated = await this.users.enable(id);
    if (!updated) {
      throw new NotFoundError('Utilisateur introuvable');
    }
    await this.audit.record({
      actorId: actor.id,
      action: 'USER_ENABLED',
      entityType: 'User',
      entityId: id,
      metadata: { email: updated.email, status: updated.status },
      ip,
    });
    return toUserDto(updated);
  }

  /** UC03, RG05, H9 : (ré)envoie une invitation. Sert aussi de « mot de passe oublié ». */
  async resendInvitation(actor: PublicUser, id: string, ip: string | null): Promise<{ expiresAt: Date }> {
    const result = await this.invitations.invite(actor, id);
    await this.audit.record({
      actorId: actor.id,
      action: 'INVITATION_SENT',
      entityType: 'User',
      entityId: id,
      ip,
    });
    return result;
  }

  private assertManager(actor: PublicUser): void {
    if (!isAccountManager(actor.roles)) {
      throw new ForbiddenError();
    }
  }

  private assertCanAssign(actor: PublicUser, roles: readonly RoleCode[]): void {
    if (!canManageRoles(actor.roles, roles)) {
      throw new ForbiddenError('FORBIDDEN', "L'administration ne peut gérer que des élèves et des professeurs.");
    }
  }

  private async loadManageable(actor: PublicUser, id: string): Promise<UserRecord> {
    this.assertManager(actor);
    const target = await this.users.getById(id);
    if (!target) {
      throw new NotFoundError('Utilisateur introuvable');
    }
    this.assertCanAssign(actor, target.roles);
    return target;
  }

  /** Le compte existe déjà : si la file d'e-mails est indisponible, on le signale sans annuler la création. */
  private async tryInvite(actor: PublicUser, userId: string): Promise<boolean> {
    try {
      await this.invitations.invite(actor, userId);
      return true;
    } catch (error) {
      logger.error("Invitation non mise en file après la création du compte", {
        userId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}

function sortErrors(errors: CsvRowError[]): CsvRowError[] {
  return [...errors].sort((a, b) => a.line - b.line);
}
