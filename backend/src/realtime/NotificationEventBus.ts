import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type Redis from 'ioredis';

export interface NotificationEvent {
  userId: string;
  notification: {
    id: string;
    type: string;
    title: string;
    body: string | null;
    data: unknown;
    readAt: Date | null;
    createdAt: Date;
  };
}

interface DistributedEnvelope { origin: string; event: NotificationEvent; }
const CHANNEL = 'mailing:notification-events';

/** Bus local + relais Redis pour diffuser aussi les événements créés par le processus worker. */
export class NotificationEventBus extends EventEmitter {
  private readonly origin = randomUUID();

  constructor(private readonly publisher?: Pick<Redis, 'publish'>, subscriber?: Redis) {
    super();
    if (subscriber) {
      void subscriber.subscribe(CHANNEL).catch(() => { /* Le rafraîchissement HTTP reste disponible si Redis est indisponible. */ });
      subscriber.on('message', (channel, raw) => {
        if (channel !== CHANNEL) return;
        try {
          const envelope = JSON.parse(raw) as DistributedEnvelope;
          if (envelope.origin !== this.origin) this.emit('notification:new', envelope.event);
        } catch { /* Un message Redis mal formé est ignoré. */ }
      });
    }
  }

  publish(event: NotificationEvent): void {
    this.emit('notification:new', event);
    if (this.publisher) {
      const envelope: DistributedEnvelope = { origin: this.origin, event };
      void this.publisher.publish(CHANNEL, JSON.stringify(envelope)).catch(() => { /* Le rafraîchissement HTTP reste disponible en cas de panne Redis. */ });
    }
  }
}
