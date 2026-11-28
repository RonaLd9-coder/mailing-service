export interface MailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface OutgoingMail {
  from: { name: string; address: string };
  to: string | { name: string; address: string };
  replyTo?: { name: string; address: string };
  subject: string;
  html: string;
  text: string;
  attachments?: MailAttachment[];
  headers?: Record<string, string>;
}

/** Copie e-mail d'un message du service, destinée à un seul destinataire (RG15). */
export interface MessageCopy {
  /** « Prénom Nom (via le service) » */
  fromName: string;
  /** Adresse personnelle de l'expéditeur réel : une réponse faite dans Gmail lui est adressée. */
  replyTo: { name: string; address: string };
  to: { name: string; address: string };
  subject: string;
  html: string;
  text: string;
  attachments: MailAttachment[];
  headers?: Record<string, string>;
}

/** Sous-ensemble de Nodemailer dont on a besoin : facile à remplacer dans les tests. */
export interface MailTransport {
  sendMail(mail: OutgoingMail): Promise<unknown>;
}

/**
 * Point d'envoi unique des e-mails (invitations, notifications, puis copies de messages).
 * Le fournisseur (Mailpit ou Gmail) est choisi par la configuration, pas ici.
 */
export class MailDispatcher {
  constructor(
    private readonly transport: MailTransport,
    private readonly from: { name: string; address: string },
  ) {}

  /** Lève une erreur si l'envoi échoue : c'est ce qui déclenche les nouvelles tentatives de la file. */
  async sendSystemMail(to: string, subject: string, html: string, text: string): Promise<void> {
    await this.transport.sendMail({ from: this.from, to, subject, html, text });
  }

  /**
   * RG15 : l'expéditeur réel est affiché dans le nom, mais l'adresse d'envoi reste celle du compte technique
   * (Gmail l'impose) ; Reply-To pointe vers l'adresse personnelle de l'expéditeur.
   */
  async sendCopy(copy: MessageCopy): Promise<void> {
    await this.transport.sendMail({
      from: { name: copy.fromName, address: this.from.address },
      to: copy.to,
      replyTo: copy.replyTo,
      subject: copy.subject,
      html: copy.html,
      text: copy.text,
      attachments: copy.attachments,
      ...(copy.headers ? { headers: copy.headers } : {}),
    });
  }
}
