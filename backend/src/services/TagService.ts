import type { TagRecord, TagStore } from '../repositories/contracts';
import type { CreateTagInput, ListTagsQuery, UpdateTagInput } from '../schemas/tag.schema';
import { ForbiddenError, NotFoundError } from '../utils/errors';
import type { PublicUser } from './AuthService';
import type { AuditRecorder } from './AuditService';

export interface TagDto {
  id: string;
  name: string;
  description: string | null;
  roleCode: string;
  memberCount: number;
  createdAt: Date;
}

function toDto(tag: TagRecord): TagDto {
  return {
    id: tag.id,
    name: tag.name,
    description: tag.description,
    roleCode: tag.roleCode,
    memberCount: tag.memberCount,
    createdAt: tag.createdAt,
  };
}

/** RG08 : les étiquettes sont créées par l'ADMIN et rattachées à un rôle. */
export class TagService {
  constructor(
    private readonly tags: TagStore,
    private readonly audit: AuditRecorder,
  ) {}

  /** Lecture ouverte à tout utilisateur connecté : elle sert au choix des groupes de diffusion. */
  async list(query: ListTagsQuery): Promise<TagDto[]> {
    const tags = await this.tags.list({ roleCode: query.role });
    return tags.map(toDto);
  }

  async create(actor: PublicUser, input: CreateTagInput, ip: string | null): Promise<TagDto> {
    this.assertAdmin(actor);
    const tag = await this.tags.create({
      name: input.name,
      description: input.description,
      roleCode: input.roleCode,
      createdById: actor.id,
    });
    await this.audit.record({
      actorId: actor.id,
      action: 'TAG_CREATED',
      entityType: 'Tag',
      entityId: tag.id,
      metadata: { name: tag.name, roleCode: tag.roleCode },
      ip,
    });
    return toDto(tag);
  }

  async update(actor: PublicUser, id: string, changes: UpdateTagInput, ip: string | null): Promise<TagDto> {
    this.assertAdmin(actor);
    const before = await this.tags.getById(id);
    if (!before) {
      throw new NotFoundError('Étiquette introuvable');
    }
    const tag = await this.tags.update(id, changes);
    if (!tag) {
      throw new NotFoundError('Étiquette introuvable');
    }
    await this.audit.record({
      actorId: actor.id,
      action: 'TAG_UPDATED',
      entityType: 'Tag',
      entityId: id,
      metadata: {
        fields: Object.keys(changes),
        ...(changes.name !== undefined && changes.name !== before.name
          ? { previousName: before.name, newName: changes.name }
          : {}),
      },
      ip,
    });
    return toDto(tag);
  }

  async delete(actor: PublicUser, id: string, ip: string | null): Promise<{ removedMemberships: number }> {
    this.assertAdmin(actor);
    const tag = await this.tags.getById(id);
    if (!tag) {
      throw new NotFoundError('Étiquette introuvable');
    }
    const result = await this.tags.delete(id);
    if (!result) {
      throw new NotFoundError('Étiquette introuvable');
    }
    await this.audit.record({
      actorId: actor.id,
      action: 'TAG_DELETED',
      entityType: 'Tag',
      entityId: id,
      metadata: { name: tag.name, roleCode: tag.roleCode, removedMemberships: result.removedMemberships },
      ip,
    });
    return result;
  }

  private assertAdmin(actor: PublicUser): void {
    if (!actor.roles.includes('ADMIN')) {
      throw new ForbiddenError();
    }
  }
}
