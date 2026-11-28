import { ApiError, apiRequest } from './client';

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

export async function fetchHealth(): Promise<HealthReport> {
  try {
    return await apiRequest<HealthReport>('/health', { auth: false });
  } catch (error) {
    // L'API répond 503 avec le rapport détaillé quand un composant est en panne.
    if (error instanceof ApiError && error.status === 503 && error.details) {
      return error.details as HealthReport;
    }
    throw error;
  }
}
