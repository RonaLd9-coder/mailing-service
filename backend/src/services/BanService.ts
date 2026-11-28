import { logger } from '../config/logger';
import {
  AUTO_BAN_DURATION_HOURS_KEY,
  AUTO_BAN_THRESHOLD_KEY,
  AUTO_BAN_WINDOW_HOURS_KEY,
  DAY_MS,
  DEFAULT_AUTO_BAN_DURATION_HOURS,
  DEFAULT_AUTO_BAN_THRESHOLD,
  DEFAULT_AUTO_BAN_WINDOW_HOURS,
  HOUR_MS,
  MAX_BAN_DAYS,
  banState,
  type BanKind,
  type BanState,
} from '../domain/bans';
import type { BanRecord, BanStore, SettingsStore, UserDirectoryStore } from '../repositories/contracts';
import type { CreateBanInput, ListBansQuery } from '../schemas/ban.schema';
import { BannedError, ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '../utils/errors';
import type { Page } from '../utils/pagination';
import type { PublicUser } from './AuthService';
import type { AuditRecorder } from './AuditService';
import type { NotificationService } from './NotificationService';

export interface BanDto {
  id: string;
  user: { id: string; email: string; firstName: string; lastName: string };
  kind: BanKind;
  reason: string | null;
  startsAt: Date;
  endsAt: Date;
  liftedAt: Date | null;
  state: BanState;
  createdById: string | null;
  liftedById: string | null;
}

/** Ce que l'utilisateur banni voit de sa propre sanction. */
export interface MyBanDto {
  kind: BanKind;
  reason: string | null;
  startsAt: Date;
  endsAt: Date;
}

/** Appelé quand un message d'un utilisateur vient d'être rejeté : évalue le bannissement automatique (RG33). */
export interface RejectionObserver {
  onMessageRejected(userId: string): Promise<void>;
}

export class BanService implements RejectionObserver {
  constructor(
    private readonly bans: BanStore,
    private readonly users: Pick<UserDirectoryStore, 'getById'>,
    private readonly settings: SettingsStore,
    private readonly audit: AuditRecorder,
    private readonly clock: () => Date = () => new Date(),
    private readonly notifications?: NotificationService,
  ) {}

  private toDto(ban: BanRecord): BanDto {
    return {
      id: ban.id,
      user: { ...ban.user },
      kind: ban.kind,
      reason: ban.reason,
      startsAt: ban.startsAt,
      endsAt: ban.endsAt,
      liftedAt: ban.liftedAt,
      state: banState(ban, this.clock()),
      createdById: ban.createdById,
      liftedById: ban.liftedById,
    };
  }

  /** RG31 : seul l'ADMIN gère les bannissements. Ce contrôle double celui de la route. */
  private assertAdmin(actor: PublicUser): void {
    if (!actor.roles.includes('ADMIN')) {
      throw new ForbiddenError();
    }
  }

  async list(actor: PublicUser, query: ListBansQuery): Promise<Page<BanDto>> {
    this.assertAdmin(actor);
    const { items, total } = await this.bans.list({
      state: query.state,
      userId: query.userId,
      now: this.clock(),
      page: query.page,
      pageSize: query.pageSize,
    });
    return { items: items.map((ban) => this.toDto(ban)), page: query.page, pageSize: query.pageSize, total };
  }

  /** UC16 : bannissement manuel. La date de fin est obligatoire, le motif facultatif (RG31). */
  async create(actor: PublicUser, input: CreateBanInput, ip: string | null): Promise<BanDto> {
    this.assertAdmin(actor);
    const now = this.clock();

    if (input.userId === actor.id) {
      throw new UnprocessableError('CANNOT_BAN_SELF', 'Vous ne pouvez pas vous bannir vous-même.');
    }
    if (input.endsAt.getTime() <= now.getTime()) {
      throw new UnprocessableError('BAN_END_IN_PAST', 'La date de fin du bannissement doit être dans le futur.');
    }
    if (input.endsAt.getTime() > now.getTime() + MAX_BAN_DAYS * DAY_MS) {
      throw new UnprocessableError(
        'BAN_TOO_LONG',
        `Un bannissement ne peut pas dépasser ${MAX_BAN_DAYS} jours.`,
      );
    }
    const target = await this.users.getById(input.userId);
    if (!target) {
      throw new NotFoundError('Utilisateur introuvable');
    }

    const ban = await this.bans.createIfNoActive(
      { userId: target.id, kind: 'MANUAL', reason: input.reason?.trim() || null, startsAt: now, endsAt: input.endsAt, createdById: actor.id },
      now,
    );
    if (!ban) {
      throw new ConflictError('ALREADY_BANNED', 'Cet utilisateur est déjà banni. Levez le bannissement en cours pour en créer un nouveau.');
    }

    await this.audit.record({
      actorId: actor.id,
      action: 'BAN_CREATED',
      entityType: 'Ban',
      entityId: ban.id,
      metadata: { userId: target.id, kind: 'MANUAL', endsAt: ban.endsAt.toISOString(), reason: ban.reason },
      ip,
    });
    await this.notifications?.notify(target.id, 'BANNED', 'Compte temporairement banni', `Votre compte est banni jusqu’au ${ban.endsAt.toLocaleString('fr-FR')}.`, { banId: ban.id, endsAt: ban.endsAt.toISOString() });
    return this.toDto(ban);
  }

  /** RG34 : levée anticipée par l'admin. */
  async lift(actor: PublicUser, id: string, ip: string | null): Promise<BanDto> {
    this.assertAdmin(actor);
    const existing = await this.bans.getById(id);
    if (!existing) {
      throw new NotFoundError('Bannissement introuvable');
    }
    const lifted = await this.bans.lift(id, actor.id, this.clock());
    if (!lifted) {
      throw new ConflictError('BAN_NOT_ACTIVE', "Ce bannissement n'est plus en cours.");
    }
    await this.audit.record({
      actorId: actor.id,
      action: 'BAN_LIFTED',
      entityType: 'Ban',
      entityId: lifted.id,
      metadata: { userId: lifted.user.id, kind: lifted.kind },
      ip,
    });
    await this.notifications?.notify(lifted.user.id, 'UNBANNED', 'Bannissement levé', 'Votre bannissement a été levé par un administrateur.', { banId: lifted.id });
    return this.toDto(lifted);
  }

  /** Bannissement en cours d'un utilisateur, ou null. Sert aux modules d'envoi, de validation et de libération des quotas. */
  async getActiveBan(userId: string): Promise<BanRecord | null> {
    return this.bans.findActiveByUser(userId, this.clock());
  }

  async myBan(actor: PublicUser): Promise<MyBanDto | null> {
    const ban = await this.getActiveBan(actor.id);
    return ban ? { kind: ban.kind, reason: ban.reason, startsAt: ban.startsAt, endsAt: ban.endsAt } : null;
  }

  /** RG32 : un banni ne peut ni envoyer ni répondre. Lève 403 BANNED avec la date de fin. */
  async assertNotBanned(userId: string): Promise<void> {
    const ban = await this.getActiveBan(userId);
    if (ban) {
      throw new BannedError({ endsAt: ban.endsAt, kind: ban.kind });
    }
  }

  /**
   * RG33 : ban automatique quand le seuil de messages rejetés est atteint dans la fenêtre (3 en 24 h, ban de 24 h).
   * Les trois valeurs sont réglables ; un seuil à 0 désactive le bannissement automatique.
   * Seuls les rejets postérieurs au dernier bannissement comptent : après une levée anticipée par l'admin,
   * les anciens rejets ne rebannissent pas l'élève au premier nouveau rejet.
   */
  async evaluateAutoBan(userId: string): Promise<BanRecord | null> {
    const [threshold, windowHours, durationHours] = await Promise.all([
      this.settings.getNumber(AUTO_BAN_THRESHOLD_KEY, DEFAULT_AUTO_BAN_THRESHOLD),
      this.settings.getNumber(AUTO_BAN_WINDOW_HOURS_KEY, DEFAULT_AUTO_BAN_WINDOW_HOURS),
      this.settings.getNumber(AUTO_BAN_DURATION_HOURS_KEY, DEFAULT_AUTO_BAN_DURATION_HOURS),
    ]);
    if (!(threshold >= 1)) return null;

    const now = this.clock();
    if (await this.bans.findActiveByUser(userId, now)) return null;

    const window = windowHours > 0 ? windowHours : DEFAULT_AUTO_BAN_WINDOW_HOURS;
    const duration = durationHours > 0 ? durationHours : DEFAULT_AUTO_BAN_DURATION_HOURS;
    let since = new Date(now.getTime() - window * HOUR_MS);
    const lastBan = await this.bans.lastStartedAt(userId);
    if (lastBan && lastBan.getTime() > since.getTime()) since = lastBan;

    const rejected = await this.bans.countRejectedSince(userId, since);
    if (rejected < Math.floor(threshold)) return null;

    const ban = await this.bans.createIfNoActive(
      {
        userId,
        kind: 'AUTO',
        reason: `Bannissement automatique : ${rejected} messages rejetés en ${window} h.`,
        startsAt: now,
        endsAt: new Date(now.getTime() + duration * HOUR_MS),
        createdById: null,
      },
      now,
    );
    if (ban) {
      await this.audit.record({
        actorId: null,
        action: 'BAN_AUTO_CREATED',
        entityType: 'Ban',
        entityId: ban.id,
        metadata: { userId, rejectedCount: rejected, windowHours: window, durationHours: duration, endsAt: ban.endsAt.toISOString() },
      });
      await this.notifications?.notify(userId, 'BANNED', 'Bannissement automatique', `Votre compte est temporairement banni jusqu’au ${ban.endsAt.toLocaleString('fr-FR')}.`, { banId: ban.id, endsAt: ban.endsAt.toISOString() });
      await this.notifications?.notifyAdmins('BANNED', 'Bannissement automatique appliqué', `Un compte a été banni automatiquement après plusieurs rejets.`, { userId, banId: ban.id });
    }
    return ban;
  }

  /** Un échec de l'évaluation ne doit jamais faire échouer la réponse d'un message déjà enregistré. */
  async onMessageRejected(userId: string): Promise<void> {
    try {
      await this.evaluateAutoBan(userId);
    } catch (error) {
      logger.error("Échec de l'évaluation du bannissement automatique", {
        userId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
