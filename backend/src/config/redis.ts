import Redis from 'ioredis';

/** maxRetriesPerRequest: null est exigé par BullMQ (modules suivants). */
export function createRedis(url: string): Redis {
  return new Redis(url, { maxRetriesPerRequest: null });
}