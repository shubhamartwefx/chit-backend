import type { Emitter } from '@socket.io/redis-emitter';
import type { Server } from 'socket.io';

export const REALTIME_ROOMS = {
  user: (userId: string) => `user:${userId}`,
  role: (role: string) => `role:${role}`,
  session: (sid: string) => `sid:${sid}`,
  notificationAdmins: 'notification-admins',
} as const;

/**
 * Where events go: the in-process Socket.IO server (embedded mode) or the
 * Redis emitter that feeds the separate realtime server (external mode).
 */
type Publisher =
  | { kind: 'server'; io: Server }
  | { kind: 'emitter'; emitter: Emitter };

let publisher: Publisher | null = null;

export function setServerPublisher(io: Server): void {
  publisher = { kind: 'server', io };
}

export function setEmitterPublisher(emitter: Emitter): void {
  publisher = { kind: 'emitter', emitter };
}

/**
 * Emit to one or more rooms. No-ops until a publisher is configured (scripts,
 * tests). An empty room list is ignored — Socket.IO would broadcast to everyone.
 */
export function publishToRooms(
  rooms: string | string[],
  event: string,
  payload: unknown
): void {
  if (!publisher) return;
  if (Array.isArray(rooms) && rooms.length === 0) return;
  if (publisher.kind === 'server') {
    publisher.io.to(rooms).emit(event, payload);
  } else {
    publisher.emitter.to(rooms).emit(event, payload);
  }
}

function disconnectRoom(room: string): void {
  if (!publisher) return;
  if (publisher.kind === 'server') {
    publisher.io.in(room).disconnectSockets(true);
  } else {
    publisher.emitter.in(room).disconnectSockets(true);
  }
}

/** Force-close every socket bound to a revoked refresh session. */
export function disconnectSession(sid: string): void {
  disconnectRoom(REALTIME_ROOMS.session(sid));
}

/** Force-close every socket of a user (logout-all, block). */
export function disconnectUser(userId: string): void {
  disconnectRoom(REALTIME_ROOMS.user(userId));
}
