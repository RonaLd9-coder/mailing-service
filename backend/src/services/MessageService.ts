import { logger } from '../config/logger';
import { MAILBOX_BOXES, MAX_SUBJECT_LENGTH, replySubject, type MailboxBox, type MessageStatus } from '../domain/messages';
import type { RecipientsInput, ResolvedRecipient } from '../domain/recipients';
import { visibleRecipients, type RecipientType } from '../domain/visibility';
import type { EmailJobPublisher } from '../jobs/emailJobs';
import type { DraftContent, MailboxItemRecord, MessageRecord, MessageStore } from '../repositories/contracts';
import { recipientsSchema } from '../schemas/directory.schema';
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError, ValidationError } from '../utils/errors';
import { contentHash, htmlToText, normalizeSubject, sanitizeMessageHtml } from '../utils/sanitize';
import type { PublicUser } from './AuthService';
import type { AttachmentService, AttachmentView } from './AttachmentService';
import type { RecipientResolver } from './RecipientResolver';
import type { SendGate } from './SendGate';
import type { AutoFilterService } from './AutoFilterService';
import type { RejectionObserver } from './BanService';
import type { QuotaService } from './QuotaService';
import type { NotificationService } from './NotificationService';
import { requiresValidation } from '../domain/validation';
export interface DraftInput {
  subject: string;
  bodyHtml: string;
  targets: RecipientsInput;
}

export interface SendInput extends DraftInput {
  /** Brouillon à envoyer : il devient le message envoyé. */
  draftId?: string | undefined;
  isAnnouncement?: boolean;
}

export interface ReplyInput {
  /** Par défaut : « Re: » suivi de l'objet du message d'origine. */
  subject?: string | undefined;
  bodyHtml: string;
  targets: RecipientsInput;
  draftId?: string | undefined;
}

export interface MessageRecipientView {
  userId: string;
  firstName: string;
  lastName: string;
  type: RecipientType;
  /** RG37 : première ouverture dans le service. Présent seulement pour l'expéditeur du message (null = pas encore lu). */
  readAt?: Date | null;
}

export interface MessageView {
  id: string;
  conversationId: string;
  parentMessageId: string | null;
  subject: string;
  bodyHtml: string;
  status: MessageStatus;
  createdAt: Date;
  updatedAt: Date;
  sentAt: Date | null;
  /** Brouillon : destinataires tels que saisis. */
  targets: RecipientsInput | null;
  /** Message envoyé : destinataires visibles de l'utilisateur (RG17). */
  recipients: MessageRecipientView[];
  attachments: AttachmentView[];
}

export interface MessageThreadItemView extends MessageView {
  bodyText: string;
  sender: { id: string; firstName: string; lastName: string };
  readAt: Date | null;
  isStarred: boolean;
}

export interface MessageDetailView {
  message: MessageThreadItemView;
  thread: MessageThreadItemView[];
}

export interface SentMessageResult {
  message: MessageView;
  /** RG27 : nombre réel de destinataires (étiquettes développées). */
  recipientCount: number;
}

export interface ReplySuggestion {
  subject: string;
  to: Array<{ userId: string; firstName: string; lastName: string }>;
  cc: Array<{ userId: string; firstName: string; lastName: string }>;
  bcc: Array<{ userId: string; firstName: string; lastName: string }>;
  /** Personnes du fil que vous ne pouvez plus joindre (compte inactif ou droit d'envoi absent). */
  skipped: Array<{ userId: string; name: string }>;
}

export type ReplyMode = 'reply' | 'all';

const EMPTY_TARGETS: RecipientsInput = { to: [], cc: [], bcc: [] };

export class MessageService {
  constructor(
    private readonly messages: MessageStore,
    private readonly resolver: RecipientResolver,
    private readonly publisher: Pick<EmailJobPublisher, 'enqueueMessage'>,
    private readonly gate: SendGate,
    private readonly attachments: Pick<AttachmentService, 'list' | 'purgeFiles'>,
    private readonly clock: () => Date = () => new Date(),
    private readonly autoFilter?: AutoFilterService,
    private readonly rejections?: RejectionObserver,
    private readonly quotas?: QuotaService,
    private readonly notifications?: NotificationService,
  ) {}

  // ---------------------------------------------------------------- boîtes aux lettres (UC07)

  async listMailbox(
    actor: PublicUser,
    input: { box: MailboxBox; q?: string; page: number; pageSize: number },
  ) {
    if (!MAILBOX_BOXES.includes(input.box)) {
      throw new ValidationError([{ path: 'box', message: 'Boîte aux lettres invalide.' }]);
    }
    const result = await this.messages.listMailbox({
      userId: actor.id,
      box: input.box,
      q: input.q?.trim() || undefined,
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
    });

    return {
      items: result.items.map((item) => this.toMailboxSummary(actor, item, input.box)),
      page: input.page,
      pageSize: input.pageSize,
      total: result.total,
    };
  }

  /**
   * Consulte un message et les autres messages du fil visibles dans la boîte de l'utilisateur (RG17, RG37).
   * Toute copie non brouillon appartenant à l'utilisateur est consultable : message reçu, envoyé (y compris en
   * validation, rejeté ou en échec) ou placé dans la corbeille.
   */
  async getMessage(actor: PublicUser, id: string): Promise<MessageDetailView> {
    const [record, copy] = await Promise.all([this.messages.getById(id), this.messages.findCopy(actor.id, id)]);
    if (!record || !copy || record.status === 'DRAFT') {
      throw new NotFoundError('Message introuvable');
    }
    await this.messages.markRead(actor.id, id, this.clock());

    const copies = await this.messages.listConversation(actor.id, record.conversationId, id);
    const thread = await Promise.all(copies.map(async (item) => {
      const isSender = item.message.senderId === actor.id;
      const receipts = new Map((item.receipts ?? []).map((receipt) => [receipt.userId, receipt.readAt]));
      const visible = visibleRecipients(
        actor,
        item.message.senderId,
        item.recipients.map((recipient) => ({
          recipientId: recipient.userId,
          userId: recipient.userId,
          firstName: recipient.firstName,
          lastName: recipient.lastName,
          type: recipient.type,
        })),
      ).map(({ userId, firstName, lastName, type }) => ({
        userId,
        firstName,
        lastName,
        type,
        // Un accusé de lecture n'est jamais montré à un destinataire (RG37).
        ...(isSender ? { readAt: receipts.get(userId) ?? null } : {}),
      }));

      return {
        id: item.message.id,
        conversationId: item.message.conversationId,
        parentMessageId: item.message.parentMessageId,
        subject: item.message.subject || '(Sans objet)',
        bodyHtml: item.message.bodyHtml,
        bodyText: item.message.bodyText,
        status: item.message.status,
        createdAt: item.message.createdAt,
        updatedAt: item.message.updatedAt,
        sentAt: item.message.sentAt,
        targets: null,
        recipients: visible,
        attachments: await this.attachments.list(item.message.id),
        sender: item.sender,
        readAt: item.readAt,
        isStarred: item.isStarred,
      };
    }));

    const message = thread.find((item) => item.id === id);
    if (!message) {
      throw new NotFoundError('Message introuvable');
    }
    return { message, thread };
  }

  private toMailboxSummary(actor: PublicUser, item: MailboxItemRecord, box: MailboxBox) {
    const { message } = item;
    const parsedTargets = box === 'DRAFTS'
      ? recipientsSchema.safeParse(message.draftTargets ?? EMPTY_TARGETS)
      : null;
    const recipients = visibleRecipients(
      actor,
      message.senderId,
      item.recipients.map((recipient) => ({
        recipientId: recipient.userId,
        userId: recipient.userId,
        firstName: recipient.firstName,
        lastName: recipient.lastName,
        type: recipient.type,
      })),
    ).map(({ userId, firstName, lastName, type }) => ({ userId, firstName, lastName, type }));

    const bodyPreview = message.bodyText.replace(/\s+/g, ' ').trim().slice(0, 180);
    return {
      id: message.id,
      conversationId: message.conversationId,
      parentMessageId: message.parentMessageId,
      subject: message.subject || '(Sans objet)',
      bodyPreview,
      status: message.status,
      createdAt: message.createdAt,
      updatedAt: message.updatedAt,
      sentAt: message.sentAt,
      readAt: item.readAt,
      isStarred: item.isStarred,
      sender: item.sender,
      recipients,
      targets: parsedTargets ? (parsedTargets.success ? parsedTargets.data : EMPTY_TARGETS) : null,
    };
  }

  toFolderSummary(actor: PublicUser, item: MailboxItemRecord) { return this.toMailboxSummary(actor, item, 'INBOX'); }

  async setStarred(actor: PublicUser, id: string, isStarred: boolean): Promise<void> {
    if (!(await this.messages.setStarred(actor.id, id, isStarred))) {
      throw new NotFoundError('Copie du message introuvable');
    }
  }

  async moveToTrash(actor: PublicUser, id: string): Promise<void> {
    if (!(await this.messages.moveToTrash(actor.id, id, this.clock()))) {
      throw new NotFoundError('Copie du message introuvable');
    }
  }

  async restoreFromTrash(actor: PublicUser, id: string): Promise<void> {
    if (!(await this.messages.restoreFromTrash(actor.id, id))) {
      throw new NotFoundError('Message introuvable dans la corbeille');
    }
  }

  /** RG35 : supprime uniquement la copie personnelle placée dans la corbeille. */
  async permanentlyDeleteFromTrash(actor: PublicUser, id: string): Promise<void> {
    const result = await this.messages.permanentlyDeleteCopy(actor.id, id);
    if (!result.deleted) {
      throw new NotFoundError('Message introuvable dans la corbeille');
    }
    if (result.purged) {
      await this.attachments.purgeFiles(id);
    }
  }

  // ---------------------------------------------------------------- brouillons (UC09)

  /** Un brouillon peut être incomplet : aucun destinataire ni règle d'envoi n'est vérifié avant l'envoi. */
  async createDraft(actor: PublicUser, input: DraftInput & { replyToId?: string | undefined }): Promise<MessageView> {
    let parentMessageId: string | null = null;
    let subject = input.subject;
    if (input.replyToId) {
      const parent = await this.requireConversationMessage(actor, input.replyToId);
      parentMessageId = parent.id;
      if (normalizeSubject(subject) === '') {
        subject = replySubject(parent.subject);
      }
    }
    const record = await this.messages.createDraft({
      senderId: actor.id,
      parentMessageId,
      content: this.prepareDraft({ ...input, subject }),
    });
    return this.toView(actor, record, [], []);
  }

  async updateDraft(actor: PublicUser, id: string, input: DraftInput): Promise<MessageView> {
    await this.requireOwnDraft(actor, id);
    const updated = await this.messages.updateDraft(id, actor.id, this.prepareDraft(input));
    if (!updated) {
      throw this.notEditable();
    }
    return this.toView(actor, updated, [], await this.attachments.list(id));
  }

  async deleteDraft(actor: PublicUser, id: string): Promise<void> {
    await this.requireOwnDraft(actor, id);
    if (!(await this.messages.deleteDraft(id, actor.id))) {
      throw this.notEditable();
    }
    await this.attachments.purgeFiles(id);
  }

  // ---------------------------------------------------------------- envoi (UC05)

  async send(actor: PublicUser, input: SendInput): Promise<SentMessageResult> {
    return this.deliver(actor, { ...input, draftId: input.draftId ?? null, parent: null, isAnnouncement: input.isAnnouncement ?? false });
  }

  async sendAnnouncement(actor: PublicUser, input: DraftInput): Promise<SentMessageResult> {
    if (!actor.roles.includes('ADMINISTRATION')) throw new ForbiddenError();
    return this.deliver(actor, { ...input, draftId: null, parent: null, isAnnouncement: true });
  }

  // ---------------------------------------------------------------- réponses (UC06, RG16)

  /** Préremplit une réponse (ou « répondre à tous ») sans révéler les destinataires en copie cachée (RG17). */
  async replySuggestion(actor: PublicUser, parentId: string, mode: ReplyMode): Promise<ReplySuggestion> {
    const parent = await this.requireConversationMessage(actor, parentId);
    const recipients = await this.messages.listRecipients(parent.id);

    // Pas de privilège ADMIN ici : un ADMIN qui répond ne doit pas diffuser des destinataires BCC.
    const visible = visibleRecipients(
      { id: actor.id, roles: [] },
      parent.senderId,
      recipients.map((recipient) => ({ ...recipient, recipientId: recipient.userId })),
    );
    const ids = (type: RecipientType) => visible.filter((recipient) => recipient.type === type).map((r) => r.userId);

    let to: string[];
    let cc: string[] = [];
    let bcc: string[] = [];
    if (parent.senderId === actor.id) {
      // Répondre à son propre message : on écrit de nouveau aux destinataires.
      to = ids('TO');
      if (mode === 'all') {
        cc = ids('CC');
        bcc = ids('BCC');
      }
    } else {
      to = [parent.senderId];
      if (mode === 'all') {
        to = [...to, ...ids('TO')];
        cc = ids('CC');
      }
    }

    const wanted = [...new Set([...to, ...cc, ...bcc])];
    const { reachable, skipped } = await this.resolver.partitionReachable(actor, wanted);
    const byId = new Map(reachable.map((user) => [user.id, user]));
    const pick = (list: string[]) =>
      [...new Set(list)]
        .filter((id) => byId.has(id))
        .map((id) => {
          const user = byId.get(id)!;
          return { userId: id, firstName: user.firstName, lastName: user.lastName };
        });
    const placed = new Set<string>();
    const unique = <T extends { userId: string }>(list: T[]): T[] =>
      list.filter((entry) => (placed.has(entry.userId) ? false : (placed.add(entry.userId), true)));

    return {
      subject: replySubject(parent.subject),
      to: unique(pick(to)),
      cc: unique(pick(cc)),
      bcc: unique(pick(bcc)),
      skipped: skipped.map((user) => ({ userId: user.id, name: user.name })),
    };
  }

  async reply(actor: PublicUser, parentId: string, input: ReplyInput): Promise<SentMessageResult> {
    const parent = await this.requireConversationMessage(actor, parentId);
    return this.deliver(actor, {
      subject: input.subject ?? replySubject(parent.subject),
      bodyHtml: input.bodyHtml,
      targets: input.targets,
      draftId: input.draftId ?? null,
      parent,
    });
  }

  // ---------------------------------------------------------------- interne

  private async deliver(
    actor: PublicUser,
    args: DraftInput & { draftId: string | null; parent: MessageRecord | null; isAnnouncement?: boolean },
  ): Promise<SentMessageResult> {
    await this.gate.assertCanSend(actor);

    let parentMessageId = args.parent?.id ?? null;
    if (args.draftId) {
      const draft = await this.requireOwnDraft(actor, args.draftId);
      if (args.parent && draft.parentMessageId !== args.parent.id) {
        throw new UnprocessableError('DRAFT_PARENT_MISMATCH', "Ce brouillon n'est pas une réponse à ce message.");
      }
      parentMessageId = draft.parentMessageId;
    }

    const subject = normalizeSubject(args.subject);
    if (subject === '') {
      throw new ValidationError([{ path: 'subject', message: "L'objet est obligatoire." }]);
    }
    if (subject.length > MAX_SUBJECT_LENGTH) {
      throw new ValidationError([
        { path: 'subject', message: `L'objet ne doit pas dépasser ${MAX_SUBJECT_LENGTH} caractères.` },
      ]);
    }
    const bodyHtml = sanitizeMessageHtml(args.bodyHtml);
    const bodyText = htmlToText(bodyHtml);
    if (bodyText === '') {
      throw new ValidationError([{ path: 'bodyHtml', message: 'Le message est vide.' }]);
    }

    const resolved = await this.resolver.resolve(actor, args.targets);
    await this.gate.beforeRelease(actor, resolved.total);
    await this.quotas?.assertRecipientCeiling(actor.id, actor.roles, resolved.total);

    const hash = contentHash(subject, bodyText);
    const filterResult = requiresValidation(actor.roles) && this.autoFilter
      ? await this.autoFilter.evaluate({ senderId: actor.id, subject, bodyHtml, bodyText, contentHash: hash, now: this.clock() })
      : null;
    const initialStatus = filterResult ? (filterResult.passed ? 'PENDING_VALIDATION' : 'REJECTED') : 'SENDING';

    const record = await this.messages.send({
      draftId: args.draftId,
      senderId: actor.id,
      parentMessageId,
      content: {
        subject,
        bodyHtml,
        bodyText,
        contentHash: hash,
        recipients: resolved.recipients.map((recipient) => ({
          userId: recipient.userId,
          type: recipient.type,
          viaTagId: recipient.viaTag?.id ?? null,
        })),
      },
      now: this.clock(),
      initialStatus,
      autoFilterReasons: filterResult?.reasons ?? [],
      isAnnouncement: args.isAnnouncement ?? false,
    });

    if (initialStatus === 'PENDING_VALIDATION') {
      await this.notifications?.notifyAdmins('VALIDATION_TO_REVIEW', 'Nouvelle demande de validation', 'Un message attend votre décision.', { messageId: record.id });
    } else if (initialStatus === 'REJECTED') {
      await this.notifications?.notify(actor.id, 'MESSAGE_REJECTED', 'Message rejeté automatiquement', 'Le filtre automatique a refusé votre message.', { messageId: record.id });
    }

    // Quota réservé atomiquement avant tout dépôt dans BullMQ (RG26 à RG30).
    if (initialStatus === 'SENDING' && this.quotas) {
      const reserved = await this.quotas.reserve(record.id, actor.id, actor.roles, resolved.total, this.clock());
      if (!reserved) {
        const movedToQuota = await this.messages.setStatus?.(record.id, ['SENDING'], 'PENDING_QUOTA');
        if (movedToQuota === false) throw new ConflictError('QUOTA_STATE_CONFLICT', 'Le statut du message a changé pendant la réservation du quota.');
        await this.notifications?.notify(actor.id, 'QUOTA_REACHED', 'Quota atteint', 'Votre message est en attente de disponibilité du quota.', { messageId: record.id, recipientCount: resolved.total });
      }
    }
    const currentRecord = (await this.messages.getById(record.id)) ?? record;

    // Un message soumis à validation, rejeté ou en attente de quota ne doit jamais entrer dans BullMQ.
    if (initialStatus !== 'SENDING' || currentRecord.status === 'PENDING_QUOTA') {
      // RG33 : un rejet peut déclencher le bannissement automatique (l'observateur ne lève jamais d'erreur).
      if (initialStatus === 'REJECTED') {
        await this.rejections?.onMessageRejected(actor.id);
      }
      return {
        message: this.toView(actor, currentRecord, resolved.recipients, await this.attachments.list(record.id)),
        recipientCount: resolved.total,
      };
    }

    // Le message est déjà enregistré et visible dans l'application : un incident Redis ne doit pas le faire perdre.
    try {
      await this.publisher.enqueueMessage({ messageId: record.id });
    } catch (error) {
      logger.error("Impossible de mettre les copies e-mail d'un message dans la file", {
        messageId: record.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    return {
      message: this.toView(actor, currentRecord, resolved.recipients, await this.attachments.list(record.id)),
      recipientCount: resolved.total,
    };
  }

  private prepareDraft(input: DraftInput): DraftContent {
    const bodyHtml = sanitizeMessageHtml(input.bodyHtml);
    return {
      subject: normalizeSubject(input.subject).slice(0, MAX_SUBJECT_LENGTH),
      bodyHtml,
      bodyText: htmlToText(bodyHtml),
      targets: input.targets,
    };
  }

  /** Un brouillon est strictement personnel : tout autre utilisateur reçoit « introuvable ». */
  private async requireOwnDraft(actor: PublicUser, id: string): Promise<MessageRecord> {
    const record = await this.messages.getById(id);
    if (!record || record.senderId !== actor.id) {
      throw new NotFoundError('Brouillon introuvable');
    }
    if (record.status !== 'DRAFT') {
      throw this.notEditable();
    }
    return record;
  }

  /** On ne répond qu'à un message envoyé dont on possède une copie (reçue ou envoyée). */
  private async requireConversationMessage(actor: PublicUser, id: string): Promise<MessageRecord> {
    const [record, copy] = await Promise.all([this.messages.getById(id), this.messages.findCopy(actor.id, id)]);
    if (!record || !copy || copy.trashedAt !== null || (record.status !== 'SENDING' && record.status !== 'SENT')) {
      throw new NotFoundError('Message introuvable');
    }
    return record;
  }

  private notEditable(): ConflictError {
    return new ConflictError('MESSAGE_NOT_EDITABLE', "Ce message n'est plus un brouillon : il ne peut plus être modifié.");
  }

  private toView(
    actor: PublicUser,
    record: MessageRecord,
    recipients: ResolvedRecipient[],
    attachments: AttachmentView[],
  ): MessageView {
    const parsed = record.status === 'DRAFT' ? recipientsSchema.safeParse(record.draftTargets ?? EMPTY_TARGETS) : null;
    return {
      id: record.id,
      conversationId: record.conversationId,
      parentMessageId: record.parentMessageId,
      subject: record.subject,
      bodyHtml: record.bodyHtml,
      status: record.status,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      sentAt: record.sentAt,
      targets: parsed ? (parsed.success ? parsed.data : EMPTY_TARGETS) : null,
      recipients: visibleRecipients(
        actor,
        record.senderId,
        recipients.map((recipient) => ({
          recipientId: recipient.userId,
          userId: recipient.userId,
          firstName: recipient.firstName,
          lastName: recipient.lastName,
          type: recipient.type,
        })),
      ).map(({ userId, firstName, lastName, type }) => ({ userId, firstName, lastName, type })),
      attachments,
    };
  }
}
