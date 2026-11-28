import type { RoleCode } from '../../src/domain/roles';
import type { SendRuleRow } from '../../src/domain/sending';
import type {
  DirectoryGroup,
  DirectoryUser,
  RecipientDirectoryStore,
  SendRuleStore,
  SettingsStore,
} from '../../src/repositories/contracts';
import { DirectoryService } from '../../src/services/DirectoryService';
import { RecipientResolver } from '../../src/services/RecipientResolver';
import type { AuthKit, InMemoryTagStore, InMemoryUserStore } from './fakes';

/** Annuaire en mémoire construit à partir des mêmes comptes et étiquettes que le reste des tests. */
export class InMemoryRecipientDirectory implements RecipientDirectoryStore {
  constructor(
    private readonly users: InMemoryUserStore,
    private readonly tagStore: InMemoryTagStore,
  ) {}

  private toDirectoryUser(id: string): DirectoryUser {
    const user = this.users.users.get(id);
    if (!user) {
      throw new Error(`Compte de test inconnu : ${id}`);
    }
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      status: user.status,
      roles: [...user.roles],
      tags: [...this.tagStore.tags.values()]
        .filter((tag) => this.tagStore.memberships.has(`${user.id}|${tag.id}`))
        .map((tag) => ({ id: tag.id, name: tag.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    };
  }

  async findUsersByIds(ids: string[]): Promise<DirectoryUser[]> {
    return ids.filter((id) => this.users.users.has(id)).map((id) => this.toDirectoryUser(id));
  }

  async searchActiveUsers(filter: {
    q?: string;
    roles: RoleCode[];
    excludeUserId: string;
    limit: number;
  }): Promise<DirectoryUser[]> {
    const words = (filter.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    return [...this.users.users.values()]
      .filter(
        (user) =>
          user.status === 'ACTIVE' &&
          user.id !== filter.excludeUserId &&
          user.roles.some((role) => filter.roles.includes(role)) &&
          words.every(
            (word) => user.firstName.toLowerCase().includes(word) || user.lastName.toLowerCase().includes(word),
          ),
      )
      .sort((a, b) => a.lastName.localeCompare(b.lastName, 'fr') || a.firstName.localeCompare(b.firstName, 'fr'))
      .slice(0, filter.limit)
      .map((user) => this.toDirectoryUser(user.id));
  }

  async listGroups(): Promise<DirectoryGroup[]> {
    return [...this.tagStore.tags.values()].map((tag) => ({
      id: tag.id,
      name: tag.name,
      description: tag.description,
      roleCode: tag.roleCode,
      memberCount: [...this.tagStore.memberships].filter((key) => {
        const [userId, tagId] = key.split('|');
        return tagId === tag.id && this.users.users.get(userId ?? '')?.status === 'ACTIVE';
      }).length,
    }));
  }

  async findGroupsByIds(ids: string[]): Promise<Array<{ id: string; name: string; roleCode: RoleCode }>> {
    return ids
      .map((id) => this.tagStore.tags.get(id))
      .filter((tag): tag is NonNullable<typeof tag> => tag !== undefined)
      .map((tag) => ({ id: tag.id, name: tag.name, roleCode: tag.roleCode }));
  }

  async listActiveGroupMembers(tagIds: string[]): Promise<Array<{ tagId: string; user: DirectoryUser }>> {
    const result: Array<{ tagId: string; user: DirectoryUser }> = [];
    for (const key of this.tagStore.memberships) {
      const [userId, tagId] = key.split('|');
      const user = this.users.users.get(userId ?? '');
      if (tagId && tagIds.includes(tagId) && user?.status === 'ACTIVE') {
        result.push({ tagId, user: this.toDirectoryUser(user.id) });
      }
    }
    return result;
  }
}

/** Matrice du seed : un élève écrit aux élèves, professeurs et à l'administration ; les autres écrivent à tous. */
export const DEFAULT_SEND_RULES: SendRuleRow[] = [
  { from: 'ELEVE', to: 'ELEVE' },
  { from: 'ELEVE', to: 'PROFESSEUR' },
  { from: 'ELEVE', to: 'ADMINISTRATION' },
  ...(['PROFESSEUR', 'ADMINISTRATION', 'ADMIN'] as const).flatMap((from) =>
    (['ADMIN', 'ADMINISTRATION', 'PROFESSEUR', 'ELEVE'] as const).map((to) => ({ from, to })),
  ),
];

export class FakeSendRules implements SendRuleStore {
  constructor(public rules: SendRuleRow[] = DEFAULT_SEND_RULES) {}

  async listRules(): Promise<SendRuleRow[]> {
    return this.rules;
  }
}

export class FakeSettings implements SettingsStore {
  readonly values = new Map<string, number>();

  async getNumber(key: string, fallback: number): Promise<number> {
    return this.values.get(key) ?? fallback;
  }
}

export function buildRecipientKit(kit: Pick<AuthKit, 'users' | 'tagStore'>) {
  const store = new InMemoryRecipientDirectory(kit.users, kit.tagStore);
  const sendRules = new FakeSendRules();
  const settings = new FakeSettings();
  const resolver = new RecipientResolver(store, sendRules, settings);
  const directoryService = new DirectoryService(store, sendRules, resolver);
  return { store, sendRules, settings, resolver, directoryService };
}

let tagCounter = 0;

/** Crée une étiquette et y rattache les comptes donnés. */
export function addTag(
  kit: Pick<AuthKit, 'tagStore'>,
  name: string,
  roleCode: RoleCode,
  memberIds: string[] = [],
): string {
  tagCounter += 1;
  const id = `20000000-0000-4000-8000-${String(tagCounter).padStart(12, '0')}`;
  kit.tagStore.tags.set(id, { id, name, description: null, roleCode, createdAt: new Date() });
  for (const memberId of memberIds) {
    kit.tagStore.memberships.add(`${memberId}|${id}`);
  }
  return id;
}
