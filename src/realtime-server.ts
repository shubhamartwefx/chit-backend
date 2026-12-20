import http from 'http';
import mongoose from 'mongoose';
import { createAdapter } from '@socket.io/redis-adapter';
import { env } from './config/env';
import { createRedisClient } from './realtime/redis';
import { initRealtime } from './realtime/socket';

/**
 * Standalone Socket.IO server. Receives events published by the API through
 * Redis and delivers them to connected panels/apps. Needs MongoDB only for the
 * handshake checks (session + account status), never for writes.
 */
async function bootstrap() {
  if (!env.REDIS_URL) {
    throw new Error('REDIS_URL is required for the realtime server');
  }

  mongoose.set('strictQuery', true);
  // Plain connect on purpose: connectDatabase() also syncs indexes, which must
  // only run from the API process.
  await mongoose.connect(env.MONGODB_URI);

  const pubClient = createRedisClient('realtime-pub');
  const subClient = createRedisClient('realtime-sub');
  await Promise.all([pubClient.connect(), subClient.connect()]);

  const server = http.createServer((req, res) => {
    if (req.url === '/health' || req.url === '/socket-health') {
      const healthy =
        mongoose.connection.readyState === 1 &&
        pubClient.isReady &&
        subClient.isReady;
      res.writeHead(healthy ? 200 : 503, { 'Content-Type': 'text/plain' });
      res.end(healthy ? 'ok' : 'degraded');
      return;
    }
    res.writeHead(404).end();
  });

  const io = initRealtime(server, {
    adapter: createAdapter(pubClient, subClient),
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.REALTIME_PORT, env.REALTIME_HOST, resolve);
  });

  console.log(
    `chit-realtime listening on http://${env.REALTIME_HOST}:${env.REALTIME_PORT} (path /socket.io)`
  );
  console.log(`Environment: ${env.NODE_ENV}`);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[realtime] ${signal} received, closing`);
    io.close();
    await Promise.allSettled([
      pubClient.quit(),
      subClient.quit(),
      mongoose.disconnect(),
    ]);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('Failed to start realtime server', err);
  process.exit(1);
});
