import { USER_ROLES } from '../../config/roles';
import { AgentReport } from '../agent-reports/agent-report.model';
import {
  AGENT_SUBSCRIPTION_STATUS,
  AgentSubscription,
} from '../agent-subscriptions/agent-subscription.model';
import { CHIT_STATUS, CHIT_TYPES, Chit } from '../chits/chit.model';
import { User } from '../users/user.model';

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type DashboardTrend = {
  value: string;
  isPositive: boolean;
};

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

function trendFromCounts(current: number, previous: number): DashboardTrend {
  if (previous === 0) {
    return {
      value: current > 0 ? '100%' : '0%',
      isPositive: current >= previous,
    };
  }
  const pct = ((current - previous) / previous) * 100;
  return {
    value: `${Math.abs(pct).toFixed(1)}%`,
    isPositive: pct >= 0,
  };
}

function lastSixMonthBuckets(now: Date) {
  const buckets: Array<{ year: number; month: number; label: string }> = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({
      year: d.getFullYear(),
      month: d.getMonth(),
      label: MONTH_LABELS[d.getMonth()],
    });
  }
  return buckets;
}

async function countUsersCreated(
  role: string,
  from: Date,
  to: Date
): Promise<number> {
  return User.countDocuments({
    role,
    createdAt: { $gte: from, $lt: to },
  });
}

async function countSubscribersCreated(
  role: string,
  from: Date,
  to: Date
): Promise<number> {
  const rows = await AgentSubscription.aggregate<{ count: number }>([
    {
      $match: {
        createdAt: { $gte: from, $lt: to },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'userId',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: '$user' },
    { $match: { 'user.role': role } },
    { $group: { _id: '$userId' } },
    { $count: 'count' },
  ]);
  return rows[0]?.count ?? 0;
}

async function countActiveSubscribers(role: string, now: Date): Promise<number> {
  const rows = await AgentSubscription.aggregate<{ count: number }>([
    {
      $match: {
        status: AGENT_SUBSCRIPTION_STATUS.ACTIVE,
        endsAt: { $gt: now },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'userId',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: '$user' },
    { $match: { 'user.role': role } },
    { $group: { _id: '$userId' } },
    { $count: 'count' },
  ]);
  return rows[0]?.count ?? 0;
}

async function monthlyUserCounts(role: string, now: Date) {
  const buckets = lastSixMonthBuckets(now);
  const from = new Date(buckets[0].year, buckets[0].month, 1);
  const rows = await User.aggregate<{
    _id: { year: number; month: number };
    count: number;
  }>([
    { $match: { role, createdAt: { $gte: from } } },
    {
      $group: {
        _id: {
          year: { $year: '$createdAt' },
          month: { $month: '$createdAt' },
        },
        count: { $sum: 1 },
      },
    },
  ]);
  const map = new Map(
    rows.map((row) => [`${row._id.year}-${row._id.month}`, row.count])
  );
  return buckets.map(
    (bucket) => map.get(`${bucket.year}-${bucket.month + 1}`) ?? 0
  );
}

async function countReportsByReporterRole() {
  const [memberReports, agentReports] = await Promise.all([
    Chit.aggregate<{ _id: string; count: number }>([
      {
        $match: {
          status: { $ne: CHIT_STATUS.DELETED },
          'members.reports.0': { $exists: true },
        },
      },
      { $unwind: '$members' },
      { $unwind: '$members.reports' },
      {
        $lookup: {
          from: User.collection.name,
          localField: 'members.reports.reportedBy',
          foreignField: '_id',
          as: 'reporter',
        },
      },
      {
        $group: {
          _id: {
            $ifNull: [{ $arrayElemAt: ['$reporter.role', 0] }, 'unknown'],
          },
          count: { $sum: 1 },
        },
      },
    ]),
    AgentReport.aggregate<{ _id: string; count: number }>([
      {
        $lookup: {
          from: User.collection.name,
          localField: 'reporterId',
          foreignField: '_id',
          as: 'reporter',
        },
      },
      {
        $group: {
          _id: {
            $ifNull: [{ $arrayElemAt: ['$reporter.role', 0] }, 'unknown'],
          },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const totals = { agent: 0, bidder: 0 };
  for (const row of [...memberReports, ...agentReports]) {
    if (row._id === USER_ROLES.AGENT || row._id === USER_ROLES.BRANCH_STORE) {
      totals.agent += row.count;
    } else if (row._id === USER_ROLES.BIDDER) {
      totals.bidder += row.count;
    }
  }
  return totals;
}

export class DashboardService {
  async overview() {
    const now = new Date();
    const today = startOfDay(now);
    const last7Start = addDays(today, -6);
    const prev7Start = addDays(last7Start, -7);
    const tomorrow = addDays(today, 1);

    const [
      agents,
      bidders,
      agentSubscribers,
      bidderSubscribers,
      agentsLast7,
      agentsPrev7,
      biddersLast7,
      biddersPrev7,
      agentSubsLast7,
      agentSubsPrev7,
      bidderSubsLast7,
      bidderSubsPrev7,
      monthlyAgents,
      monthlyBidders,
      reportsByRole,
      customChitRows,
    ] = await Promise.all([
      User.countDocuments({ role: USER_ROLES.AGENT }),
      User.countDocuments({ role: USER_ROLES.BIDDER }),
      countActiveSubscribers(USER_ROLES.AGENT, now),
      countActiveSubscribers(USER_ROLES.BIDDER, now),
      countUsersCreated(USER_ROLES.AGENT, last7Start, tomorrow),
      countUsersCreated(USER_ROLES.AGENT, prev7Start, last7Start),
      countUsersCreated(USER_ROLES.BIDDER, last7Start, tomorrow),
      countUsersCreated(USER_ROLES.BIDDER, prev7Start, last7Start),
      countSubscribersCreated(USER_ROLES.AGENT, last7Start, tomorrow),
      countSubscribersCreated(USER_ROLES.AGENT, prev7Start, last7Start),
      countSubscribersCreated(USER_ROLES.BIDDER, last7Start, tomorrow),
      countSubscribersCreated(USER_ROLES.BIDDER, prev7Start, last7Start),
      monthlyUserCounts(USER_ROLES.AGENT, now),
      monthlyUserCounts(USER_ROLES.BIDDER, now),
      countReportsByReporterRole(),
      Chit.aggregate<{ chitCount: number; bidderCount: number }>([
        {
          $match: {
            type: CHIT_TYPES.CUSTOM_CHIT,
            status: { $ne: CHIT_STATUS.DELETED },
          },
        },
        {
          $group: {
            _id: null,
            chitCount: { $sum: 1 },
            bidderCount: { $sum: { $size: '$members' } },
          },
        },
      ]),
    ]);

    return {
      users: {
        agents,
        bidders,
        agentSubscribers,
        bidderSubscribers,
      },
      trends: {
        agents: trendFromCounts(agentsLast7, agentsPrev7),
        bidders: trendFromCounts(biddersLast7, biddersPrev7),
        agentSubscribers: trendFromCounts(agentSubsLast7, agentSubsPrev7),
        bidderSubscribers: trendFromCounts(bidderSubsLast7, bidderSubsPrev7),
      },
      monthly: {
        labels: lastSixMonthBuckets(now).map((bucket) => bucket.label),
        agents: monthlyAgents,
        bidders: monthlyBidders,
      },
      reportsByRole,
      customChits: {
        count: customChitRows[0]?.chitCount ?? 0,
        bidderCount: customChitRows[0]?.bidderCount ?? 0,
      },
    };
  }
}

export const dashboardService = new DashboardService();
