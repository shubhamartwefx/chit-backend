import { Types } from 'mongoose';
import { badRequest } from '../../common/errors';
import { USER_ROLES } from '../../config/roles';
import {
  AGENT_SUBSCRIPTION_STATUS,
  AgentSubscription,
} from '../agent-subscriptions/agent-subscription.model';
import { CHIT_STATUS, Chit } from './chit.model';

export const CHIT_PLAN_EXPIRED_REASON = 'CHIT_PLAN_EXPIRED';
export const CHIT_PLAN_EXPIRED_MESSAGE =
  "This chit's plan expired. Buy a plan with enough chits to unlock it.";

type SubscriptionState = {
  status: string;
  endsAt: Date;
  planTitle: string;
};

export type PlanLockInfo = { locked: boolean; expiredOn: Date | null };

export type LockedChitGroup = {
  subscriptionId: string;
  planTitle: string;
  expiredOn: string;
  lockedChits: number;
};

function toObjectId(id: Types.ObjectId | string): Types.ObjectId {
  return id instanceof Types.ObjectId ? id : new Types.ObjectId(String(id));
}

/** A plan is usable while it has not ended and has not been marked expired. */
export function isSubscriptionUsable(
  sub: Pick<SubscriptionState, 'status' | 'endsAt'>,
  now = Date.now()
): boolean {
  if (sub.endsAt.getTime() <= now) return false;
  return (
    sub.status === AGENT_SUBSCRIPTION_STATUS.ACTIVE ||
    sub.status === AGENT_SUBSCRIPTION_STATUS.UPGRADED
  );
}

export async function loadSubscriptionStateMap(
  ids: Array<Types.ObjectId | string | null | undefined>
): Promise<Map<string, SubscriptionState>> {
  const unique = [
    ...new Set(
      ids.filter((id): id is Types.ObjectId | string => Boolean(id)).map(String)
    ),
  ];
  const map = new Map<string, SubscriptionState>();
  if (!unique.length) return map;

  const rows = await AgentSubscription.find({ _id: { $in: unique } })
    .select('status endsAt planTitle')
    .lean();
  for (const row of rows) {
    map.set(row._id.toString(), {
      status: row.status,
      endsAt: row.endsAt,
      planTitle: row.planTitle,
    });
  }
  return map;
}

/**
 * A chit is locked when it is active, belongs to a plan, and that plan is no
 * longer usable. Chits without a plan (branch / super admin) are never locked.
 */
export function planLockForChit(
  chit: {
    status?: string;
    subscriptionId?: Types.ObjectId | string | null;
  },
  states: Map<string, SubscriptionState>
): PlanLockInfo {
  if (!chit.subscriptionId || chit.status !== CHIT_STATUS.ACTIVE) {
    return { locked: false, expiredOn: null };
  }
  const sub = states.get(chit.subscriptionId.toString());
  if (!sub || isSubscriptionUsable(sub)) {
    return { locked: false, expiredOn: null };
  }
  return { locked: true, expiredOn: sub.endsAt };
}

export async function loadPlanLockMap(
  chits: Array<{
    _id: Types.ObjectId | string;
    status?: string;
    subscriptionId?: Types.ObjectId | string | null;
  }>
): Promise<Map<string, PlanLockInfo>> {
  const states = await loadSubscriptionStateMap(
    chits.map((c) => c.subscriptionId)
  );
  const result = new Map<string, PlanLockInfo>();
  for (const chit of chits) {
    result.set(chit._id.toString(), planLockForChit(chit, states));
  }
  return result;
}

/** Rejects writes on a chit whose plan expired. Super admin is exempt. */
export async function assertChitPlanActive(
  chit: {
    status?: string;
    isBlocked?: boolean;
    subscriptionId?: Types.ObjectId | string | null;
  },
  actor: { role: string }
): Promise<void> {
  if (chit.isBlocked && actor.role !== USER_ROLES.SUPER_ADMIN) {
    throw badRequest('This chit is blocked by super-admin.');
  }
  if (actor.role === USER_ROLES.SUPER_ADMIN) return;
  if (!chit.subscriptionId) return;

  const states = await loadSubscriptionStateMap([chit.subscriptionId]);
  const info = planLockForChit(chit, states);
  if (info.locked) {
    throw badRequest(CHIT_PLAN_EXPIRED_MESSAGE, {
      reason: CHIT_PLAN_EXPIRED_REASON,
      expiredOn: info.expiredOn?.toISOString() ?? null,
    });
  }
}

/** Expired plans that still own active (locked) chits, most recently expired first. */
export async function listLockedChitGroups(
  agentId: Types.ObjectId | string,
  excludeSubscriptionId?: Types.ObjectId | string
): Promise<LockedChitGroup[]> {
  const exclude = excludeSubscriptionId
    ? [null, toObjectId(excludeSubscriptionId)]
    : [null];

  const rows = await Chit.aggregate<{ _id: Types.ObjectId; count: number }>([
    {
      $match: {
        agentId: toObjectId(agentId),
        status: CHIT_STATUS.ACTIVE,
        subscriptionId: { $nin: exclude },
      },
    },
    { $group: { _id: '$subscriptionId', count: { $sum: 1 } } },
  ]);
  if (!rows.length) return [];

  const states = await loadSubscriptionStateMap(rows.map((r) => r._id));
  const groups: Array<LockedChitGroup & { endsAtMs: number }> = [];
  for (const row of rows) {
    const sub = states.get(row._id.toString());
    if (!sub || isSubscriptionUsable(sub)) continue;
    groups.push({
      subscriptionId: row._id.toString(),
      planTitle: sub.planTitle,
      expiredOn: sub.endsAt.toISOString(),
      lockedChits: row.count,
      endsAtMs: sub.endsAt.getTime(),
    });
  }
  groups.sort((a, b) => b.endsAtMs - a.endsAtMs);
  return groups.map(({ endsAtMs: _ignored, ...group }) => group);
}

/**
 * Re-links locked chits to a freshly bought plan. Groups (one per expired plan,
 * most recently expired first) move only when the whole group fits in the
 * plan's remaining quota. Returns how many chits were restored.
 */
export async function restoreLockedChits(
  agentId: Types.ObjectId | string,
  newSubscription: { _id: Types.ObjectId; totalChits: number }
): Promise<number> {
  const groups = await listLockedChitGroups(agentId, newSubscription._id);
  if (!groups.length) return 0;

  const alreadyUsed = await Chit.countDocuments({
    agentId: toObjectId(agentId),
    status: CHIT_STATUS.ACTIVE,
    subscriptionId: newSubscription._id,
  });
  let remaining = Math.max(0, (newSubscription.totalChits ?? 0) - alreadyUsed);
  let restored = 0;

  for (const group of groups) {
    if (group.lockedChits > remaining) continue;
    await Chit.updateMany(
      {
        agentId: toObjectId(agentId),
        status: CHIT_STATUS.ACTIVE,
        subscriptionId: new Types.ObjectId(group.subscriptionId),
      },
      { $set: { subscriptionId: newSubscription._id } }
    );
    remaining -= group.lockedChits;
    restored += group.lockedChits;
  }
  return restored;
}
