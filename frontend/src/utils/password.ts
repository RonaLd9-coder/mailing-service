export const PASSWORD_MIN_LENGTH = 10;
export const BCRYPT_MAX_BYTES = 72;

/** Mêmes règles que le backend : 10 caractères minimum, 72 octets maximum (limite de bcrypt), différent de l'e-mail. */
export function validatePassword(password: string, email?: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  }
  if (new TextEncoder().encode(password).length > BCRYPT_MAX_BYTES) {
    return `Le mot de passe est trop long (${BCRYPT_MAX_BYTES} octets au maximum).`;
  }
  if (email && password.trim().toLowerCase() === email.toLowerCase()) {
    return 'Le mot de passe ne doit pas être identique à votre adresse e-mail.';
  }
  return null;
}
