import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import type { RoleCode } from '../domain/roles';
import type { AuthUserRecord, RefreshTokenStore, UserAuthStore } from '../repositories/contracts';
import { AuthError, ForbiddenError } from '../utils/errors';
import type { TokenService } from './TokenService';

/** Ce que l'API peut exposer d'un utilisateur : jamais de hash, jamais de statut interne. */
export interface PublicUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: RoleCode[];
}

export interface Session {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: PublicUser;
}

export interface AuthServiceConfig {
  refreshTtlDays: number;
  bcryptRounds: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toPublicUser(user: AuthUserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    roles: [...user.roles],
  };
}

function invalidCredentials(): AuthError {
  return new AuthError('INVALID_CREDENTIALS', 'E-mail ou mot de passe incorrect.');
}

function sessionExpired(): AuthError {
  return new AuthError('SESSION_EXPIRED', 'Votre session a expiré. Veuillez vous reconnecter.');
}

export class AuthService {
  private dummyHash: Promise<string> | undefined;

  constructor(
    private readonly users: UserAuthStore,
    private readonly refreshTokens: RefreshTokenStore,
    private readonly tokens: TokenService,
    private readonly config: AuthServiceConfig,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** RG04 : connexion par e-mail et mot de passe. RG06 : un compte DISABLED ne peut pas se connecter. */
  async login(email: string, password: string, userAgent: string | null): Promise<Session> {
    const user = await this.users.findByEmail(email.trim().toLowerCase());

    // Le hash est toujours comparé (un faux hash si l'e-mail est inconnu) pour que le temps de réponse
    // ne révèle pas si un compte existe.
    const hashToCompare = user?.passwordHash ?? (await this.getDummyHash());
    const passwordMatches = await bcrypt.compare(password, hashToCompare);

    if (!user || !user.passwordHash || !passwordMatches) {
      throw invalidCredentials();
    }
    // Vérifié après le mot de passe : le statut n'est révélé qu'à la personne qui connaît le mot de passe.
    if (user.status === 'DISABLED') {
      throw new ForbiddenError('ACCOUNT_DISABLED', "Ce compte est désactivé. Contactez l'administration.");
    }
    if (user.status !== 'ACTIVE') {
      throw invalidCredentials();
    }

    const session = await this.openSession(user, userAgent);
    await this.users.touchLastLogin(user.id, this.clock());
    return session;
  }

  /**
   * Échange un jeton de rafraîchissement contre un nouveau jeton d'accès.
   * Le jeton est à usage unique : il est remplacé à chaque appel (rotation).
   */
  async refresh(rawRefreshToken: string | undefined, userAgent: string | null): Promise<Session> {
    if (!rawRefreshToken) {
      throw sessionExpired();
    }

    const now = this.clock();
    const oldHash = this.tokens.hashRefreshToken(rawRefreshToken);
    const stored = await this.refreshTokens.findActiveByHash(oldHash, now);
    if (!stored) {
      throw sessionExpired();
    }

    const user = await this.users.findById(stored.userId);
    if (!user || user.status !== 'ACTIVE') {
      await this.refreshTokens.revokeByHash(oldHash, now);
      throw sessionExpired();
    }

    const next = this.tokens.newRefreshToken();
    const refreshExpiresAt = this.refreshExpiry();
    const rotated = await this.refreshTokens.rotate({
      oldHash,
      now,
      userId: user.id,
      next: { tokenHash: next.hash, expiresAt: refreshExpiresAt, userAgent },
    });
    if (!rotated) {
      throw sessionExpired();
    }

    const access = this.tokens.signAccessToken(user.id);
    return {
      accessToken: access.token,
      expiresIn: access.expiresInSeconds,
      refreshToken: next.raw,
      refreshExpiresAt,
      user: toPublicUser(user),
    };
  }

  /** Révoque le jeton de rafraîchissement de cet appareil uniquement (RG05 : pas de déconnexion globale). */
  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }
    await this.refreshTokens.revokeByHash(this.tokens.hashRefreshToken(rawRefreshToken), this.clock());
  }

  /** Ouvre une session pour un compte actif sans mot de passe (après une activation réussie). */
  async startSession(userId: string, userAgent: string | null): Promise<Session> {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new AuthError();
    }
    const session = await this.openSession(user, userAgent);
    await this.users.touchLastLogin(user.id, this.clock());
    return session;
  }

  /**
   * Vérifie un jeton d'accès et recharge l'utilisateur : un compte désactivé est coupé immédiatement
   * et un changement de rôle est pris en compte sans attendre l'expiration du jeton.
   */
  async authenticate(accessToken: string): Promise<PublicUser> {
    const userId = this.tokens.verifyAccessToken(accessToken);
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new AuthError();
    }
    return toPublicUser(user);
  }

  private async openSession(user: AuthUserRecord, userAgent: string | null): Promise<Session> {
    const refresh = this.tokens.newRefreshToken();
    const refreshExpiresAt = this.refreshExpiry();
    await this.refreshTokens.create({
      userId: user.id,
      tokenHash: refresh.hash,
      expiresAt: refreshExpiresAt,
      userAgent,
    });
    const access = this.tokens.signAccessToken(user.id);
    return {
      accessToken: access.token,
      expiresIn: access.expiresInSeconds,
      refreshToken: refresh.raw,
      refreshExpiresAt,
      user: toPublicUser(user),
    };
  }

  private refreshExpiry(): Date {
    return new Date(this.clock().getTime() + this.config.refreshTtlDays * DAY_MS);
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= bcrypt.hash(randomBytes(16).toString('hex'), this.config.bcryptRounds);
    return this.dummyHash;
  }
}
