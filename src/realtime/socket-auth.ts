import jwt from 'jsonwebtoken';
import type { Socket } from 'socket.io';
import { assertAccountActiveOrBlocked } from '../common/account-status';
import { PERMISSIONS, USER_ROLES } from '../config/constants';
import { env } from '../config/env';
import { hasAnyPermission } from '../config/rbac';
import { tokenService } from '../modules/auth/token.service';
import { getAccountStatus } from '../modules/users/account-status-cache';
import type { JwtPayload } from '../types/express';
import { REALTIME_ROOMS } from './io';

export const SOCKET_UNAUTHORIZED = 'unauthorized';

export type SocketData = {
  user: JwtPayload;
};

function rejectUnauthorized(next: (err?: Error) => void, reason: string) {
  const err = new Error(SOCKET_UNAUTHORIZED) as Error & { data?: unknown };
  err.data = { code: 'UNAUTHORIZED', reason };
  next(err);
}

/**
 * Same checks as the HTTP `authenticate` middleware: valid JWT, live refresh
 * session (sid) and an account that may hold a session.
 */
export async function socketAuthMiddleware(
  socket: Socket,
  next: (err?: Error) => void
): Promise<void> {
  const raw =
    (socket.handshake.auth as { token?: unknown } | undefined)?.token ?? null;
  const token =
    typeof raw === 'string' ? raw.replace(/^Bearer\s+/i, '').trim() : '';
  if (!token) {
    rejectUnauthorized(next, 'missing_token');
    return;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    const account = await getAccountStatus(decoded.sub);
    if (!account) {
      rejectUnauthorized(next, 'unknown_user');
      return;
    }
    if (
      !decoded.sid ||
      !(await tokenService.isSidActive(decoded.sid, decoded.sub))
    ) {
      rejectUnauthorized(next, 'session_expired');
      return;
    }
    assertAccountActiveOrBlocked(account);
    (socket.data as SocketData).user = decoded;
    next();
  } catch {
    rejectUnauthorized(next, 'invalid_token');
  }
}

/** Rooms are derived from the verified JWT only — clients cannot pick them. */
export function joinAuthorizedRooms(socket: Socket): void {
  const user = (socket.data as SocketData).user;
  if (!user) return;

  void socket.join(REALTIME_ROOMS.user(user.sub));
  if (user.sid) void socket.join(REALTIME_ROOMS.session(user.sid));

  if (user.role === USER_ROLES.AGENT || user.role === USER_ROLES.BIDDER) {
    void socket.join(REALTIME_ROOMS.role(user.role));
  }

  if (
    user.role === USER_ROLES.SUPER_ADMIN &&
    hasAnyPermission(user.permissions ?? [], [
      PERMISSIONS.NOTIFICATIONS.READ,
      PERMISSIONS.NOTIFICATIONS.WRITE,
    ])
  ) {
    void socket.join(REALTIME_ROOMS.notificationAdmins);
  }
}
