import { createHmac, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AuthError } from '../utils/errors';

export interface TokenServiceConfig {
  accessSecret: string;
  refreshSecret: string;
  accessTtlSeconds: number;
}

const ISSUER = 'mailing-service';
const ALGORITHM = 'HS256';

export class TokenService {
  constructor(private readonly config: TokenServiceConfig) {}

  /** Jeton d'accès : court (15 min par défaut), ne contient que l'identifiant de l'utilisateur. */
  signAccessToken(userId: string): { token: string; expiresInSeconds: number } {
    const token = jwt.sign({}, this.config.accessSecret, {
      algorithm: ALGORITHM,
      subject: userId,
      issuer: ISSUER,
      expiresIn: this.config.accessTtlSeconds,
    });
    return { token, expiresInSeconds: this.config.accessTtlSeconds };
  }

  /** Renvoie l'identifiant de l'utilisateur, ou lève AuthError (TOKEN_EXPIRED / INVALID_TOKEN). */
  verifyAccessToken(token: string): string {
    try {
      // L'algorithme est imposé : un jeton « alg: none » ou signé autrement est refusé.
      const payload = jwt.verify(token, this.config.accessSecret, {
        algorithms: [ALGORITHM],
        issuer: ISSUER,
      });
      if (typeof payload === 'string' || typeof payload.sub !== 'string') {
        throw new AuthError('INVALID_TOKEN', 'Jeton invalide.');
      }
      return payload.sub;
    } catch (error) {
      if (error instanceof AuthError) {
        throw error;
      }
      if (error instanceof jwt.TokenExpiredError) {
        throw new AuthError('TOKEN_EXPIRED', 'Votre session a expiré.');
      }
      throw new AuthError('INVALID_TOKEN', 'Jeton invalide.');
    }
  }

  /** Jeton de rafraîchissement opaque : 256 bits aléatoires. Seule son empreinte est stockée en base. */
  newRefreshToken(): { raw: string; hash: string } {
    const raw = randomBytes(32).toString('base64url');
    return { raw, hash: this.hashRefreshToken(raw) };
  }

  /** Empreinte HMAC-SHA256 : une fuite de la base seule ne permet pas de rejouer un jeton. */
  hashRefreshToken(raw: string): string {
    return createHmac('sha256', this.config.refreshSecret).update(raw).digest('hex');
  }
}
