import type { RecipientsInput, RecipientTarget, ResolvedRecipient, ResolvedRecipients } from '../domain/recipients';
import type { RoleCode } from '../domain/roles';
import { allowedTargetRoles, canReach, canSendToGroups, hasIndividualRecipientCap } from '../domain/sending';
import type { RecipientType } from '../domain/visibility';
import type { RecipientDirectoryStore, SendRuleStore, SettingsStore } from '../repositories/contracts';
import { RecipientError } from '../utils/errors';

export const STUDENT_MAX_RECIPIENTS_KEY = 'studentMaxRecipients';
export const DEFAULT_STUDENT_MAX_RECIPIENTS = 5;

export interface RecipientSender {
  id: string;
  roles: readonly RoleCode[];
}

const TYPE_RANK: Record<RecipientType, number> = { TO: 0, CC: 1, BCC: 2 };

interface Entry {
  type: RecipientType;
  target: RecipientTarget;
}

function flatten(input: RecipientsInput): Entry[] {
  return [
    ...input.to.map((target) => ({ type: 'TO' as const, target })),
    ...input.cc.map((target) => ({ type: 'CC' as const, target })),
    ...input.bcc.map((target) => ({ type: 'BCC' as const, target })),
  ];
}

function fullName(user: { firstName: string; lastName: string }): string {
  return `${user.firstName} ${user.lastName}`;
}

/**
 * Transforme ce que l'expéditeur a saisi (utilisateurs et étiquettes, en TO / CC / BCC) en liste finale de
 * destinataires individuels, en appliquant RG09 à RG12. Ne dépend ni d'Express ni de Prisma.
 */
export class RecipientResolver {
  constructor(
    private readonly directory: RecipientDirectoryStore,
    private readonly sendRules: SendRuleStore,
    private readonly settings: SettingsStore,
  ) {}

  async resolve(sender: RecipientSender, input: RecipientsInput): Promise<ResolvedRecipients> {
    const entries = flatten(input);
    if (entries.length === 0) {
      throw new RecipientError('NO_RECIPIENT', 'Choisissez au moins un destinataire.');
    }

    const userEntries = entries.filter((entry) => entry.target.userId !== undefined);
    const tagEntries = entries.filter((entry) => entry.target.tagId !== undefined);

    // RG11 : pas de groupes pour les élèves.
    if (tagEntries.length > 0 && !canSendToGroups(sender.roles)) {
      throw new RecipientError('GROUP_FORBIDDEN', "Vous n'avez pas le droit d'écrire à un groupe.");
    }

    const directIds = [...new Set(userEntries.map((entry) => entry.target.userId as string))];

    // RG12 : nombre maximal de destinataires individuels pour un élève.
    if (hasIndividualRecipientCap(sender.roles)) {
      const max = await this.settings.getNumber(STUDENT_MAX_RECIPIENTS_KEY, DEFAULT_STUDENT_MAX_RECIPIENTS);
      if (directIds.length > max) {
        throw new RecipientError(
          'TOO_MANY_RECIPIENTS',
          `Vous pouvez écrire à ${max} destinataire(s) individuel(s) au maximum par message.`,
          { max, count: directIds.length },
        );
      }
    }

    if (directIds.includes(sender.id)) {
      throw new RecipientError('SELF_RECIPIENT', 'Vous ne pouvez pas vous choisir comme destinataire.');
    }

    const allowedRoles = allowedTargetRoles(await this.sendRules.listRules(), sender.roles);

    const merged = new Map<string, ResolvedRecipient>();
    const upsert = (
      user: { id: string; firstName: string; lastName: string },
      type: RecipientType,
      viaTag: { id: string; name: string } | null,
    ): void => {
      const existing = merged.get(user.id);
      if (!existing) {
        merged.set(user.id, { userId: user.id, firstName: user.firstName, lastName: user.lastName, type, viaTag });
        return;
      }
      // Le même utilisateur désigné plusieurs fois : la mention la plus visible l'emporte (TO > CC > BCC),
      // et une désignation directe l'emporte sur celle qui vient d'une étiquette.
      if (TYPE_RANK[type] < TYPE_RANK[existing.type]) {
        existing.type = type;
      }
      if (viaTag === null) {
        existing.viaTag = null;
      }
    };

    // Destinataires désignés un par un (RG09 : actifs ; RG10 : matrice d'envoi).
    const found = new Map((await this.directory.findUsersByIds(directIds)).map((user) => [user.id, user]));
    const unknown = directIds.filter((id) => found.get(id)?.status !== 'ACTIVE');
    if (unknown.length > 0) {
      throw new RecipientError(
        'RECIPIENT_NOT_FOUND',
        'Certains destinataires sont introuvables ou ne sont pas actifs.',
        { userIds: unknown },
      );
    }
    const forbidden = [...found.values()].filter((user) => !canReach(allowedRoles, user.roles));
    if (forbidden.length > 0) {
      throw new RecipientError(
        'RECIPIENT_FORBIDDEN',
        "Vous n'avez pas le droit d'écrire à certains destinataires.",
        { recipients: forbidden.map((user) => ({ userId: user.id, name: fullName(user) })) },
      );
    }
    for (const entry of userEntries) {
      const user = found.get(entry.target.userId as string);
      if (user) {
        upsert(user, entry.type, null);
      }
    }

    // Étiquettes : développées en destinataires individuels au moment de l'envoi (RG11).
    const tagIds = [...new Set(tagEntries.map((entry) => entry.target.tagId as string))];
    const groups = await this.directory.findGroupsByIds(tagIds);
    const groupById = new Map(groups.map((group) => [group.id, group]));
    const missingTags = tagIds.filter((id) => !groupById.has(id));
    if (missingTags.length > 0) {
      throw new RecipientError('TAG_NOT_FOUND', 'Certains groupes sont introuvables.', { tagIds: missingTags });
    }
    const members = await this.directory.listActiveGroupMembers(tagIds);
    const membersByTag = new Map<string, typeof members>();
    for (const member of members) {
      membersByTag.set(member.tagId, [...(membersByTag.get(member.tagId) ?? []), member]);
    }
    for (const entry of tagEntries) {
      const tag = groupById.get(entry.target.tagId as string);
      if (!tag) {
        continue;
      }
      for (const member of membersByTag.get(tag.id) ?? []) {
        // L'expéditeur ne reçoit pas de copie de son propre envoi ; les non-joignables sont ignorés.
        if (member.user.id !== sender.id && canReach(allowedRoles, member.user.roles)) {
          upsert(member.user, entry.type, { id: tag.id, name: tag.name });
        }
      }
    }

    const recipients = [...merged.values()].sort(
      (a, b) =>
        TYPE_RANK[a.type] - TYPE_RANK[b.type] ||
        a.lastName.localeCompare(b.lastName, 'fr') ||
        a.firstName.localeCompare(b.firstName, 'fr'),
    );
    if (recipients.length === 0) {
      throw new RecipientError('NO_RECIPIENT', 'Les groupes choisis ne contiennent aucun destinataire joignable.');
    }

    const resolvedGroups = tagIds.map((id) => {
      const tag = groupById.get(id);
      return {
        tagId: id,
        name: tag?.name ?? '',
        count: recipients.filter((recipient) => recipient.viaTag?.id === id).length,
      };
    });

    return { recipients, groups: resolvedGroups, total: recipients.length };
  }

  /**
   * Parmi ces utilisateurs, ceux que l'expéditeur peut effectivement joindre (actifs, rôle autorisé, pas lui-même).
   * Sert à préremplir une réponse : on écarte les personnes injoignables au lieu de faire échouer l'envoi.
   */
  async partitionReachable(
    sender: RecipientSender,
    userIds: string[],
  ): Promise<{
    reachable: Array<{ id: string; firstName: string; lastName: string }>;
    skipped: Array<{ id: string; name: string }>;
  }> {
    const allowedRoles = allowedTargetRoles(await this.sendRules.listRules(), sender.roles);
    const users = await this.directory.findUsersByIds([...new Set(userIds)]);
    const reachable: Array<{ id: string; firstName: string; lastName: string }> = [];
    const skipped: Array<{ id: string; name: string }> = [];
    for (const user of users) {
      if (user.id === sender.id) {
        continue;
      }
      if (user.status === 'ACTIVE' && canReach(allowedRoles, user.roles)) {
        reachable.push({ id: user.id, firstName: user.firstName, lastName: user.lastName });
      } else {
        skipped.push({ id: user.id, name: fullName(user) });
      }
    }
    return { reachable, skipped };
  }
}
