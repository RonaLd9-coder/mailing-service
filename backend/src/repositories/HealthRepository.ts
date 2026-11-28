import { prisma } from './prismaClient';

export interface DatabasePinger {
  ping(): Promise<void>;
}

export class HealthRepository implements DatabasePinger {
  async ping(): Promise<void> {
    await prisma.$queryRaw`SELECT 1`;
  }
}