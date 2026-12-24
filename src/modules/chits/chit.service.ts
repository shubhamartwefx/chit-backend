import { FilterQuery, Types } from 'mongoose';
import {
  formatAgentDisplayId,
  formatBidderDisplayId,
  formatChitDisplayId,
} from '../../common/display-id';
import {
  accessDenied,
  badRequest,
  notFound,
} from '../../common/errors';
import { USER_ROLES, USER_STATUS } from '../../config/constants';
import { JwtPayload } from '../../types/express';
import { User } from '../users/user.model';
import {
  BIDDER_REPORT_REASONS,
  CHIT_STATUS,
  Chit,
  ChitStatus,
  IChitDocument,
  IChitMember,
  IMemberReport,
  BidderReportReason,
} from './chit.model';
import {
  RUNAWAY_BLOCK_REASON,
  blockUserAccount,
} from '../users/account-block.service';
import {
  buildChitScopeFilter,
  buildScopedChitByIdFilter,
  ChitActor,
} from './chit.scope';
import {
  CreateChitInput,
  ListChitsQueryInput,
  MAX_TICKETS_PER_BIDDER,
  SummaryQueryInput,
  TransferChitMemberInput,
  UpdateChitInput,
} from './chit.validation';
import {
  Installment,
  INSTALLMENT_KIND,
  INSTALLMENT_STATUS,
} from '../installments/installment.model';
import { agentSubscriptionService } from '../agent-subscriptions/agent-subscription.service';
import {
  assertChitPlanActive,
  loadPlanLockMap,
  loadSubscriptionStateMap,
  planLockForChit,
  type PlanLockInfo,
} from './chit-plan-lock';

type MemberInput = { bidderId: string; numberOfTickets: number };

function findMemberReportIndex(
  reports: IMemberReport[],
  reportId: string
): number {
  const byOid = reports.findIndex(
    (r) => r._id && r._id.toString() === reportId
  );
  if (byOid >= 0) return byOid;

  const ts = Number(reportId);
  if (!Number.isNaN(ts) && reportId.trim() !== '') {
    return reports.findIndex(
      (r) => new Date(r.createdAt).getTime() === ts
    );
  }
  return -1;
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}

function generateChitCode(): string {
  const timePart = Date.now().toString().slice(-8);
  const randomPart = Math.floor(1000 + Math.random() * 9000).toString();
  return `${timePart}${randomPart}`;
}

async function createUniqueChitCode(maxAttempts = 8): Promise<string> {
  for (let i = 0; i < maxAttempts; i += 1) {
    const code = generateChitCode();
    const exists = await Chit.exists({ chitCode: code });
    if (!exists) {
      return code;
    }
  }
  throw badRequest('Unable to generate a unique chit code. Please retry.');
}

async function resolveOwnership(
  actor: JwtPayload,
  input: { agentId?: string; branchStoreId?: string }
): Promise<{
  agentId: Types.ObjectId | null;
  branchStoreId: Types.ObjectId | null;
}> {
  // Peer operator: agent owns chits as self; no branch linkage required.
  if (actor.role === USER_ROLES.AGENT) {
    return {
      agentId: new Types.ObjectId(actor.sub),
      branchStoreId: null,
    };
  }

  // Peer operator: branch owns chits as self; no subordinate agent required.
  if (actor.role === USER_ROLES.BRANCH_STORE) {
    return {
      agentId: null,
      branchStoreId: new Types.ObjectId(actor.sub),
    };
  }

  // Super admin must target exactly one operator.
  if (input.agentId && input.branchStoreId) {
    throw badRequest('Provide either agentId or branchStoreId, not both');
  }

  if (input.agentId) {
    const agentId = new Types.ObjectId(input.agentId);
    const agent = await User.findById(agentId)
      .select('role status')
      .lean();
    if (!agent || agent.role !== USER_ROLES.AGENT) {
      throw badRequest('agentId must reference an agent user');
    }
    if (agent.status !== USER_STATUS.ACTIVE) {
      throw badRequest('Agent must be active');
    }
    return { agentId, branchStoreId: null };
  }

  if (input.branchStoreId) {
    const branchStoreId = new Types.ObjectId(input.branchStoreId);
    const branch = await User.findById(branchStoreId)
      .select('role status')
      .lean();
    if (!branch || branch.role !== USER_ROLES.BRANCH_STORE) {
      throw badRequest('branchStoreId must reference a branch store user');
    }
    if (branch.status !== USER_STATUS.ACTIVE) {
      throw badRequest('Branch store must be active');
    }
    return { agentId: null, branchStoreId };
  }

  throw badRequest(
    'Super admin must provide agentId or branchStoreId as the chit owner'
  );
}

async function validateAndBuildMembers(
  members: MemberInput[] | undefined,
  maxBidders: number
): Promise<IChitMember[]> {
  if (!members || members.length === 0) {
    return [];
  }

  const bidderIds = members.map((m) => m.bidderId);
  const uniqueIds = new Set(bidderIds);
  if (uniqueIds.size !== bidderIds.length) {
    throw badRequest('Duplicate bidder IDs are not allowed in members');
  }

  if (members.length > maxBidders) {
    throw badRequest(
      `members length (${members.length}) exceeds maxBidders (${maxBidders})`
    );
  }

  for (const m of members) {
    if (m.numberOfTickets > MAX_TICKETS_PER_BIDDER) {
      throw badRequest(
        `numberOfTickets cannot exceed ${MAX_TICKETS_PER_BIDDER} per bidder`
      );
    }
  }

  const ticketSum = members.reduce((s, m) => s + m.numberOfTickets, 0);
  if (ticketSum > maxBidders) {
    throw badRequest(
      `Total tickets (${ticketSum}) exceed chit capacity (${maxBidders})`
    );
  }

  const objectIds = bidderIds.map((id) => new Types.ObjectId(id));
  const bidders = await User.find({
    _id: { $in: objectIds },
    role: USER_ROLES.BIDDER,
  })
    .select('_id status')
    .lean();

  if (bidders.length !== objectIds.length) {
    throw badRequest(
      'Every members.bidderId must reference an active bidder user'
    );
  }

  const blocked = bidders.filter((b) => b.status === USER_STATUS.BLOCKED);
  if (blocked.length > 0) {
    throw badRequest(
      blocked.length === 1
        ? 'This bidder is blocked and cannot be added to a chit'
        : 'One or more bidders are blocked and cannot be added to a chit'
    );
  }

  const inactive = bidders.filter((b) => b.status !== USER_STATUS.ACTIVE);
  if (inactive.length > 0) {
    throw badRequest(
      'Every members.bidderId must reference an active bidder user'
    );
  }

  const now = new Date();
  return members.map((m) => ({
    bidderId: new Types.ObjectId(m.bidderId),
    numberOfTickets: m.numberOfTickets,
    joinedAt: now,
  }));
}

function sumTickets(
  members: Array<{ numberOfTickets?: number }> | undefined
): number {
  if (!members?.length) return 0;
  return members.reduce((s, m) => s + (m.numberOfTickets ?? 1), 0);
}

function assertTicketCapacity(
  currentTickets: number,
  addingTickets: number,
  maxBidders: number
) {
  if (addingTickets > MAX_TICKETS_PER_BIDDER) {
    throw badRequest(
      `numberOfTickets cannot exceed ${MAX_TICKETS_PER_BIDDER} per bidder`
    );
  }
  if (currentTickets + addingTickets > maxBidders) {
    const remaining = Math.max(0, maxBidders - currentTickets);
    throw badRequest(
      remaining === 0
        ? `Chit ticket occupancy is full (${maxBidders}/${maxBidders}). No more enrollments can happen.`
        : `Not enough free tickets: ${remaining} remaining, requested ${addingTickets}`
    );
  }
}

interface PopulatedBidder {
  _id: Types.ObjectId;
  name?: string;
  phone?: string;
}

function toMemberDto(
  member: {
    bidderId: Types.ObjectId | PopulatedBidder;
    numberOfTickets: number;
    joinedAt: Date;
    reports?: IMemberReport[];
  },
  extras?: { paidMonths?: number; publicOnly?: boolean }
) {
  const publicOnly = extras?.publicOnly === true;
  const reports = Array.isArray(member.reports) ? member.reports : [];
  // Bidders may see report counts, but not report detail payloads.
  const latest =
    !publicOnly && reports.length > 0 ? reports[reports.length - 1] : null;
  const latestReport = latest
    ? {
        reason: latest.reason,
        note: latest.note ?? null,
        createdAt: latest.createdAt,
      }
    : null;
  const reportCount = reports.length;

  const bidder = member.bidderId;
  if (bidder && typeof bidder === 'object' && '_id' in bidder) {
    const populated = bidder as PopulatedBidder;
    const bidderId = populated._id.toString();
    return {
      bidderId,
      bidderDisplayId: formatBidderDisplayId(bidderId),
      name: populated.name ?? null,
      phone: populated.phone ?? null,
      numberOfTickets: member.numberOfTickets,
      joinedAt: member.joinedAt,
      paidMonths: extras?.paidMonths ?? 0,
      latestReport,
      reportCount,
    };
  }
  const bidderId = (bidder as Types.ObjectId).toString();
  return {
    bidderId,
    bidderDisplayId: formatBidderDisplayId(bidderId),
    name: null,
    phone: null,
    numberOfTickets: member.numberOfTickets,
    joinedAt: member.joinedAt,
    paidMonths: extras?.paidMonths ?? 0,
    latestReport,
    reportCount,
  };
}

function memberBidderIdString(
  bidderId: Types.ObjectId | PopulatedBidder
): string {
  if (bidderId && typeof bidderId === 'object' && '_id' in bidderId) {
    return (bidderId as PopulatedBidder)._id.toString();
  }
  return (bidderId as Types.ObjectId).toString();
}

/**
 * Bidder clients may see all enrolled members (name/phone only).
 * Report payloads stay operator-scoped via `publicOnly` on toMemberDto.
 */
function membersForActorResponse(
  members: IChitMember[],
  _actor?: ChitActor
): IChitMember[] {
  return members;
}

type AgentPublicInfo = {
  name: string | null;
  phone: string | null;
  companyName: string | null;
  status: string;
};

async function resolveAgentInfoById(
  agentIds: Array<string | null | undefined>
): Promise<Map<string, AgentPublicInfo>> {
  const unique = [
    ...new Set(
      agentIds.filter((id): id is string => typeof id === 'string' && !!id)
    ),
  ];
  if (unique.length === 0) return new Map();

  const users = await User.find({
    _id: { $in: unique.map((id) => new Types.ObjectId(id)) },
  })
    .select('name phone companyName status')
    .lean();

  const map = new Map<string, AgentPublicInfo>();
  for (const u of users) {
    map.set(u._id.toString(), {
      name: u.name ?? null,
      phone: u.phone ?? null,
      companyName: u.companyName ?? null,
      status: u.status ?? 'active',
    });
  }
  return map;
}

async function loadPaidMonthsByBidder(
  chitId: Types.ObjectId
): Promise<Map<string, number>> {
  const rows = await Installment.aggregate<{
    _id: Types.ObjectId;
    paidMonths: number;
  }>([
    {
      $match: {
        chitId,
        status: INSTALLMENT_STATUS.PAID,
        kind: INSTALLMENT_KIND.BIDDER_PAYMENT,
        bidderId: { $ne: null },
      },
    },
    {
      $group: {
        _id: '$bidderId',
        months: { $addToSet: '$monthNumber' },
      },
    },
    {
      $project: {
        paidMonths: { $size: '$months' },
      },
    },
  ]);

  const map = new Map<string, number>();
  for (const row of rows) {
    if (row._id) {
      map.set(row._id.toString(), row.paidMonths);
    }
  }
  return map;
}

function toChitDto(
  chit: IChitDocument | (IChitDocument & { members?: unknown }),
  options?: {
    includeMembers?: boolean;
    actor?: ChitActor;
    agentName?: string | null;
    agentPhone?: string | null;
    agentCompanyName?: string | null;
    agentStatus?: string | null;
    paidMonthsByBidder?: Map<string, number>;
    planLock?: PlanLockInfo;
  }
) {
  const completedMonths = chit.completedMonths ?? 0;
  const pendingMonths = Math.max(0, chit.totalMonths - completedMonths);
  const allMembers = Array.isArray(chit.members) ? chit.members : [];
  const visibleMembers = membersForActorResponse(allMembers, options?.actor);
  const agentId = chit.agentId ? chit.agentId.toString() : null;
  const ticketCount = sumTickets(allMembers);
  const ticketsRemaining = Math.max(0, chit.maxBidders - ticketCount);
  const agentBlocked = options?.agentStatus === 'blocked';
  const publicOnly = options?.actor?.role === USER_ROLES.BIDDER;

  const id = chit._id.toString();
  const base = {
    id,
    chitCode: chit.chitCode,
    chitDisplayId: formatChitDisplayId(chit.chitCode, id),
    type: chit.type,
    amountInLakhs: chit.amountInLakhs,
    govtBettingAmount: chit.govtBettingAmount,
    monthlyInstallment: chit.monthlyInstallment,
    maxBidders: chit.maxBidders,
    totalMonths: chit.totalMonths,
    govtBettingUnits: chit.govtBettingUnits,
    startDate: chit.startDate,
    endDate: chit.endDate,
    collectionDayOfMonth: chit.collectionDayOfMonth ?? null,
    collectionTime: chit.collectionTime ?? null,
    completedMonths,
    pendingMonths,
    // Unique enrolled members (matches agent "total bidders" headcount).
    bidderCount: allMembers.length,
    ticketCount,
    ticketsRemaining,
    isTicketFull: ticketCount >= chit.maxBidders,
    status: chit.status,
    isBlocked: Boolean(chit.isBlocked),
    blockReason: chit.blockReason ?? null,
    blockedAt: chit.blockedAt ?? null,
    // Read-only while the owning plan is expired; unlocks when a plan restores it.
    planLocked: options?.planLock?.locked ?? false,
    planExpiredOn: options?.planLock?.expiredOn
      ? options.planLock.expiredOn.toISOString()
      : null,
    agentId,
    agentDisplayId: agentId ? formatAgentDisplayId(agentId) : null,
    agentStatus: options?.agentStatus ?? null,
    // Redact PII when the agent is blocked by super-admin.
    agentName: agentBlocked ? null : (options?.agentName ?? null),
    agentPhone: agentBlocked ? null : (options?.agentPhone ?? null),
    agentCompanyName: agentBlocked
      ? null
      : (options?.agentCompanyName ?? null),
    branchStoreId: chit.branchStoreId
      ? chit.branchStoreId.toString()
      : null,
    createdBy: chit.createdBy?.toString?.() ?? String(chit.createdBy),
    createdAt: (chit as IChitDocument).createdAt,
    updatedAt: (chit as IChitDocument).updatedAt,
  };

  if (options?.includeMembers) {
    return {
      ...base,
      members: visibleMembers.map((m) => {
        const typed = m as {
          bidderId: Types.ObjectId | PopulatedBidder;
          numberOfTickets: number;
          joinedAt: Date;
          reports?: IMemberReport[];
        };
        const bidderKey = memberBidderIdString(typed.bidderId);
        return toMemberDto(typed, {
          paidMonths: options.paidMonthsByBidder?.get(bidderKey) ?? 0,
          publicOnly,
        });
      }),
    };
  }

  return base;
}

async function toEnrichedChitDto(
  chit: IChitDocument | (IChitDocument & { members?: unknown }),
  options?: { includeMembers?: boolean; actor?: ChitActor }
) {
  const agentId = chit.agentId ? chit.agentId.toString() : null;
  const agentInfo = await resolveAgentInfoById([agentId]);
  const agent = agentId ? agentInfo.get(agentId) : undefined;
  let paidMonthsByBidder: Map<string, number> | undefined;
  if (options?.includeMembers) {
    const rawId = chit._id;
    const chitObjectId =
      rawId instanceof Types.ObjectId
        ? rawId
        : new Types.ObjectId(String(rawId));
    paidMonthsByBidder = await loadPaidMonthsByBidder(chitObjectId);
  }
  const planLock = planLockForChit(
    chit,
    await loadSubscriptionStateMap([chit.subscriptionId])
  );
  return toChitDto(chit, {
    ...options,
    planLock,
    agentName: agent?.name ?? null,
    agentPhone: agent?.phone ?? null,
    agentCompanyName: agent?.companyName ?? null,
    agentStatus: agent?.status ?? null,
    paidMonthsByBidder,
  });
}

function assertOperatorFilterAllowed(
  actor: ChitActor,
  filters: { agentId?: string; branchStoreId?: string }
): void {
  if (!filters.agentId && !filters.branchStoreId) {
    return;
  }
  if (actor.role !== USER_ROLES.SUPER_ADMIN) {
    throw accessDenied(
      'Only super admin can filter by agentId or branchStoreId'
    );
  }
}

export class ChitService {
  async list(actor: JwtPayload, query: ListChitsQueryInput) {
    assertOperatorFilterAllowed(actor, {
      agentId: query.agentId,
      branchStoreId: query.branchStoreId,
    });

    const includeDeleted =
      query.includeDeleted === true && actor.role === USER_ROLES.SUPER_ADMIN;

    const filter: FilterQuery<IChitDocument> = {
      ...buildChitScopeFilter(actor, { includeDeleted }),
    };

    if (query.amountInLakhs !== undefined) {
      filter.amountInLakhs = query.amountInLakhs;
    }

    if (query.type) {
      filter.type = query.type;
    }

    if (query.isBlocked !== undefined) {
      filter.isBlocked = query.isBlocked ? true : { $ne: true };
    }

    if (query.status) {
      if (
        query.status === CHIT_STATUS.DELETED &&
        actor.role !== USER_ROLES.SUPER_ADMIN
      ) {
        throw accessDenied('Only super admin can list deleted chits');
      }
      filter.status = query.status;
    }

    if (query.agentId) {
      filter.agentId = new Types.ObjectId(query.agentId);
    }

    if (query.branchStoreId) {
      filter.branchStoreId = new Types.ObjectId(query.branchStoreId);
    }

    if (query.q) {
      filter.chitCode = { $regex: query.q.trim(), $options: 'i' };
    }

    const page = query.page;
    const limit = query.limit;
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      Chit.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Chit.countDocuments(filter),
    ]);

    const agentInfo = await resolveAgentInfoById(
      items.map((doc) => (doc.agentId ? doc.agentId.toString() : null))
    );

    const lockMap = await loadPlanLockMap(items);

    return {
      items: items.map((doc) => {
        const agentId = doc.agentId ? doc.agentId.toString() : null;
        const agent = agentId ? agentInfo.get(agentId) : undefined;
        return toChitDto(doc as unknown as IChitDocument, {
          includeMembers: false,
          actor,
          planLock: lockMap.get(doc._id.toString()),
          agentName: agent?.name ?? null,
          agentPhone: agent?.phone ?? null,
          agentStatus: agent?.status ?? null,
        });
      }),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 0,
      },
    };
  }

  async summary(actor: JwtPayload, query: SummaryQueryInput) {
    assertOperatorFilterAllowed(actor, {
      agentId: query.agentId,
      branchStoreId: query.branchStoreId,
    });

    const includeDeleted =
      query.includeDeleted === true && actor.role === USER_ROLES.SUPER_ADMIN;

    const match: FilterQuery<IChitDocument> = {
      ...buildChitScopeFilter(actor, { includeDeleted }),
    };

    if (query.agentId) {
      match.agentId = new Types.ObjectId(query.agentId);
    }

    if (query.branchStoreId) {
      match.branchStoreId = new Types.ObjectId(query.branchStoreId);
    }

    const [rows, typeRows] = await Promise.all([
      Chit.aggregate<{
        _id: number;
        chitCount: number;
        bidderCount: number;
      }>([
        { $match: match },
        {
          $group: {
            _id: '$amountInLakhs',
            chitCount: { $sum: 1 },
            bidderCount: { $sum: { $size: '$members' } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Chit.aggregate<{
        _id: string;
        chitCount: number;
        bidderCount: number;
      }>([
        { $match: match },
        {
          $group: {
            _id: '$type',
            chitCount: { $sum: 1 },
            bidderCount: { $sum: { $size: '$members' } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    return {
      tiers: rows.map((row) => ({
        amountInLakhs: row._id,
        chitCount: row.chitCount,
        bidderCount: row.bidderCount,
      })),
      types: typeRows.map((row) => ({
        type: row._id,
        chitCount: row.chitCount,
        bidderCount: row.bidderCount,
      })),
    };
  }

  async getById(actor: JwtPayload, id: string) {
    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, id))
      .populate('members.bidderId', 'name phone')
      .lean();

    if (!chit) {
      throw notFound('Chit not found');
    }

    return toEnrichedChitDto(chit as unknown as IChitDocument, {
      includeMembers: true,
      actor,
    });
  }

  async create(actor: JwtPayload, input: CreateChitInput) {
    const { agentId, branchStoreId } = await resolveOwnership(actor, {
      agentId: input.agentId,
      branchStoreId: input.branchStoreId,
    });

    let subscriptionId: Types.ObjectId | null = null;
    if (agentId && actor.role === USER_ROLES.AGENT) {
      ({ subscriptionId } = await agentSubscriptionService.assertCanCreateChit(
        agentId.toString()
      ));
    }

    const maxBidders = input.maxBidders;
    const members = await validateAndBuildMembers(input.members, maxBidders);

    const completedMonths = input.completedMonths ?? 0;
    if (completedMonths > input.totalMonths) {
      throw badRequest('completedMonths cannot exceed totalMonths');
    }

    const startDate = input.startDate;
    const endDate = addMonths(startDate, input.totalMonths);
    const chitCode = await createUniqueChitCode();

    const status: ChitStatus = input.status ?? CHIT_STATUS.ACTIVE;

    const created = await Chit.create({
      chitCode,
      type: input.type,
      amountInLakhs: input.amountInLakhs,
      govtBettingAmount: input.govtBettingAmount,
      monthlyInstallment: input.monthlyInstallment,
      maxBidders,
      totalMonths: input.totalMonths,
      govtBettingUnits: input.govtBettingUnits,
      startDate,
      endDate,
      collectionDayOfMonth: input.collectionDayOfMonth ?? null,
      collectionTime: input.collectionTime ?? null,
      completedMonths,
      status,
      agentId,
      subscriptionId,
      branchStoreId,
      members,
      createdBy: new Types.ObjectId(actor.sub),
    });

    const populated = await Chit.findById(created._id)
      .populate('members.bidderId', 'name phone')
      .lean();

    return toEnrichedChitDto(
      (populated ?? created) as unknown as IChitDocument,
      { includeMembers: true, actor }
    );
  }

  async update(actor: JwtPayload, id: string, input: UpdateChitInput) {
    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, id));
    if (!chit) {
      throw notFound('Chit not found');
    }
    await assertChitPlanActive(chit, actor);

    if (input.type !== undefined) chit.type = input.type;
    if (input.amountInLakhs !== undefined) {
      chit.amountInLakhs = input.amountInLakhs;
    }
    if (input.govtBettingAmount !== undefined) {
      chit.govtBettingAmount = input.govtBettingAmount;
    }
    if (input.monthlyInstallment !== undefined) {
      chit.monthlyInstallment = input.monthlyInstallment;
    }
    if (input.govtBettingUnits !== undefined) {
      chit.govtBettingUnits = input.govtBettingUnits;
    }
    if (input.status !== undefined) chit.status = input.status;

    if (input.maxBidders !== undefined) {
      chit.maxBidders = input.maxBidders;
    }

    if (input.totalMonths !== undefined) {
      chit.totalMonths = input.totalMonths;
    }

    if (input.startDate !== undefined) {
      chit.startDate = input.startDate;
    }

    if (input.collectionDayOfMonth !== undefined) {
      chit.collectionDayOfMonth = input.collectionDayOfMonth;
    }
    if (input.collectionTime !== undefined) {
      chit.collectionTime = input.collectionTime;
    }

    if (input.completedMonths !== undefined) {
      chit.completedMonths = input.completedMonths;
    }

    if (chit.completedMonths > chit.totalMonths) {
      throw badRequest('completedMonths cannot exceed totalMonths');
    }

    if (
      input.startDate !== undefined ||
      input.totalMonths !== undefined
    ) {
      chit.endDate = addMonths(chit.startDate, chit.totalMonths);
    }

    if (input.members !== undefined) {
      chit.members = await validateAndBuildMembers(
        input.members,
        chit.maxBidders
      );
    } else if (chit.members.length > chit.maxBidders) {
      throw badRequest(
        `Current members (${chit.members.length}) exceed maxBidders (${chit.maxBidders}). Reduce members or raise maxBidders.`
      );
    }

    await chit.save();

    const populated = await Chit.findById(chit._id)
      .populate('members.bidderId', 'name phone')
      .lean();

    return toEnrichedChitDto(
      (populated ?? chit) as unknown as IChitDocument,
      { includeMembers: true, actor }
    );
  }

  async softDelete(actor: JwtPayload, id: string) {
    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, id));
    if (!chit) {
      throw notFound('Chit not found');
    }
    await assertChitPlanActive(chit, actor);

    if (chit.isBlocked && actor.role !== USER_ROLES.SUPER_ADMIN) {
      throw badRequest('Blocked chits cannot be deleted');
    }

    chit.status = CHIT_STATUS.DELETED;
    await chit.save();

    return {
      id: chit._id.toString(),
      chitCode: chit.chitCode,
      status: chit.status,
    };
  }

  async blockChit(actor: JwtPayload, id: string, reason: string) {
    if (actor.role !== USER_ROLES.SUPER_ADMIN) {
      throw accessDenied('Only super admin can block a chit');
    }
    const chit = await Chit.findOne(
      buildScopedChitByIdFilter(actor, id, { includeDeleted: true })
    );
    if (!chit || chit.status === CHIT_STATUS.DELETED) {
      throw notFound('Chit not found');
    }
    if (chit.isBlocked) {
      throw badRequest('Chit is already blocked');
    }
    chit.isBlocked = true;
    chit.blockReason = reason.trim();
    chit.blockedAt = new Date();
    chit.blockedBy = new Types.ObjectId(actor.sub);
    await chit.save();
    return toEnrichedChitDto(chit, { includeMembers: false, actor });
  }

  async unblockChit(actor: JwtPayload, id: string, reason: string) {
    if (actor.role !== USER_ROLES.SUPER_ADMIN) {
      throw accessDenied('Only super admin can unblock a chit');
    }
    const chit = await Chit.findOne(
      buildScopedChitByIdFilter(actor, id, { includeDeleted: true })
    );
    if (!chit || chit.status === CHIT_STATUS.DELETED) {
      throw notFound('Chit not found');
    }
    if (!chit.isBlocked) {
      throw badRequest('Chit is not blocked');
    }
    chit.isBlocked = false;
    chit.blockReason = reason.trim();
    chit.blockedAt = null;
    chit.blockedBy = null;
    await chit.save();
    return toEnrichedChitDto(chit, { includeMembers: false, actor });
  }

  async addMember(
    actor: JwtPayload,
    chitId: string,
    input: { bidderId: string; numberOfTickets: number }
  ) {
    if (actor.role === USER_ROLES.AGENT) {
      await agentSubscriptionService.assertHasActivePlan(actor.sub);
    }

    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, chitId));
    if (!chit) {
      throw notFound('Chit not found');
    }
    await assertChitPlanActive(chit, actor);

    const exists = chit.members.some(
      (m) => m.bidderId.toString() === input.bidderId
    );
    if (exists) {
      throw badRequest('Bidder is already a member of this chit');
    }

    if (chit.members.length >= chit.maxBidders) {
      throw badRequest(
        `Cannot add member: chit already has maxBidders (${chit.maxBidders})`
      );
    }

    assertTicketCapacity(
      sumTickets(chit.members),
      input.numberOfTickets,
      chit.maxBidders
    );

    const built = await validateAndBuildMembers([input], chit.maxBidders);
    chit.members.push(built[0]);
    await chit.save();

    const populated = await Chit.findById(chit._id)
      .populate('members.bidderId', 'name phone')
      .lean();

    return toEnrichedChitDto(
      (populated ?? chit) as unknown as IChitDocument,
      { includeMembers: true, actor }
    );
  }

  async updateMember(
    actor: JwtPayload,
    chitId: string,
    bidderId: string,
    input: { numberOfTickets: number }
  ) {
    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, chitId));
    if (!chit) {
      throw notFound('Chit not found');
    }
    await assertChitPlanActive(chit, actor);

    const member = chit.members.find((m) => m.bidderId.toString() === bidderId);
    if (!member) {
      throw notFound('Member not found on this chit');
    }

    const othersTickets = sumTickets(
      chit.members.filter((m) => m.bidderId.toString() !== bidderId)
    );
    assertTicketCapacity(othersTickets, input.numberOfTickets, chit.maxBidders);

    member.numberOfTickets = input.numberOfTickets;
    await chit.save();

    const populated = await Chit.findById(chit._id)
      .populate('members.bidderId', 'name phone')
      .lean();

    return toEnrichedChitDto(
      (populated ?? chit) as unknown as IChitDocument,
      { includeMembers: true, actor }
    );
  }

  async removeMember(actor: JwtPayload, chitId: string, bidderId: string) {
    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, chitId));
    if (!chit) {
      throw notFound('Chit not found');
    }
    await assertChitPlanActive(chit, actor);

    const before = chit.members.length;
    chit.members = chit.members.filter(
      (m) => m.bidderId.toString() !== bidderId
    );
    if (chit.members.length === before) {
      throw notFound('Member not found on this chit');
    }

    await chit.save();

    const populated = await Chit.findById(chit._id)
      .populate('members.bidderId', 'name phone')
      .lean();

    return toEnrichedChitDto(
      (populated ?? chit) as unknown as IChitDocument,
      { includeMembers: true, actor }
    );
  }

  async transferMember(
    actor: JwtPayload,
    chitId: string,
    fromBidderId: string,
    input: TransferChitMemberInput
  ) {
    if (input.toBidderId === fromBidderId) {
      throw badRequest('Cannot transfer tickets to the same bidder');
    }

    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, chitId));
    if (!chit) {
      throw notFound('Chit not found');
    }
    await assertChitPlanActive(chit, actor);

    const source = chit.members.find(
      (m) => m.bidderId.toString() === fromBidderId
    );
    if (!source) {
      throw notFound('Member not found on this chit');
    }

    const sourceTickets = source.numberOfTickets ?? 1;
    if (input.numberOfTickets > sourceTickets) {
      throw badRequest(
        `Bidder holds only ${sourceTickets} ticket(s) on this chit`
      );
    }

    const removeSource = sourceTickets === input.numberOfTickets;
    const target = chit.members.find(
      (m) => m.bidderId.toString() === input.toBidderId
    );

    if (target) {
      const nextTickets = (target.numberOfTickets ?? 1) + input.numberOfTickets;
      if (nextTickets > MAX_TICKETS_PER_BIDDER) {
        throw badRequest(
          `numberOfTickets cannot exceed ${MAX_TICKETS_PER_BIDDER} per bidder`
        );
      }
      target.numberOfTickets = nextTickets;
    } else {
      const membersAfter = chit.members.length + 1 - (removeSource ? 1 : 0);
      if (membersAfter > chit.maxBidders) {
        throw badRequest(
          `Cannot add member: chit already has maxBidders (${chit.maxBidders})`
        );
      }
      const built = await validateAndBuildMembers(
        [{ bidderId: input.toBidderId, numberOfTickets: input.numberOfTickets }],
        chit.maxBidders
      );
      chit.members.push(built[0]);
    }

    if (removeSource) {
      chit.members = chit.members.filter(
        (m) => m.bidderId.toString() !== fromBidderId
      );
    } else {
      source.numberOfTickets = sourceTickets - input.numberOfTickets;
    }

    await chit.save();

    const populated = await Chit.findById(chit._id)
      .populate('members.bidderId', 'name phone')
      .lean();

    return toEnrichedChitDto(
      (populated ?? chit) as unknown as IChitDocument,
      { includeMembers: true, actor }
    );
  }

  private async maybeAutoBlockRunawayBidder(
    actor: JwtPayload,
    bidderId: string,
    reason: BidderReportReason
  ): Promise<boolean> {
    if (reason !== BIDDER_REPORT_REASONS.AMOUNT_TAKE_AND_RUNAWAY) {
      return false;
    }
    const result = await blockUserAccount({
      userId: bidderId,
      actorId: actor.sub,
      reason: RUNAWAY_BLOCK_REASON,
    });
    return result.blocked;
  }

  async reportMember(
    actor: JwtPayload,
    chitId: string,
    bidderId: string,
    input: { reason: BidderReportReason; note?: string }
  ) {
    if (actor.role === USER_ROLES.AGENT) {
      await agentSubscriptionService.assertHasActivePlan(actor.sub);
    }

    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, chitId));
    if (!chit) {
      throw notFound('Chit not found');
    }
    await assertChitPlanActive(chit, actor);

    const member = chit.members.find((m) => m.bidderId.toString() === bidderId);
    if (!member) {
      throw notFound('Member not found on this chit');
    }

    if (!Array.isArray(member.reports)) {
      member.reports = [];
    }

    member.reports.push({
      reason: input.reason,
      note: input.note?.trim() ? input.note.trim() : null,
      reportedBy: new Types.ObjectId(actor.sub),
      createdAt: new Date(),
    });

    await chit.save();

    const bidderBlocked = await this.maybeAutoBlockRunawayBidder(
      actor,
      bidderId,
      input.reason
    );

    const populated = await Chit.findById(chit._id)
      .populate('members.bidderId', 'name phone')
      .lean();

    return {
      ...toEnrichedChitDto(
        (populated ?? chit) as unknown as IChitDocument,
        { includeMembers: true, actor }
      ),
      bidderBlocked,
    };
  }

  async updateMemberReport(
    actor: JwtPayload,
    chitId: string,
    bidderId: string,
    reportId: string,
    input: { reason: BidderReportReason; note?: string }
  ) {
    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, chitId));
    if (!chit) throw notFound('Chit not found');
    await assertChitPlanActive(chit, actor);

    const member = chit.members.find((m) => m.bidderId.toString() === bidderId);
    if (!member) throw notFound('Member not found on this chit');
    if (!Array.isArray(member.reports) || member.reports.length === 0) {
      throw notFound('Report not found');
    }

    const index = findMemberReportIndex(member.reports, reportId);
    if (index < 0) throw notFound('Report not found');

    member.reports[index].reason = input.reason;
    member.reports[index].note = input.note?.trim()
      ? input.note.trim()
      : null;
    chit.markModified('members');
    await chit.save();

    const bidderBlocked = await this.maybeAutoBlockRunawayBidder(
      actor,
      bidderId,
      input.reason
    );

    const populated = await Chit.findById(chit._id)
      .populate('members.bidderId', 'name phone')
      .lean();

    return {
      ...toEnrichedChitDto(
        (populated ?? chit) as unknown as IChitDocument,
        { includeMembers: true, actor }
      ),
      bidderBlocked,
    };
  }

  async deleteMemberReport(
    actor: JwtPayload,
    chitId: string,
    bidderId: string,
    reportId: string
  ) {
    const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, chitId));
    if (!chit) throw notFound('Chit not found');
    await assertChitPlanActive(chit, actor);

    const member = chit.members.find((m) => m.bidderId.toString() === bidderId);
    if (!member) throw notFound('Member not found on this chit');
    if (!Array.isArray(member.reports) || member.reports.length === 0) {
      throw notFound('Report not found');
    }

    const index = findMemberReportIndex(member.reports, reportId);
    if (index < 0) throw notFound('Report not found');

    member.reports.splice(index, 1);
    chit.markModified('members');
    await chit.save();

    return {
      chitId: chit._id.toString(),
      bidderId,
      reportId,
      deleted: true,
    };
  }

  /**
   * Bidder self-join is disabled — agents must enroll bidders.
   * Route kept so clients receive a clear 403 instead of 404.
   */
  async joinAsBidder(
    _actor: JwtPayload,
    _chitId: string,
    _input: { numberOfTickets?: number }
  ) {
    throw accessDenied(
      'Bidders cannot self-join; an agent must add you to a chit'
    );
  }
}

export const chitService = new ChitService();
