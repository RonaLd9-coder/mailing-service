import { logger } from '../config/logger';
import type { AuditEntry, AuditStore } from '../repositories/contracts';

export interface AuditRecorder {
  record(entry: AuditEntry): Promise<void>;
}

/**
 * RG41 : journal des actions sensibles.
 * Un échec d'écriture du journal est consigné dans les logs mais ne fait pas échouer l'action déjà effectuée.
 * (La consultation du journal arrive au module 21.)
 */
export class AuditService implements AuditRecorder {
  constructor(private readonly store: AuditStore) {}

  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.store.create(entry);
    } catch (error) {
      logger.error("Échec d'écriture du journal d'audit", {
        action: entry.action,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
