import { USER_ROLES } from '../config/roles';
import { env } from '../config/env';
import {
  AGENT_SUBSCRIPTION_STATUS,
  AgentSubscription,
} from '../modules/agent-subscriptions/agent-subscription.model';
import {
  NOTIFICATION_AUDIENCE_ROLES,
  USER_NOTIFICATION_KINDS,
} from '../modules/notifications/notification.model';
import { notificationService } from '../modules/notifications/notification.service';
import { User } from '../modules/users/user.model';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const RUN_EVERY_MS = 6 * 60 * 60 * 1000;
const BATCH_SIZE = 200;

let running = false;
let timer: NodeJS.Timeout | null = null;

/**
 * Sends one inbox reminder per bidder subscription once it enters the
 * "expiring soon" window (`SUBSCRIPTION_EXPIRING_SOON_DAYS`, default 30).
 * Each subscription is claimed atomically, so concurrent server instances
 * never send the same reminder twice.
 */
export async function runSubscriptionExpiryReminders(now = new Date()): Promise<number> {
  if (running) return 0;
  running = true;
  let sent = 0;
  try {
    const windowEnd = new Date(
      now.getTime() + env.SUBSCRIPTION_EXPIRING_SOON_DAYS * MS_PER_DAY
    );
    const candidates = await AgentSubscription.find({
      status: AGENT_SUBSCRIPTION_STATUS.ACTIVE,
      expiryReminderSentAt: null,
      endsAt: { $gt: now, $lte: windowEnd },
    })
      .select('_id userId planTitle endsAt')
      .limit(BATCH_SIZE);
    if (candidates.length === 0) return 0;

    const bidderIds = new Set(
      (
        await User.find({
          _id: { $in: candidates.map((c) => c.userId) },
          role: USER_ROLES.BIDDER,
        }).select('_id')
      ).map((u) => u._id.toString())
    );

    for (const sub of candidates) {
      if (!bidderIds.has(sub.userId.toString())) continue;
      const claimed = await AgentSubscription.findOneAndUpdate(
        { _id: sub._id, expiryReminderSentAt: null },
        { $set: { expiryReminderSentAt: now } },
        { new: true }
      );
      if (!claimed) continue;

      const days = Math.max(
        1,
        Math.ceil((claimed.endsAt.getTime() - now.getTime()) / MS_PER_DAY)
      );
      try {
        await notificationService.createSystemNotification({
          userId: claimed.userId,
          audienceRole: NOTIFICATION_AUDIENCE_ROLES.BIDDER,
          kind: USER_NOTIFICATION_KINDS.SUBSCRIPTION_EXPIRY,
          title: 'Your plan is expiring soon',
          message: `Your ${claimed.planTitle} plan expires in ${days} day${
            days === 1 ? '' : 's'
          }. Subscribe again to continue using Chits Fund without interruption.`,
        });
        sent += 1;
      } catch (err) {
        // Release the claim so the next run retries.
        await AgentSubscription.updateOne(
          { _id: claimed._id },
          { $set: { expiryReminderSentAt: null } }
        );
        console.warn('[subscription-reminder] failed to notify', err);
      }
    }
    return sent;
  } finally {
    running = false;
  }
}

/** Runs once now and then every 6 hours for the life of the process. */
export function startSubscriptionExpiryReminderJob(): void {
  if (timer) return;
  const tick = () => {
    runSubscriptionExpiryReminders()
      .then((sent) => {
        if (sent > 0) console.log(`[subscription-reminder] sent ${sent} reminder(s)`);
      })
      .catch((err) => console.warn('[subscription-reminder] run failed', err));
  };
  tick();
  timer = setInterval(tick, RUN_EVERY_MS);
  timer.unref();
}
