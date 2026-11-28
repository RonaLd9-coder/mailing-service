import { buildMailConfig } from '../src/config/mail';
import { loadEnv } from '../src/config/env';
import { MailDispatcher } from '../src/services/MailDispatcher';
import { buildInvitationEmail } from '../src/services/mailTemplates';

const BASE = {
  DATABASE_URL: 'postgresql://x',
  REDIS_URL: 'redis://x',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};

describe('configuration e-mail (MAIL_PROVIDER)', () => {
  it('mailpit par défaut : sans TLS ni authentification', () => {
    const config = buildMailConfig(loadEnv({ ...BASE }));
    expect(config).toEqual({
      provider: 'mailpit',
      host: 'mailpit',
      port: 1025,
      secure: false,
      from: { name: 'Université (via le service)', address: 'noreply@mailing.local' },
    });
  });

  it('traite les variables vides du .env comme absentes', () => {
    const config = buildMailConfig(loadEnv({ ...BASE, SMTP_USER: '', SMTP_PASS: '', SMTP_HOST: '', MAIL_FROM_ADDRESS: '' }));
    expect(config.host).toBe('mailpit');
    expect(config.auth).toBeUndefined();
  });

  it('gmail : smtp.gmail.com:465 en TLS, expéditeur = compte technique', () => {
    const config = buildMailConfig(
      loadEnv({ ...BASE, MAIL_PROVIDER: 'gmail', SMTP_USER: 'tech@gmail.com', SMTP_PASS: 'abcd efgh ijkl mnop', SMTP_HOST: 'ignore.me' }),
    );
    expect(config).toMatchObject({
      provider: 'gmail',
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: 'tech@gmail.com', pass: 'abcd efgh ijkl mnop' },
      from: { address: 'tech@gmail.com' },
    });
  });

  it('gmail sans identifiants : le démarrage échoue avec un message clair', () => {
    expect(() => loadEnv({ ...BASE, MAIL_PROVIDER: 'gmail' })).toThrow(/SMTP_USER/);
    expect(() => loadEnv({ ...BASE, MAIL_PROVIDER: 'gmail', SMTP_USER: 'tech@gmail.com' })).toThrow(/SMTP_PASS/);
  });

  it('refuse un MAIL_PROVIDER inconnu', () => {
    expect(() => loadEnv({ ...BASE, MAIL_PROVIDER: 'sendgrid' })).toThrow(/MAIL_PROVIDER/);
  });

  it('APP_URL : valeur par défaut et slash final retiré', () => {
    expect(loadEnv({ ...BASE }).APP_URL).toBe('http://localhost:8080');
    expect(loadEnv({ ...BASE, APP_URL: 'https://mail.univ.test/' }).APP_URL).toBe('https://mail.univ.test');
  });
});

describe('MailDispatcher', () => {
  it("transmet l'expéditeur configuré et propage les erreurs d'envoi", async () => {
    const sent: unknown[] = [];
    const ok = new MailDispatcher({ sendMail: async (m) => void sent.push(m) }, { name: 'N', address: 'a@b.c' });
    await ok.sendSystemMail('x@y.z', 'Sujet', '<p>h</p>', 'h');
    expect(sent).toEqual([
      { from: { name: 'N', address: 'a@b.c' }, to: 'x@y.z', subject: 'Sujet', html: '<p>h</p>', text: 'h' },
    ]);

    const broken = new MailDispatcher(
      { sendMail: async () => Promise.reject(new Error('SMTP down')) },
      { name: 'N', address: 'a@b.c' },
    );
    await expect(broken.sendSystemMail('x@y.z', 's', 'h', 't')).rejects.toThrow('SMTP down');
  });
});

describe("modèle d'e-mail d'invitation", () => {
  it('contient le lien, la durée de validité, et échappe le HTML du prénom', () => {
    const mail = buildInvitationEmail({
      firstName: '<script>alert(1)</script>',
      activationUrl: 'http://localhost:8080/activate/abc',
      validityDays: 7,
    });
    expect(mail.html).toContain('http://localhost:8080/activate/abc');
    expect(mail.html).toContain('7 jours');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.text).toContain('http://localhost:8080/activate/abc');
  });
});
