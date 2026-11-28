import { loadEnv } from './config/env';
import { logger } from './config/logger';
import { buildWorkerContainer } from './workerContainer';

function main(): void {
  const env = loadEnv();
  const container = buildWorkerContainer(env);
  logger.info('Worker démarré', { queues: ['email'], mailProvider: container.mailProvider });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`Arrêt du worker (${signal})`);
    await container.dispose();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

try {
  main();
} catch (error: unknown) {
  logger.error('Échec du démarrage du worker', { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
}
