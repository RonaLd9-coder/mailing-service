import { logger } from '../config/logger';
import type { DeliveryStore } from '../repositories/contracts';

export interface MessageRequeuer {
  requeueMessage(messageId: string): Promise<boolean>;
}

export interface RecoveryConfig {
  stuckAfterMs: number;
  batchSize: number;
}

export const DEFAULT_RECOVERY_CONFIG: RecoveryConfig = { stuckAfterMs: 2 * 60 * 1000, batchSize: 100 };


export class MessageDeliveryRecovery {
  constructor(
    private readonly deliveries: Pick<DeliveryStore, 'findStuckMessageIds'>,
    private readonly queue: MessageRequeuer,
    private readonly config: RecoveryConfig = DEFAULT_RECOVERY_CONFIG,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Renvoie le nombre de messages remis dans la file. */
  async run(): Promise<number> {
    const olderThan = new Date(this.clock().getTime() - this.config.stuckAfterMs);
    const ids = await this.deliveries.findStuckMessageIds(olderThan, this.config.batchSize);
    let requeued = 0;
    for (const id of ids) {
      if (await this.queue.requeueMessage(id)) {
        requeued += 1;
      }
    }
    if (requeued > 0) {
      logger.info('Messages bloqués remis dans la file', { count: requeued });
    }
    return requeued;
  }
}
