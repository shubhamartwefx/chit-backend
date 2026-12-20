import { createClient } from 'redis';
import { env } from '../config/env';

export type RedisClient = ReturnType<typeof createClient>;

/** Redis client with capped exponential reconnects and rate-limited error logs. */
export function createRedisClient(name: string): RedisClient {
  if (!env.REDIS_URL) {
    throw new Error(`[redis:${name}] REDIS_URL is not set`);
  }

  const client = createClient({
    url: env.REDIS_URL,
    socket: {
      reconnectStrategy: (retries) => Math.min(250 * 2 ** retries, 5_000),
    },
  });

  let lastErrorLog = 0;
  client.on('error', (err: Error) => {
    const now = Date.now();
    if (now - lastErrorLog < 30_000) return;
    lastErrorLog = now;
    console.warn(`[redis:${name}] ${err.message}`);
  });
  client.on('ready', () => console.log(`[redis:${name}] ready`));

  return client;
}
