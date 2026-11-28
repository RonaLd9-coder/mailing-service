import type { RecipientsInput, ResolvedRecipients } from '../domain/recipients';
import { allowedTargetRoles, canSendToGroups } from '../domain/sending';
import type { DirectoryGroup, DirectoryUser, RecipientDirectoryStore, SendRuleStore } from '../repositories/contracts';
import { ForbiddenError } from '../utils/errors';
import type { PublicUser } from './AuthService';
import type { RecipientResolver } from './RecipientResolver';

export const DIRECTORY_DEFAULT_LIMIT = 20;
export const DIRECTORY_MAX_LIMIT = 50;

/** Annuaire pour la rédaction : uniquement les personnes que l'utilisateur a le droit de joindre (RG09, RG10). */
export class DirectoryService {
  constructor(
    private readonly directory: RecipientDirectoryStore,
    private readonly sendRules: SendRuleStore,
    private readonly resolver: RecipientResolver,
  ) {}

  async searchUsers(actor: PublicUser, q: string | undefined, limit: number): Promise<DirectoryUser[]> {
    const allowed = allowedTargetRoles(await this.sendRules.listRules(), actor.roles);
    return this.directory.searchActiveUsers({
      ...(q ? { q } : {}),
      roles: [...allowed],
      excludeUserId: actor.id,
      limit: Math.min(Math.max(limit, 1), DIRECTORY_MAX_LIMIT),
    });
  }

  async listGroups(actor: PublicUser): Promise<DirectoryGroup[]> {
    if (!canSendToGroups(actor.roles)) {
      throw new ForbiddenError('FORBIDDEN', "Vous n'avez pas le droit d'écrire à un groupe.");
    }
    return this.directory.listGroups();
  }

  /** Aperçu de la rédaction : montre combien de personnes recevraient le message, sans rien envoyer. */
  resolveRecipients(actor: PublicUser, input: RecipientsInput): Promise<ResolvedRecipients> {
    return this.resolver.resolve(actor, input);
  }
}
