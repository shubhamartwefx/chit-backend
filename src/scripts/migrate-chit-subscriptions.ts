import { connectDatabase } from '../config/db';
import { USER_ROLES } from '../config/roles';
import {
  AGENT_SUBSCRIPTION_STATUS,
  AgentSubscription,
} from '../modules/agent-subscriptions/agent-subscription.model';
import { Chit } from '../modules/chits/chit.model';
import { User } from '../modules/users/user.model';

/**
 * One-time migration: link each agent's existing chits to a subscription so
 * the per-plan expiry lock can apply.
 *
 * - Chits without `subscriptionId` go to the agent's active subscription
 *   (soonest expiry first), or the most recent subscription if none is active.
 * - Agents with no subscription at all are skipped.
 * - Idempotent: only chits where `subscriptionId` is null/missing are touched.
 */
async function migrateChitSubscriptions() {
  await connectDatabase();

  const agentIds: string[] = (
    await Chit.distinct('agentId', {
      agentId: { $ne: null },
      $or: [{ subscriptionId: null }, { subscriptionId: { $exists: false } }],
    })
  ).map(String);

  const agents = await User.find({
    _id: { $in: agentIds },
    role: USER_ROLES.AGENT,
  })
    .select('_id')
    .lean();

  let agentsMigrated = 0;
  let agentsSkipped = 0;
  let chitsLinked = 0;
  const now = new Date();

  for (const agent of agents) {
    const active = await AgentSubscription.findOne({
      userId: agent._id,
      status: AGENT_SUBSCRIPTION_STATUS.ACTIVE,
      startsAt: { $lte: now },
      endsAt: { $gt: now },
    }).sort({ endsAt: 1 });

    const target =
      active ??
      (await AgentSubscription.findOne({ userId: agent._id }).sort({
        endsAt: -1,
      }));

    if (!target) {
      agentsSkipped += 1;
      continue;
    }

    const result = await Chit.updateMany(
      {
        agentId: agent._id,
        $or: [{ subscriptionId: null }, { subscriptionId: { $exists: false } }],
      },
      { $set: { subscriptionId: target._id } }
    );
    chitsLinked += result.modifiedCount;
    agentsMigrated += 1;
  }

  console.log('Migration complete (chit subscriptions):', {
    agentsWithUnlinkedChits: agents.length,
    agentsMigrated,
    agentsSkippedNoSubscription: agentsSkipped,
    chitsLinked,
  });

  process.exit(0);
}

migrateChitSubscriptions().catch((err) => {
  console.error(err);
  process.exit(1);
});
