import crypto from 'crypto';
import { Types } from 'mongoose';
import {
  fingerprintAadhaar,
  isValidAadhaar,
  isValidIndianPhone,
  normalizePhone,
} from '../../common/crypto';
import { formatUserDisplayId, parseDisplayIdSuffix } from '../../common/display-id';
import { badRequest, conflict, notFound } from '../../common/errors';
import { aadhaarRevealFields } from '../../common/sensitive-data';
import { env } from '../../config/env';
import {
  AGENT_DEFAULT,
  BIDDER_DEFAULT,
  USER_ROLES,
  USER_STATUS,
  UserRole,
} from '../../config/roles';
import { AgentBackup } from '../agent-backups/agent-backup.model';
import { AgentReport } from '../agent-reports/agent-report.model';
import { AgentSignupSession } from '../agent-signup/agent-signup.model';
import { AgentSubscription } from '../agent-subscriptions/agent-subscription.model';
import { SubscriptionPaymentOrder } from '../agent-subscriptions/subscription-payment.model';
import { AuctionRound } from '../auctions/auction.model';
import { RefreshSession } from '../auth/refresh-session.model';
import { tokenService } from '../auth/token.service';
import { BidderSignupSession } from '../bidder-signup/bidder-signup.model';
import { CalendarEvent } from '../calendar-events/calendar-event.model';
import { Chit, CHIT_STATUS } from '../chits/chit.model';
import { Installment } from '../installments/installment.model';
import { Invoice } from '../invoices/invoice.model';
import { operatorBidderService } from '../operator-bidders/operator-bidder.service';
import { OtpSession } from '../otp/otp.model';
import { PromotionPdf } from '../promotion-pdfs/promotion-pdf.model';
import { SensitiveDataAccessLog } from '../sensitive-data/access-log.model';
import { invalidateAccountStatus } from '../users/account-status-cache';
import { assertAadhaarFingerprintAvailable } from '../users/assert-aadhaar-unique';
import {
  IUserDocument,
  KYC_REVIEW_STATUS,
  User,
  VERIFICATION_METHODS,
} from '../users/user.model';
import {
  CreateDemoUserInput,
  ListDemoUsersQueryInput,
} from './super-admin.validation';

const DEFAULT_DEMO_ADDRESS = {
  street: '12, Demo Test Street',
  city: 'Hyderabad',
  state: 'Telangana',
  pincode: '500081',
  country: 'India',
} as const;

function randomDigits(length: number): string {
  let out = '';
  while (out.length < length) {
    out += crypto.randomInt(0, 10).toString();
  }
  return out;
}

async function generateUniqueDemoPhone(role: UserRole): Promise<string> {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    // 6000XXXXXX keeps demo numbers valid (^[6-9]\d{9}$) and visually distinct.
    const candidate = `6000${randomDigits(6)}`;
    const exists = await User.exists({ phone: candidate, role });
    if (!exists) return candidate;
  }
  throw conflict('Unable to generate a unique demo phone number. Try providing one.');
}

async function generateUniqueDemoAadhaar(role: UserRole): Promise<{
  aadhaarNumber: string;
  aadhaarFingerprint: string;
}> {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const candidate = `9999${randomDigits(8)}`;
    const fp = fingerprintAadhaar(candidate, env.JWT_SECRET);
    const exists = await User.exists({ aadhaarFingerprint: fp, role });
    if (!exists) {
      return { aadhaarNumber: candidate, aadhaarFingerprint: fp };
    }
  }
  throw conflict('Unable to generate a unique demo Aadhaar number. Try providing one.');
}

function formatDemoUserBase(user: IUserDocument) {
  const id = user._id.toString();
  return {
    id,
    displayId: formatUserDisplayId(id, user.role),
    name: user.name,
    companyName: user.companyName ?? null,
    phone: user.phone,
    countryCode: user.countryCode,
    role: user.role,
    permissions: user.permissions,
    status: user.status,
    isDemo: true,
    statusReason: user.statusReason ?? null,
    statusChangedAt: user.statusChangedAt ?? null,
    statusChangedBy: user.statusChangedBy?.toString() ?? null,
    createdBy: user.createdBy?.toString() ?? null,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt ?? null,
    aadhaarLast4: user.aadhaarLast4 ?? null,
    gender: user.gender ?? null,
    dateOfBirth: user.dateOfBirth ?? null,
    demoOtp: env.DEMO_OTP,
  };
}

async function loadAgentStats(
  agentIds: string[]
): Promise<Map<string, { chitCount: number; reportCount: number }>> {
  const map = new Map<string, { chitCount: number; reportCount: number }>();
  for (const id of agentIds) {
    map.set(id, { chitCount: 0, reportCount: 0 });
  }
  if (!agentIds.length) return map;

  const objectIds = agentIds.map((id) => new Types.ObjectId(id));
  const [chits, reportRows] = await Promise.all([
    Chit.find({
      agentId: { $in: objectIds },
      status: { $ne: CHIT_STATUS.DELETED },
    })
      .select('agentId')
      .lean(),
    AgentReport.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { agentId: { $in: objectIds } } },
      { $group: { _id: '$agentId', count: { $sum: 1 } } },
    ]),
  ]);

  for (const chit of chits) {
    const id = chit.agentId?.toString();
    if (!id) continue;
    const entry = map.get(id);
    if (entry) entry.chitCount += 1;
  }
  for (const row of reportRows) {
    const entry = map.get(row._id.toString());
    if (entry) entry.reportCount = row.count;
  }
  return map;
}

export class DemoUserService {
  async listDemoUsers(query: ListDemoUsersQueryInput = {}) {
    const roleFilter = query.role
      ? query.role
      : { $in: [USER_ROLES.AGENT, USER_ROLES.BIDDER] };

    const filter: Record<string, unknown> = {
      isDemo: true,
      role: roleFilter,
    };

    if (query.q?.trim()) {
      const q = query.q.trim();
      const digits = q.replace(/\D/g, '');
      const suffix = parseDisplayIdSuffix(q);
      const orClauses: Record<string, unknown>[] = [
        { name: { $regex: q, $options: 'i' } },
      ];
      if (digits) {
        orClauses.push({ phone: { $regex: digits, $options: 'i' } });
      }
      if (suffix) {
        orClauses.push({
          $expr: {
            $regexMatch: { input: { $toString: '$_id' }, regex: `${suffix}$` },
          },
        });
      }
      filter.$or = orClauses;
    }

    const users = await User.find(filter)
      .select('-aadhaarFingerprint -__v')
      .sort({ createdAt: -1 });

    const agentIds = users
      .filter((u) => u.role === USER_ROLES.AGENT)
      .map((u) => u._id.toString());
    const bidderIds = users
      .filter((u) => u.role === USER_ROLES.BIDDER)
      .map((u) => u._id.toString());
    const creatorIds = users
      .map((u) => u.createdBy?.toString())
      .filter((id): id is string => Boolean(id));

    const [agentStats, bidderStats, creators] = await Promise.all([
      loadAgentStats(agentIds),
      bidderIds.length
        ? operatorBidderService.getPlatformStatsForBidders(bidderIds)
        : Promise.resolve(new Map<string, { chitCount: number; reportCount: number }>()),
      creatorIds.length
        ? User.find({
            _id: { $in: [...new Set(creatorIds)].map((id) => new Types.ObjectId(id)) },
          })
            .select('name role')
            .lean()
        : Promise.resolve([]),
    ]);

    const creatorMap = new Map<string, { name: string; role: string }>();
    for (const c of creators) {
      creatorMap.set(c._id.toString(), { name: c.name, role: c.role });
    }

    return {
      demoOtp: env.DEMO_OTP,
      items: users.map((user) => {
        const id = user._id.toString();
        const stats =
          user.role === USER_ROLES.AGENT
            ? (agentStats.get(id) ?? { chitCount: 0, reportCount: 0 })
            : (bidderStats.get(id) ?? { chitCount: 0, reportCount: 0 });
        const createdBy = user.createdBy?.toString() ?? null;
        const creator = createdBy ? creatorMap.get(createdBy) : undefined;
        return {
          ...formatDemoUserBase(user),
          createdByName: creator?.name ?? null,
          createdByRole: creator?.role ?? null,
          agentName:
            user.role === USER_ROLES.BIDDER && creator?.role === USER_ROLES.AGENT
              ? creator.name
              : null,
          chitCount: stats.chitCount,
          reportCount: stats.reportCount,
        };
      }),
    };
  }

  async createDemoUser(createdById: string, input: CreateDemoUserInput) {
    const role: UserRole =
      input.role === 'agent' ? USER_ROLES.AGENT : USER_ROLES.BIDDER;
    const roleLabel = role === USER_ROLES.AGENT ? 'agent' : 'bidder';

    let phone: string;
    if (input.phone) {
      phone = normalizePhone(input.phone);
      if (!isValidIndianPhone(phone)) {
        throw badRequest('Enter a valid 10-digit Indian mobile number');
      }
      const existingPhone = await User.findOne({ phone, role })
        .select('_id')
        .lean();
      if (existingPhone) {
        throw conflict(
          `A user with role ${roleLabel === 'agent' ? 'Agent' : 'Bidder'} is already created with this phone number.`
        );
      }
    } else {
      phone = await generateUniqueDemoPhone(role);
    }

    let aadhaarNumber: string;
    let aadhaarFingerprint: string;
    if (input.aadhaarNumber) {
      if (!isValidAadhaar(input.aadhaarNumber)) {
        throw badRequest('Enter a valid 12-digit Aadhaar number');
      }
      aadhaarNumber = input.aadhaarNumber.replace(/\D/g, '');
      aadhaarFingerprint = fingerprintAadhaar(aadhaarNumber, env.JWT_SECRET);
      await assertAadhaarFingerprintAvailable(aadhaarFingerprint, role);
    } else {
      const generated = await generateUniqueDemoAadhaar(role);
      aadhaarNumber = generated.aadhaarNumber;
      aadhaarFingerprint = generated.aadhaarFingerprint;
    }

    let createdByObjectId = new Types.ObjectId(createdById);
    let assignedAgentName: string | null = null;

    if (role === USER_ROLES.BIDDER && input.agentId) {
      const agent = await User.findById(input.agentId)
        .select('name role')
        .lean();
      if (!agent || agent.role !== USER_ROLES.AGENT) {
        throw badRequest('Selected agent does not exist');
      }
      createdByObjectId = new Types.ObjectId(input.agentId);
      assignedAgentName = agent.name;
    }

    const mergedAddress = {
      street: input.address?.street?.trim() || DEFAULT_DEMO_ADDRESS.street,
      city: input.address?.city?.trim() || DEFAULT_DEMO_ADDRESS.city,
      state: input.address?.state?.trim() || DEFAULT_DEMO_ADDRESS.state,
      pincode: input.address?.pincode?.trim() || DEFAULT_DEMO_ADDRESS.pincode,
      country: input.address?.country?.trim() || DEFAULT_DEMO_ADDRESS.country,
    };

    const now = new Date();
    const user = await User.create({
      name: input.name.trim(),
      companyName:
        role === USER_ROLES.AGENT && input.companyName?.trim()
          ? input.companyName.trim()
          : null,
      countryCode: input.countryCode || '+91',
      phone,
      aadhaarFingerprint,
      ...aadhaarRevealFields(aadhaarNumber),
      role,
      permissions:
        role === USER_ROLES.AGENT ? [...AGENT_DEFAULT] : [...BIDDER_DEFAULT],
      status: USER_STATUS.ACTIVE,
      isDemo: true,
      createdBy: createdByObjectId,
      gender: 'Male',
      dateOfBirth: '15/08/1992',
      aadhaarAddress: mergedAddress,
      currentAddress: mergedAddress,
      aadhaarVerifiedAt: now,
      verificationMethod: VERIFICATION_METHODS.ADMIN_PROVISIONED,
      kycReviewStatus: KYC_REVIEW_STATUS.APPROVED,
      kycReviewedAt: now,
      kycReviewedBy: new Types.ObjectId(createdById),
    });

    return {
      user: {
        ...formatDemoUserBase(user),
        createdByName: assignedAgentName,
        createdByRole: assignedAgentName ? USER_ROLES.AGENT : USER_ROLES.SUPER_ADMIN,
        agentName: assignedAgentName,
        chitCount: 0,
        reportCount: 0,
      },
      credentials: {
        id: user._id.toString(),
        displayId: formatUserDisplayId(user._id.toString(), user.role),
        role: user.role,
        name: user.name,
        countryCode: user.countryCode,
        phone: user.phone,
        aadhaarNumber,
        otp: env.DEMO_OTP,
      },
    };
  }

  async deleteDemoUser(actorId: string, userId: string) {
    if (actorId === userId) {
      throw badRequest('You cannot delete your own account');
    }

    const user = await User.findById(userId);
    if (!user) {
      throw notFound('User not found');
    }

    if (
      !user.isDemo ||
      (user.role !== USER_ROLES.AGENT && user.role !== USER_ROLES.BIDDER)
    ) {
      throw badRequest('Only demo agent or bidder accounts can be deleted');
    }

    if (user.role === USER_ROLES.AGENT) {
      const agentChits = await Chit.find({ agentId: user._id })
        .select('_id members.bidderId')
        .lean();

      const memberIds = [
        ...new Set(
          agentChits.flatMap((chit) =>
            (chit.members ?? []).map((m) => m.bidderId.toString())
          )
        ),
      ];

      if (memberIds.length > 0) {
        const realBidder = await User.findOne({
          _id: { $in: memberIds.map((id) => new Types.ObjectId(id)) },
          isDemo: { $ne: true },
        })
          .select('name phone')
          .lean();

        if (realBidder) {
          throw conflict(
            `Cannot delete demo agent while real bidder "${realBidder.name}" (${realBidder.phone}) is enrolled in one of their chits. Remove real bidders from the chit first.`
          );
        }
      }

      await tokenService.revokeAllSessionsForUser(userId);
      invalidateAccountStatus(userId);

      const chitIds = agentChits.map((c) => c._id);
      if (chitIds.length > 0) {
        await Promise.all([
          AuctionRound.deleteMany({ chitId: { $in: chitIds } }),
          Installment.deleteMany({
            $or: [{ chitId: { $in: chitIds } }, { recordedBy: user._id }],
          }),
        ]);
        await Chit.deleteMany({ _id: { $in: chitIds } });
      } else {
        await Installment.deleteMany({ recordedBy: user._id });
      }

      await Promise.all([
        PromotionPdf.deleteMany({ agentId: user._id }),
        AgentBackup.deleteMany({ agentId: user._id }),
        CalendarEvent.deleteMany({
          $or: [{ ownerId: user._id }, { createdBy: user._id }],
        }),
        AgentReport.deleteMany({ agentId: user._id }),
        User.updateMany(
          { createdBy: user._id, role: USER_ROLES.BIDDER },
          { $set: { createdBy: null } }
        ),
      ]);
    } else {
      await tokenService.revokeAllSessionsForUser(userId);
      invalidateAccountStatus(userId);

      await Promise.all([
        Chit.updateMany(
          { 'members.bidderId': user._id },
          { $pull: { members: { bidderId: user._id } } }
        ),
        AuctionRound.updateMany(
          { 'bids.bidderId': user._id },
          { $pull: { bids: { bidderId: user._id } } }
        ),
        AuctionRound.updateMany(
          { winnerBidderId: user._id },
          { $set: { winnerBidderId: null, winningBidAmount: null } }
        ),
        Installment.deleteMany({ bidderId: user._id }),
        AgentReport.deleteMany({ reporterId: user._id }),
      ]);
    }

    await Promise.all([
      AgentSubscription.deleteMany({ userId: user._id }),
      SubscriptionPaymentOrder.deleteMany({ userId: user._id }),
      Invoice.deleteMany({ userId: user._id }),
      OtpSession.deleteMany({ userId: user._id }),
      RefreshSession.deleteMany({ userId: user._id }),
      BidderSignupSession.deleteMany({ completedUserId: user._id }),
      AgentSignupSession.deleteMany({ completedUserId: user._id }),
      SensitiveDataAccessLog.deleteMany({
        $or: [{ targetUserId: user._id }, { actorId: user._id }],
      }),
      User.updateMany(
        { 'nominees.userId': user._id },
        { $pull: { nominees: { userId: user._id } } }
      ),
    ]);

    await User.deleteOne({ _id: user._id, isDemo: true });

    return {
      deleted: true,
      id: userId,
      role: user.role,
      name: user.name,
    };
  }
}

export const demoUserService = new DemoUserService();
