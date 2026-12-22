import { createApp } from './app';
import {
  API_BASE_PATH,
  API_VERSION,
} from './config/constants/api-version';
import { connectDatabase } from './config/db';
import { env } from './config/env';
import { startSubscriptionExpiryReminderJob } from './jobs/subscription-expiry-reminder';
import { startRedisPublisher } from './realtime/publisher';
import { initRealtime } from './realtime/socket';
import { listenWithPortFallback } from './server/listen';

async function bootstrap() {
  await connectDatabase();
  const app = createApp();
  const { server, port } = await listenWithPortFallback(app, env.PORT);

  if (env.REALTIME_MODE === 'external') {
    startRedisPublisher();
  } else {
    initRealtime(server);
  }

  startSubscriptionExpiryReminderJob();

  console.log(`chit-backend listening on http://localhost:${port}`);
  console.log(`Environment: ${env.NODE_ENV}`);
  console.log(`API version: ${API_VERSION}  →  base path: ${API_BASE_PATH}`);
  console.log(
    env.REALTIME_MODE === 'external'
      ? 'Realtime: external (publishing via Redis to realtime-server)'
      : `Realtime: embedded (Socket.IO at ws://localhost:${port}/socket.io)`
  );
}

bootstrap().catch((err) => {
  console.error('Failed to start server', err);
  process.exit(1);
});
