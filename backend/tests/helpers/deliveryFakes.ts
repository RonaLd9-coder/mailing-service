import type { DeliveryMessage, DeliveryRecipient, DeliveryStore } from '../../src/repositories/contracts';
import type { RecipientType } from '../../src/domain/visibility';
import type { OutgoingMail, MessageCopy } from '../../src/services/MailDispatcher';

export class InMemoryDeliveryStore implements DeliveryStore {
  messages = new Map<string, DeliveryMessage & { sentAt: Date }>();
  errors = new Map<string, string>();

  add(input: {
    id?: string;
    status?: DeliveryMessage['status'];
    sentAt?: Date;
    subject?: string;
    recipients: { type: RecipientType; email: string; firstName: string; lastName: string }[];
  }): DeliveryMessage {
    const id = input.id ?? `m${this.messages.size + 1}`;
    const message = {
      id,
      subject: input.subject ?? 'Réunion',
      bodyHtml: '<p>Bonjour</p>',
      bodyText: 'Bonjour',
      status: input.status ?? 'SENDING',
      sentAt: input.sentAt ?? new Date('2026-11-22T10:00:00Z'),
      sender: { id: 's1', email: 'prof@gmail.com', firstName: 'Paul', lastName: 'Martin' },
      recipients: input.recipients.map(
        (r, index): DeliveryRecipient => ({
          rowId: `${id}-r${index}`,
          userId: `u${index}`,
          ...r,
          emailStatus: 'PENDING',
          attempts: 0,
        }),
      ),
    };
    this.messages.set(id, message);
    return message;
  }

  private find(rowId: string): DeliveryRecipient {
    for (const message of this.messages.values()) {
      const row = message.recipients.find((r) => r.rowId === rowId);
      if (row) return row;
    }
    throw new Error(`ligne ${rowId} inconnue`);
  }

  async loadForDelivery(id: string) {
    const m = this.messages.get(id);
    return m ? { ...m, recipients: m.recipients.map((r) => ({ ...r })) } : null;
  }
  async markRecipientSent(rowId: string) {
    const row = this.find(rowId);
    row.emailStatus = 'SENT';
    row.attempts += 1;
    this.errors.delete(rowId);
  }
  async recordRecipientFailure(rowId: string, error: string) {
    this.find(rowId).attempts += 1;
    this.errors.set(rowId, error);
  }
  async completeIfAllSent(id: string) {
    const m = this.messages.get(id);
    if (!m || m.status !== 'SENDING' || m.recipients.some((r) => r.emailStatus !== 'SENT')) return false;
    m.status = 'SENT';
    return true;
  }
  async failMessage(id: string) {
    const m = this.messages.get(id);
    if (!m || m.status !== 'SENDING') return false;
    m.status = 'FAILED';
    for (const r of m.recipients) if (r.emailStatus === 'PENDING') r.emailStatus = 'FAILED';
    return true;
  }
  async findStuckMessageIds(olderThan: Date, limit: number) {
    return [...this.messages.values()]
      .filter((m) => m.status === 'SENDING' && m.sentAt < olderThan)
      .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
      .slice(0, limit)
      .map((m) => m.id);
  }
}

export class RecordingDispatcher {
  copies: MessageCopy[] = [];
  failFor = new Set<string>();
  async sendCopy(copy: MessageCopy): Promise<void> {
    const address = typeof copy.to === 'string' ? copy.to : copy.to.address;
    if (this.failFor.has(address)) throw new Error(`SMTP refuse ${address}`);
    this.copies.push(copy);
  }
}
export type { OutgoingMail };
