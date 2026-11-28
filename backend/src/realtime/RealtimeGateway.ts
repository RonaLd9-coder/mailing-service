import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { AuthService } from '../services/AuthService';
import type { NotificationEventBus } from './NotificationEventBus';

/** Socket.IO authentifié : chaque socket ne rejoint que sa propre salle utilisateur. */
export class RealtimeGateway {
  readonly io: Server;

  constructor(server: HttpServer, auth: Pick<AuthService, 'authenticate'>, events: NotificationEventBus) {
    this.io = new Server(server, { path: '/socket.io', serveClient: true, cors: { origin: false } });
    this.io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth?.token;
        if (typeof token !== 'string' || !token) return next(new Error('Authentification requise.'));
        const user = await auth.authenticate(token);
        socket.data.userId = user.id;
        next();
      } catch {
        next(new Error('Session invalide ou expirée.'));
      }
    });
    this.io.on('connection', (socket) => {
      const userId = socket.data.userId as string;
      socket.join(`user:${userId}`);
    });
    events.on('notification:new', (event) => {
      this.io.to(`user:${event.userId}`).emit('notification:new', event.notification);
    });
  }

  close(): Promise<void> {
    return new Promise((resolve) => this.io.close(() => resolve()));
  }
}
