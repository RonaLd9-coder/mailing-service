import { createApp } from './app';
import { loadEnv, usesPlaceholderSecrets } from './config/env';
import { logger } from './config/logger';
import { buildContainer } from './container';
import { RealtimeGateway } from './realtime/RealtimeGateway';

function main(): void {
  const env = loadEnv();
  if (usesPlaceholderSecrets(env)) {
    logger.warn(
      'Les secrets JWT sont encore ceux de .env.example : générez-en de vrais avant tout usage autre que de test.',
    );
  }

  const container = buildContainer(env);
  const app = createApp(container);

  const server = app.listen(env.PORT, () => {
    logger.info(`API démarrée sur le port ${env.PORT}`);
  });
  const realtime = new RealtimeGateway(server, container.authService, container.notificationEvents);

  const shutdown = (signal: string): void => {
    logger.info(`Arrêt de l'API (${signal})`);
    void realtime.close().then(() => container.dispose()).catch((error: unknown) => logger.error('Erreur à la fermeture', { error: String(error) })).finally(() => process.exit(0));
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

try {
  main();
} catch (error) {
  logger.error("Échec du démarrage de l'API", { error: error instanceof Error ? error.message : String(error) });
  process.exit(1);
}
