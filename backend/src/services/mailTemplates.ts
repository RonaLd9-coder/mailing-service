import { escapeHtml } from '../utils/html';

export interface InvitationEmailInput {
  firstName: string;
  activationUrl: string;
  validityDays: number;
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

export function buildInvitationEmail(input: InvitationEmailInput): EmailContent {
  const name = escapeHtml(input.firstName);
  const url = escapeHtml(input.activationUrl);
  const days = `${input.validityDays} jours`;

  const html = `<!doctype html>
<html lang="fr">
  <body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px;">
      <h1 style="font-size:20px;margin:0 0 16px;">Bienvenue, ${name}</h1>
      <p style="line-height:1.5;">Un compte a été créé pour vous sur le service d'e-mailing de l'université.</p>
      <p style="line-height:1.5;">Cliquez sur le bouton ci-dessous pour choisir votre mot de passe et activer votre compte.</p>
      <p style="margin:24px 0;">
        <a href="${url}" style="background:#4c6ef5;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;display:inline-block;">Activer mon compte</a>
      </p>
      <p style="line-height:1.5;font-size:14px;color:#52606d;">Ce lien est valable ${days} et ne peut être utilisé qu'une seule fois. Si le bouton ne fonctionne pas, copiez cette adresse dans votre navigateur :<br><span style="word-break:break-all;">${url}</span></p>
      <p style="line-height:1.5;font-size:14px;color:#52606d;">Si vous n'attendiez pas cette invitation, ignorez simplement ce message.</p>
    </div>
  </body>
</html>`;

  const text = [
    `Bienvenue, ${input.firstName}`,
    '',
    "Un compte a été créé pour vous sur le service d'e-mailing de l'université.",
    'Ouvrez ce lien pour choisir votre mot de passe et activer votre compte :',
    input.activationUrl,
    '',
    `Ce lien est valable ${days} et ne peut être utilisé qu'une seule fois.`,
    "Si vous n'attendiez pas cette invitation, ignorez simplement ce message.",
  ].join('\n');

  return { subject: "Invitation au service d'e-mailing de l'université", html, text };
}

export interface MessageCopyEmailInput {
  senderName: string;
  subject: string;
  /** HTML déjà assaini à l'écriture du message. */
  bodyHtml: string;
  bodyText: string;
  /** Noms des destinataires visibles (TO puis CC). Jamais les destinataires en copie cachée (RG17). */
  toNames: string[];
  ccNames: string[];
  appUrl: string;
  attachmentNames: string[];
}

/** Au-delà, la liste est abrégée (« et 12 autres ») pour les envois à de grands groupes. */
export const MAX_LISTED_NAMES = 10;

function listNames(names: string[]): string {
  if (names.length <= MAX_LISTED_NAMES) {
    return names.join(', ');
  }
  const rest = names.length - MAX_LISTED_NAMES;
  return `${names.slice(0, MAX_LISTED_NAMES).join(', ')} et ${rest} autre${rest > 1 ? 's' : ''}`;
}

/**
 * RG15, RG16 : la copie e-mail d'un message. Elle ne montre que des noms (pas d'adresses personnelles)
 * et rappelle qu'une réponse faite depuis la messagerie n'est pas enregistrée dans le service.
 */
export function buildMessageCopyEmail(input: MessageCopyEmailInput): EmailContent {
  const rows: Array<[string, string]> = [['De', input.senderName]];
  if (input.toNames.length > 0) rows.push(['À', listNames(input.toNames)]);
  if (input.ccNames.length > 0) rows.push(['Cc', listNames(input.ccNames)]);
  if (input.attachmentNames.length > 0) rows.push(['Pièces jointes', input.attachmentNames.join(', ')]);

  const headerHtml = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:2px 12px 2px 0;color:#52606d;vertical-align:top;white-space:nowrap;">${label}</td><td style="padding:2px 0;">${escapeHtml(value)}</td></tr>`,
    )
    .join('');
  const url = escapeHtml(input.appUrl);

  const html = `<!doctype html>
<html lang="fr">
  <body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
    <div style="max-width:680px;margin:0 auto;background:#ffffff;border-radius:8px;padding:28px;">
      <table style="font-size:14px;border-collapse:collapse;margin-bottom:16px;">${headerHtml}</table>
      <hr style="border:none;border-top:1px solid #e4e7eb;margin:0 0 16px;">
      <div style="line-height:1.5;font-size:15px;">${input.bodyHtml}</div>
      <hr style="border:none;border-top:1px solid #e4e7eb;margin:24px 0 12px;">
      <p style="font-size:12px;line-height:1.5;color:#52606d;margin:0;">Ce message vous a été envoyé via le service d'e-mailing de l'université. Pour que votre réponse soit enregistrée dans la conversation, répondez depuis le service : <a href="${url}" style="color:#4c6ef5;">${url}</a>. Une réponse envoyée depuis votre messagerie personnelle n'est pas enregistrée dans le service.</p>
    </div>
  </body>
</html>`;

  const text = [
    ...rows.map(([label, value]) => `${label} : ${value}`),
    '',
    input.bodyText,
    '',
    '--',
    `Ce message vous a été envoyé via le service d'e-mailing de l'université. Pour que votre réponse soit enregistrée dans la conversation, répondez depuis le service : ${input.appUrl}`,
    "Une réponse envoyée depuis votre messagerie personnelle n'est pas enregistrée dans le service.",
  ].join('\n');

  return { subject: input.subject, html, text };
}
