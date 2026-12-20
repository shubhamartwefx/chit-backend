import type { Server as HttpServer } from 'http';
import { Server, type ServerOptions } from 'socket.io';
import { env } from '../config/env';
import { setServerPublisher } from './io';
import { joinAuthorizedRooms, socketAuthMiddleware } from './socket-auth';

let io: Server | null = null;

export function initRealtime(
  server: HttpServer,
  options: { adapter?: ServerOptions['adapter'] } = {}
): Server {
  if (io) return io;

  io = new Server(server, {
    path: '/socket.io',
    adapter: options.adapter,
    cors: {
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    },
    pingInterval: 25_000,
    pingTimeout: 20_000,
  });

  io.use((socket, next) => {
    void socketAuthMiddleware(socket, next);
  });

  io.on('connection', (socket) => {
    joinAuthorizedRooms(socket);
  });

  setServerPublisher(io);
  return io;
}
