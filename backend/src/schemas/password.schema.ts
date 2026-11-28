import { z } from 'zod';

/** bcrypt ignore silencieusement tout ce qui dépasse 72 octets : on refuse plutôt que de tronquer. */
export const BCRYPT_MAX_BYTES = 72;
export const PASSWORD_MIN_LENGTH = 10;

/** Règle de mot de passe du service (hypothèse H14, à confirmer) : 10 caractères minimum. */
export const passwordSchema = z
  .string({ required_error: 'Le mot de passe est obligatoire.' })
  .min(PASSWORD_MIN_LENGTH, `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES, {
    message: `Le mot de passe est trop long (${BCRYPT_MAX_BYTES} octets au maximum).`,
  });
