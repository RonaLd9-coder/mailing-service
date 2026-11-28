import { z } from 'zod';

/** Une variable laissée vide dans .env (« SMTP_USER= ») est traitée comme absente. */
const emptyToUndefined = (value: unknown): unknown => (value === '' ? undefined : value);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL est obligatoire'),
    REDIS_URL: z.string().min(1, 'REDIS_URL est obligatoire'),
    APP_URL: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .url('APP_URL doit être une URL complète, par exemple http://localhost:8080')
        .default('http://localhost:8080')
        .transform((url) => url.replace(/\/+$/, '')),
    ),

    // Dossier des pièces jointes (dans Docker : le volume « uploads » monté sur /app/uploads).
    UPLOAD_DIR: z.preprocess(emptyToUndefined, z.string().min(1).default('./uploads')),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET doit contenir au moins 32 caractères'),
    JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET doit contenir au moins 32 caractères'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(15 * 60),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),

    // true uniquement lorsque le site est servi en HTTPS (le cookie n'est alors envoyé qu'en HTTPS).
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

    // E-mails : « mailpit » (test local, rien n'est envoyé) ou « gmail » (envoi réel).
    MAIL_PROVIDER: z.enum(['mailpit', 'gmail']).default('mailpit'),
    MAIL_FROM_NAME: z.preprocess(
      emptyToUndefined,
      z.string().min(1).max(100).default('Université (via le service)'),
    ),
    // Utilisée uniquement avec mailpit : avec Gmail, l'expéditeur est toujours le compte technique.
    MAIL_FROM_ADDRESS: z.preprocess(emptyToUndefined, z.string().email().optional()),
    // Utilisés uniquement avec mailpit. Avec gmail, l'hôte et le port sont ceux de Gmail.
    SMTP_HOST: z.preprocess(emptyToUndefined, z.string().min(1).default('mailpit')),
    SMTP_PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(1025)),
    // Obligatoires avec gmail : compte Gmail technique et mot de passe d'application.
    SMTP_USER: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    SMTP_PASS: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  })
  .refine((env) => env.JWT_ACCESS_SECRET !== env.JWT_REFRESH_SECRET, {
    message: 'JWT_ACCESS_SECRET et JWT_REFRESH_SECRET doivent être différents',
    path: ['JWT_REFRESH_SECRET'],
  })
  .refine((env) => env.MAIL_PROVIDER !== 'gmail' || Boolean(env.SMTP_USER), {
    message: 'SMTP_USER (le compte Gmail technique) est obligatoire avec MAIL_PROVIDER=gmail',
    path: ['SMTP_USER'],
  })
  .refine((env) => env.MAIL_PROVIDER !== 'gmail' || Boolean(env.SMTP_PASS), {
    message: "SMTP_PASS (le mot de passe d'application Gmail) est obligatoire avec MAIL_PROVIDER=gmail",
    path: ['SMTP_PASS'],
  });

export type Env = z.infer<typeof envSchema>;

/**
 * Valide les variables d'environnement utilisées par le code actuel.
 * Chaque module ajoute ici les variables dont il a besoin.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `- ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Configuration invalide :\n${problems}`);
  }
  return parsed.data;
}

/** Les valeurs d'exemple de .env.example ne doivent jamais servir de vrais secrets. */
export function usesPlaceholderSecrets(env: Pick<Env, 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET'>): boolean {
  return [env.JWT_ACCESS_SECRET, env.JWT_REFRESH_SECRET].some((secret) => secret.startsWith('remplacer-par'));
}
