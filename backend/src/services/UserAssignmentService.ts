import type { RoleCode } from '../domain/roles';
import type { TagStore, UserAssignmentStore, UserDirectoryStore } from '../repositories/contracts';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import type { PublicUser } from './AuthService';
import type { AuditRecorder } from './AuditService';
import { toUserDto, type UserDto } from './UserService';

/** UC04 : rôles (RG07) et étiquettes (RG08) d'un compte existant. Réservé à l'ADMIN. */
export class UserAssignmentService {
  constructor(
    private readonly users: Pick<UserDirectoryStore, 'getById'> & UserAssignmentStore,
    private readonly tags: Pick<TagStore, 'getById'>,
    private readonly audit: AuditRecorder,
  ) {}

  async addRole(actor: PublicUser, userId: string, role: RoleCode, ip: string | null): Promise<UserDto> {
    this.assertAdmin(actor);
    this.assertNotSelf(actor, userId);
    const result = await this.users.addRole(userId, role);
    if (!result) {
      throw new NotFoundError('Utilisateur introuvable');
    }
    if (result.changed) {
      await this.audit.record({
        actorId: actor.id,
        action: 'ROLE_ADDED',
        entityType: 'User',
        entityId: userId,
        metadata: { role, email: result.user.email },
        ip,
      });
    }
    return toUserDto(result.user);
  }

  /** Retirer un rôle retire aussi les étiquettes de ce rôle (RG08). Un compte garde au moins un rôle. */
  async removeRole(actor: PublicUser, userId: string, role: RoleCode, ip: string | null): Promise<UserDto> {
    this.assertAdmin(actor);
    this.assertNotSelf(actor, userId);
    const result = await this.users.removeRole(userId, role);
    if (!result) {
      throw new NotFoundError('Utilisateur introuvable');
    }
    if (result.changed) {
      await this.audit.record({
        actorId: actor.id,
        action: 'ROLE_REMOVED',
        entityType: 'User',
        entityId: userId,
        metadata: { role, email: result.user.email, removedTags: result.removedTags },
        ip,
      });
    }
    return toUserDto(result.user);
  }

  async addTag(actor: PublicUser, userId: string, tagId: string, ip: string | null): Promise<UserDto> {
    this.assertAdmin(actor);
    const [user, tag] = await Promise.all([this.users.getById(userId), this.tags.getById(tagId)]);
    if (!user) {
      throw new NotFoundError('Utilisateur introuvable');
    }
    if (!tag) {
      throw new NotFoundError('Étiquette introuvable');
    }
    const result = await this.users.addTag(userId, tagId);
    if (!result) {
      throw new NotFoundError('Utilisateur ou étiquette introuvable');
    }
    if (result.changed) {
      await this.audit.record({
        actorId: actor.id,
        action: 'TAG_ASSIGNED',
        entityType: 'User',
        entityId: userId,
        metadata: { tagId, tagName: tag.name, roleCode: tag.roleCode, email: result.user.email },
        ip,
      });
    }
    return toUserDto(result.user);
  }

  async removeTag(actor: PublicUser, userId: string, tagId: string, ip: string | null): Promise<UserDto> {
    this.assertAdmin(actor);
    const tag = await this.tags.getById(tagId);
    const result = await this.users.removeTag(userId, tagId);
    if (!result) {
      throw new NotFoundError('Utilisateur introuvable');
    }
    if (result.changed) {
      await this.audit.record({
        actorId: actor.id,
        action: 'TAG_UNASSIGNED',
        entityType: 'User',
        entityId: userId,
        metadata: { tagId, tagName: tag?.name ?? null, email: result.user.email },
        ip,
      });
    }
    return toUserDto(result.user);
  }

  private assertAdmin(actor: PublicUser): void {
    if (!actor.roles.includes('ADMIN')) {
      throw new ForbiddenError();
    }
  }

  /** Un ADMIN ne peut pas modifier ses propres rôles : il pourrait se retirer l'accès d'administration. */
  private assertNotSelf(actor: PublicUser, userId: string): void {
    if (actor.id === userId) {
      throw new ConflictError('CANNOT_CHANGE_OWN_ROLES', 'Vous ne pouvez pas modifier vos propres rôles.');
    }
  }
}
