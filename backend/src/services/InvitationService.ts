import bcrypt from 'bcrypt';
import { canManageRoles, isAccountManager } from '../domain/users';
import type { EmailJobPublisher } from '../jobs/emailJobs';
import type { InvitationStore, InvitationWithUser, UserAuthStore } from '../repositories/contracts';
import {
  ConflictError,
  ForbiddenError,
  InvitationError,
  NotFoundError,
  ValidationError,
} from '../utils/errors';
import { generateToken, sha256Hex } from '../utils/tokens';
import type { PublicUser } from './AuthService';

export interface InvitationInfo {
  email: string;
  firstName: string;
  lastName: string;
}

export interface InvitationServiceConfig {
  ttlDays: number;
  bcryptRounds: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TOKEN_LENGTH = 200;

export class InvitationService {
  constructor(
    private readonly invitations: InvitationStore,
    private readonly users: UserAuthStore,
    private readonly publisher: EmailJobPublisher,
    private readonly config: InvitationServiceConfig,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /**
   * Crée une invitation et dépose l'e-mail dans la file.
   * Sert aussi à la première invitation d'un compte et au « mot de passe oublié » (RG05, H9).
   * Le lien précédent, s'il est encore en attente, est invalidé.
   */
  async invite(actor: PublicUser, targetUserId: string): Promise<{ expiresAt: Date }> {
    if (!isAccountManager(actor.roles)) {
      throw new ForbiddenError();
    }

    const target = await this.users.findById(targetUserId);
    if (!target) {
      throw new NotFoundError('Utilisateur introuvable');
    }
    // RG02 : l'administration ne gère que les élèves et les professeurs.
    if (!canManageRoles(actor.roles, target.roles)) {
      throw new ForbiddenError(
        'FORBIDDEN',
        "L'administration ne peut inviter que des élèves et des professeurs.",
      );
    }
    if (target.status === 'DISABLED') {
      throw new ConflictError(
        'ACCOUNT_DISABLED',
        'Ce compte est désactivé. Réactivez-le avant de lui envoyer une invitation.',
      );
    }

    const now = this.clock();
    const expiresAt = new Date(now.getTime() + this.config.ttlDays * DAY_MS);
    const token = generateToken();
    const { id } = await this.invitations.replacePending({
      userId: target.id,
      tokenHash: token.hash,
      expiresAt,
      createdById: actor.id,
      now,
    });
    await this.publisher.enqueueInvitation({ invitationId: id, token: token.raw });
    return { expiresAt };
  }

  /** UC02 : lit une invitation pour préremplir la page d'activation. Erreur 410 si elle n'est plus valable. */
  async validate(token: string): Promise<InvitationInfo> {
    const invitation = await this.findUsable(token);
    return {
      email: invitation.user.email,
      firstName: invitation.user.firstName,
      lastName: invitation.user.lastName,
    };
  }

  /** UC02 : choisit le mot de passe, active le compte et consomme le lien. Renvoie l'identifiant du compte. */
  async consume(token: string, password: string): Promise<{ userId: string }> {
    const invitation = await this.findUsable(token);
    if (password.trim().toLowerCase() === invitation.user.email) {
      throw new ValidationError([
        { path: 'password', message: 'Le mot de passe ne doit pas être identique à votre adresse e-mail.' },
      ]);
    }

    const passwordHash = await bcrypt.hash(password, this.config.bcryptRounds);
    const result = await this.invitations.consume({
      tokenHash: sha256Hex(token),
      now: this.clock(),
      passwordHash,
    });
    if (!result) {
      throw new InvitationError();
    }
    return result;
  }

  private async findUsable(token: string): Promise<InvitationWithUser> {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      throw new InvitationError();
    }
    const invitation = await this.invitations.findByTokenHash(sha256Hex(token));
    if (
      !invitation ||
      invitation.usedAt !== null ||
      invitation.expiresAt <= this.clock() ||
      invitation.user.status === 'DISABLED'
    ) {
      throw new InvitationError();
    }
    return invitation;
  }
}
