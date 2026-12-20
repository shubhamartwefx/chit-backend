import { Emitter } from '@socket.io/redis-emitter';
import { setEmitterPublisher } from './io';
import { createRedisClient } from './redis';

/**
 * External mode: the API holds no sockets and publishes every event through
 * Redis to the realtime server. Startup never waits on Redis so REST keeps
 * working while it is down; publishes are queued until the client reconnects.
 */
export function startRedisPublisher(): void {
  const client = createRedisClient('api-publisher');
  setEmitterPublisher(new Emitter(client));
  client.connect().catch((err: Error) => {
    console.warn(`[redis:api-publisher] initial connect failed: ${err.message}`);
  });
}
