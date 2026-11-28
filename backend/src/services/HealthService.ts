import type { DatabasePinger } from '../repositories/HealthRepository';
import { withTimeout } from '../utils/timeout';

export interface CachePinger {
  ping(): Promise<unknown>;
}

export type ComponentState = 'up' | 'down';

export interface HealthReport {
  status: 'ok' | 'degraded';
  checks: {
    database: ComponentState;
    redis: ComponentState;
  };
  uptimeSeconds: number;
  timestamp: string;
}

const PROBE_TIMEOUT_MS = 2000;

export class HealthService {
  constructor(
    private readonly database: DatabasePinger,
    private readonly cache: CachePinger,
  ) {}

  async check(): Promise<HealthReport> {
    const [database, redis] = await Promise.all([
      this.probe(() => this.database.ping()),
      this.probe(() => this.cache.ping()),
    ]);

    return {
      status: database === 'up' && redis === 'up' ? 'ok' : 'degraded',
      checks: { database, redis },
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  private async probe(action: () => Promise<unknown>): Promise<ComponentState> {
    try {
      await withTimeout(action(), PROBE_TIMEOUT_MS);
      return 'up';
    } catch {
      return 'down';
    }
  }
}