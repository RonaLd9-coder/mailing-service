import { createTransport, type Transporter } from 'nodemailer';
import type { Env } from './env';

export interface MailConfig {
  provider: 'mailpit' | 'gmail';
  host: string;
  port: number;
  /** true = connexion TLS dès l'ouverture (port 465 de Gmail). */
  secure: boolean;
  auth?: { user: string; pass: string };
  from: { name: string; address: string };
}

type MailEnv = Pick<
  Env,
  'MAIL_PROVIDER' | 'MAIL_FROM_NAME' | 'MAIL_FROM_ADDRESS' | 'SMTP_HOST' | 'SMTP_PORT' | 'SMTP_USER' | 'SMTP_PASS'
>;

const GMAIL_HOST = 'smtp.gmail.com';
const GMAIL_PORT = 465;
const DEFAULT_MAILPIT_SENDER = 'noreply@mailing.local';

/**
 * Passer de Mailpit à Gmail se fait uniquement avec MAIL_PROVIDER, sans toucher au code.
 * - mailpit : SMTP sans chiffrement ni authentification vers le conteneur local.
 * - gmail   : smtp.gmail.com:465 en TLS avec le compte technique et son mot de passe d'application.
 */
export function buildMailConfig(env: MailEnv): MailConfig {
  if (env.MAIL_PROVIDER === 'gmail') {
    if (!env.SMTP_USER || !env.SMTP_PASS) {
      throw new Error('SMTP_USER et SMTP_PASS sont obligatoires avec MAIL_PROVIDER=gmail');
    }
    return {
      provider: 'gmail',
      host: GMAIL_HOST,
      port: GMAIL_PORT,
      secure: true,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      // Gmail impose l'adresse du compte authentifié comme expéditeur réel.
      from: { name: env.MAIL_FROM_NAME, address: env.SMTP_USER },
    };
  }

  return {
    provider: 'mailpit',
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: false,
    from: { name: env.MAIL_FROM_NAME, address: env.MAIL_FROM_ADDRESS ?? DEFAULT_MAILPIT_SENDER },
  };
}

export function createMailTransport(config: MailConfig): Transporter {
  return createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
    // Mailpit n'a pas de TLS : on évite toute tentative de négociation.
    ignoreTLS: config.provider === 'mailpit',
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}
