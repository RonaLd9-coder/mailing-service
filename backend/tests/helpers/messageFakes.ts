import { randomUUID } from 'node:crypto';
import type { Box, MessageStatus } from '../../src/domain/messages';
import { Readable } from 'node:stream';
import type {
  AttachmentRecord,
  AttachmentStore,
  NewAttachment,
  DraftContent,
  MailboxItemRecord,
  MailboxListFilter,
  MessageRecord,
  MessageStore,
  SendContent,
  StoredRecipient,
} from '../../src/repositories/contracts';
import { AttachmentService } from '../../src/services/AttachmentService';
import { MessageService } from '../../src/services/MessageService';
import type { SendActor, SendGate } from '../../src/services/SendGate';
import type { FileStorage } from '../../src/storage/FileStorage';
import { AppError, ConflictError, NotFoundError } from '../../src/utils/errors';
import type { buildRecipientKit } from './directoryFakes';
import type { AuthKit, FakeEmailPublisher, InMemoryUserStore } from './fakes';

export interface StoredEntry {
  userId: string;
  messageId: string;
  box: Box;
  readAt: Date | null;
  trashedAt: Date | null;
  folderId?: string | null;
}

interface StoredMessage extends MessageRecord {
  contentHash: string | null;
}

export class InMemoryMessageStore implements MessageStore {
  readonly messages = new Map<string, StoredMessage>();
  readonly conversations = new Map<string, string>();
  readonly recipients: Array<{ messageId: string; userId: string; type: StoredRecipient['type']; viaTagId: string | null }> = [];
  readonly entries: StoredEntry[] = [];
  readonly starred = new Set<string>();
  /** Ce qui a été demandé au dernier envoi (pour vérifier l'empreinte, les types, etc.). */
  lastSend: SendContent | null = null;

  constructor(private readonly users: InMemoryUserStore) {}

  private now(): Date {
    return new Date();
  }

  private conversationOf(parentMessageId: string | null, subject: string): string {
    if (parentMessageId) {
      const parent = this.messages.get(parentMessageId);
      if (!parent) throw new Error('parent introuvable');
      return parent.conversationId;
    }
    const id = randomUUID();
    this.conversations.set(id, subject);
    return id;
  }

  async createDraft(args: { senderId: string; parentMessageId: string | null; content: DraftContent }): Promise<MessageRecord> {
    const conversationId = this.conversationOf(args.parentMessageId, args.content.subject);
    const record: StoredMessage = {
      id: randomUUID(),
      conversationId,
      senderId: args.senderId,
      parentMessageId: args.parentMessageId,
      subject: args.content.subject,
      bodyHtml: args.content.bodyHtml,
      bodyText: args.content.bodyText,
      status: 'DRAFT',
      draftTargets: args.content.targets,
      createdAt: this.now(),
      updatedAt: this.now(),
      sentAt: null,
      contentHash: null,
    };
    this.messages.set(record.id, record);
    this.entries.push({ userId: args.senderId, messageId: record.id, box: 'DRAFTS', readAt: null, trashedAt: null });
    return { ...record };
  }

  async getById(id: string): Promise<MessageRecord | null> {
    const record = this.messages.get(id);
    return record ? { ...record } : null;
  }

  async updateDraft(id: string, senderId: string, content: DraftContent): Promise<MessageRecord | null> {
    const record = this.messages.get(id);
    if (!record || record.senderId !== senderId || record.status !== 'DRAFT') return null;
    Object.assign(record, {
      subject: content.subject,
      bodyHtml: content.bodyHtml,
      bodyText: content.bodyText,
      draftTargets: content.targets,
      updatedAt: this.now(),
    });
    return { ...record };
  }

  async deleteDraft(id: string, senderId: string): Promise<boolean> {
    const record = this.messages.get(id);
    if (!record || record.senderId !== senderId || record.status !== 'DRAFT') return false;
    this.messages.delete(id);
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      if (this.entries[i]?.messageId === id) this.entries.splice(i, 1);
    }
    if (![...this.messages.values()].some((m) => m.conversationId === record.conversationId)) {
      this.conversations.delete(record.conversationId);
    }
    return true;
  }

  async send(args: {
    draftId: string | null;
    senderId: string;
    parentMessageId: string | null;
    content: SendContent;
    now: Date;
  }): Promise<MessageRecord> {
    this.lastSend = args.content;
    let record: StoredMessage;
    if (args.draftId) {
      const draft = this.messages.get(args.draftId);
      if (!draft || draft.senderId !== args.senderId || draft.status !== 'DRAFT') {
        throw new ConflictError('MESSAGE_NOT_EDITABLE', "Ce message n'est plus un brouillon.");
      }
      record = draft;
    } else {
      record = {
        id: randomUUID(),
        conversationId: this.conversationOf(args.parentMessageId, args.content.subject),
        senderId: args.senderId,
        parentMessageId: args.parentMessageId,
        subject: '',
        bodyHtml: '',
        bodyText: '',
        status: 'DRAFT',
        draftTargets: null,
        createdAt: args.now,
        updatedAt: args.now,
        sentAt: null,
        contentHash: null,
      };
      this.messages.set(record.id, record);
    }
    Object.assign(record, {
      subject: args.content.subject,
      bodyHtml: args.content.bodyHtml,
      bodyText: args.content.bodyText,
      contentHash: args.content.contentHash,
      status: 'SENDING' as MessageStatus,
      sentAt: args.now,
      draftTargets: null,
    });
    if (!record.parentMessageId) this.conversations.set(record.conversationId, args.content.subject);

    for (const recipient of args.content.recipients) {
      this.recipients.push({ messageId: record.id, ...recipient });
    }
    const own = this.entries.find((e) => e.userId === args.senderId && e.messageId === record.id);
    if (own) {
      own.box = 'SENT';
      own.readAt = args.now;
    } else {
      this.entries.push({ userId: args.senderId, messageId: record.id, box: 'SENT', readAt: args.now, trashedAt: null });
    }
    for (const recipient of args.content.recipients) {
      this.entries.push({ userId: recipient.userId, messageId: record.id, box: 'INBOX', readAt: null, trashedAt: null });
    }
    return { ...record };
  }

  async listMailbox(filter: MailboxListFilter): Promise<{ items: MailboxItemRecord[]; total: number }> {
    const matching = this.entries
      .filter((entry) => entry.userId === filter.userId && (filter.box === 'TRASH' ? entry.trashedAt !== null : entry.box === filter.box && !entry.trashedAt))
      .map((entry) => ({ entry, message: this.messages.get(entry.messageId) }))
      .filter((row): row is { entry: StoredEntry; message: StoredMessage } => Boolean(row.message))
      .filter(({ message }) => filter.box === 'DRAFTS' ? message.status === 'DRAFT' : ['SENDING', 'SENT', 'FAILED'].includes(message.status))
      .filter(({ message }) => {
        const q = filter.q?.toLocaleLowerCase();
        if (!q) return true;
        const sender = this.users.users.get(message.senderId);
        return [message.subject, message.bodyText, sender?.firstName, sender?.lastName]
          .some((value) => value?.toLocaleLowerCase().includes(q));
      })
      .sort((a, b) => b.entry.messageId.localeCompare(a.entry.messageId));
    const total = matching.length;
    const page = matching.slice(filter.skip, filter.skip + filter.take);
    const items = await Promise.all(page.map(async ({ entry, message }) => {
      const sender = this.users.users.get(message.senderId);
      return {
        message: { ...message },
        sender: { id: message.senderId, firstName: sender?.firstName ?? '', lastName: sender?.lastName ?? '' },
        recipients: await this.listRecipients(message.id),
        readAt: entry.readAt,
        isStarred: this.starred.has(`${entry.userId}:${entry.messageId}`),
      };
    }));
    return { items, total };
  }

  async listConversation(userId: string, conversationId: string, includeMessageId?: string): Promise<MailboxItemRecord[]> {
    const entries = this.entries
      .filter((entry) => entry.userId === userId && entry.box !== 'DRAFTS' && (entry.trashedAt === null || entry.messageId === includeMessageId))
      .map((entry) => ({ entry, message: this.messages.get(entry.messageId) }))
      .filter((row): row is { entry: StoredEntry; message: StoredMessage } => Boolean(row.message))
      .filter(({ message }) => message.conversationId === conversationId && message.status !== 'DRAFT')
      .sort((a, b) => a.message.createdAt.getTime() - b.message.createdAt.getTime());

    return Promise.all(entries.map(async ({ entry, message }) => {
      const sender = this.users.users.get(message.senderId);
      return {
        message: { ...message },
        sender: { id: message.senderId, firstName: sender?.firstName ?? '', lastName: sender?.lastName ?? '' },
        recipients: await this.listRecipients(message.id),
        readAt: entry.readAt,
        isStarred: this.starred.has(`${entry.userId}:${entry.messageId}`),
        receipts: this.entries
          .filter((other) => other.messageId === message.id && other.box === 'INBOX')
          .map((other) => ({ userId: other.userId, readAt: other.readAt })),
      };
    }));
  }

  async markRead(userId: string, messageId: string, at: Date): Promise<Date | null> {
    const entry = this.entries.find((item) => item.userId === userId && item.messageId === messageId);
    if (!entry || entry.box !== 'INBOX') return null;
    if (entry.readAt === null) entry.readAt = at;
    return entry.readAt;
  }

  async listRecipients(messageId: string): Promise<StoredRecipient[]> {
    return this.recipients
      .filter((r) => r.messageId === messageId)
      .map((r) => {
        const user = this.users.users.get(r.userId);
        return { userId: r.userId, firstName: user?.firstName ?? '', lastName: user?.lastName ?? '', type: r.type, viaTagId: r.viaTagId };
      });
  }

  async findCopy(userId: string, messageId: string) {
    const entry = this.entries.find((e) => e.userId === userId && e.messageId === messageId);
    return entry && entry.box !== 'DRAFTS' ? { box: entry.box, trashedAt: entry.trashedAt } : null;
  }

  async setStarred(userId: string, messageId: string, isStarred: boolean): Promise<boolean> {
    const entry = this.entries.find((e) => e.userId === userId && e.messageId === messageId && e.box !== 'DRAFTS' && e.trashedAt === null);
    if (!entry) return false;
    const key = `${userId}:${messageId}`;
    if (isStarred) this.starred.add(key);
    else this.starred.delete(key);
    return true;
  }

  async moveToTrash(userId: string, messageId: string, at: Date): Promise<boolean> {
    const entry = this.entries.find((e) => e.userId === userId && e.messageId === messageId && e.box !== 'DRAFTS' && e.trashedAt === null);
    if (!entry) return false;
    entry.trashedAt = at;
    return true;
  }

  async restoreFromTrash(userId: string, messageId: string): Promise<boolean> {
    const entry = this.entries.find((e) => e.userId === userId && e.messageId === messageId && e.box !== 'DRAFTS' && e.trashedAt !== null);
    if (!entry) return false;
    entry.trashedAt = null;
    return true;
  }

  async permanentlyDeleteCopy(userId: string, messageId: string): Promise<{ deleted: boolean; purged: boolean }> {
    const index = this.entries.findIndex((entry) => entry.userId === userId && entry.messageId === messageId && entry.box !== 'DRAFTS' && entry.trashedAt !== null);
    if (index < 0) return { deleted: false, purged: false };
    this.entries.splice(index, 1);
    if (this.entries.some((entry) => entry.messageId === messageId)) return { deleted: true, purged: false };
    const message = this.messages.get(messageId);
    if (!message) return { deleted: true, purged: false };
    for (const reply of this.messages.values()) {
      if (reply.parentMessageId === messageId) reply.parentMessageId = null;
    }
    this.messages.delete(messageId);
    this.recipients.splice(0, this.recipients.length, ...this.recipients.filter((recipient) => recipient.messageId !== messageId));
    if (![...this.messages.values()].some((item) => item.conversationId === message.conversationId)) {
      this.conversations.delete(message.conversationId);
    }
    return { deleted: true, purged: true };
  }

  async moveToFolder(userId: string, messageId: string, folderId: string | null): Promise<boolean> {
    const entry = this.entries.find(
      (item) => item.userId === userId && item.messageId === messageId && item.box !== 'DRAFTS' && item.trashedAt === null,
    );
    if (!entry) return false;
    entry.folderId = folderId;
    return true;
  }

  entriesFor(messageId: string): StoredEntry[] {
    return this.entries.filter((e) => e.messageId === messageId);
  }
}

export class InMemoryAttachmentStore implements AttachmentStore {
  readonly records: AttachmentRecord[] = [];

  constructor(private readonly messages: InMemoryMessageStore) {}

  async addToDraft(args: { messageId: string; senderId: string; files: NewAttachment[]; maxTotalBytes: number }): Promise<AttachmentRecord[] | null> {
    const message = this.messages.messages.get(args.messageId);
    if (!message || message.senderId !== args.senderId || message.status !== 'DRAFT') return null;
    const current = this.records.filter((r) => r.messageId === args.messageId).reduce((sum, r) => sum + r.sizeBytes, 0);
    const added = args.files.reduce((sum, f) => sum + f.sizeBytes, 0);
    if (current + added > args.maxTotalBytes) {
      throw new AppError(413, 'ATTACHMENTS_TOTAL_TOO_LARGE', 'Les pièces jointes dépassent 20 Mo au total pour ce message.');
    }
    const created = args.files.map((file) => ({ ...file, messageId: args.messageId, createdAt: new Date() }));
    this.records.push(...created);
    return created;
  }

  async list(messageId: string): Promise<AttachmentRecord[]> {
    return this.records.filter((r) => r.messageId === messageId);
  }

  async getById(messageId: string, attachmentId: string): Promise<AttachmentRecord | null> {
    return this.records.find((r) => r.messageId === messageId && r.id === attachmentId) ?? null;
  }

  async removeFromDraft(args: { messageId: string; attachmentId: string; senderId: string }): Promise<AttachmentRecord | null> {
    const message = this.messages.messages.get(args.messageId);
    if (!message || message.senderId !== args.senderId || message.status !== 'DRAFT') return null;
    const index = this.records.findIndex((r) => r.messageId === args.messageId && r.id === args.attachmentId);
    return index === -1 ? null : (this.records.splice(index, 1)[0] ?? null);
  }
}

export class InMemoryFileStorage implements FileStorage {
  readonly files = new Map<string, Buffer>();
  failSave = false;

  async save(relativePath: string, data: Buffer): Promise<void> {
    if (this.failSave) throw new Error('Disque plein');
    if (this.files.has(relativePath)) throw new Error('Le fichier existe déjà');
    this.files.set(relativePath, data);
  }

  async open(relativePath: string): Promise<{ stream: Readable; sizeBytes: number }> {
    const data = this.files.get(relativePath);
    if (!data) throw new NotFoundError('Fichier introuvable');
    return { stream: Readable.from([data]), sizeBytes: data.length };
  }

  async remove(relativePath: string): Promise<void> {
    this.files.delete(relativePath);
  }

  async removeDirectory(relativeDirectory: string): Promise<void> {
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(`${relativeDirectory}/`)) this.files.delete(key);
    }
  }
}

/** Crochet d'envoi pilotable par les tests (le vrai arrivera aux modules 14 à 16). */
export class ControllableGate implements SendGate {
  assertError: Error | null = null;
  releaseError: Error | null = null;
  readonly released: Array<{ actorId: string; recipientCount: number }> = [];

  /** Contrôle supplémentaire exécuté avant `assertError` (par exemple le vrai BanSendGate). */
  assertHook: ((actor: SendActor) => Promise<void>) | null = null;

  async assertCanSend(actor: SendActor): Promise<void> {
    if (this.assertHook) await this.assertHook(actor);
    if (this.assertError) throw this.assertError;
  }

  async beforeRelease(actor: SendActor, recipientCount: number): Promise<void> {
    if (this.releaseError) throw this.releaseError;
    this.released.push({ actorId: actor.id, recipientCount });
  }
}

export function buildMessageKit(
  kit: Pick<AuthKit, 'users' | 'publisher' | 'clock'>,
  recipients: Pick<ReturnType<typeof buildRecipientKit>, 'resolver'>,
) {
  const store = new InMemoryMessageStore(kit.users);
  const gate = new ControllableGate();
  const attachmentStore = new InMemoryAttachmentStore(store);
  const fileStorage = new InMemoryFileStorage();
  const attachments = new AttachmentService(store, attachmentStore, fileStorage);
  const service = new MessageService(store, recipients.resolver, kit.publisher as FakeEmailPublisher, gate, attachments, kit.clock.now);
  return { store, gate, service, attachmentStore, fileStorage, attachments };
}
