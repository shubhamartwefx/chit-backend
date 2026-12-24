import { Types } from 'mongoose';
import {
  accessDenied,
  badRequest,
  conflict,
  notFound,
} from '../../common/errors';
import { USER_ROLES, USER_STATUS, type UserRole } from '../../config/roles';
import {
  NOTIFICATION_AUDIENCE_ROLES,
  USER_NOTIFICATION_KINDS,
} from '../notifications/notification.model';
import { notificationService } from '../notifications/notification.service';
import { User } from '../users/user.model';
import {
  NOMINEE_CHANGE_REQUEST_ROLES,
  NOMINEE_CHANGE_REQUEST_STATUSES,
  NomineeChangeRequest,
  type INomineeChangeRequestDocument,
  type NomineeChangeRequestRole,
} from './nominee-change-request.model';
import type {
  CreateNomineeChangeRequestInput,
  ListNomineeChangeRequestsQuery,
} from './nominee-change-request.validation';

const NOMINEE_ELIGIBLE_ROLES: UserRole[] = [
  USER_ROLES.AGENT,
  USER_ROLES.BIDDER,
  USER_ROLES.BRANCH_STORE,
];

type PersonSummary = {
  id: string;
  name: string | null;
  phone: string | null;
  role: string | null;
};

export type NomineeChangeRequestDto = {
  id: string;
  userId: string;
  role: NomineeChangeRequestRole;
  status: string;
  reason: string;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  requester: PersonSummary;
  currentNominee: PersonSummary;
  requestedNominee: PersonSummary;
};

function toPersonSummary(
  id: string,
  user?: { name?: string; phone?: string; role?: string } | null
): PersonSummary {
  return {
    id,
    name: user?.name ?? null,
    phone: user?.phone ?? null,
    role: user?.role ?? null,
  };
}

function isDuplicateKey(err: unknown): boolean {
  return (err as { code?: number }).code === 11000;
}

export class NomineeChangeRequestService {
  private async loadPeople(ids: string[]) {
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) {
      return new Map<string, { name: string; phone: string; role: string }>();
    }
    const users = await User.find({ _id: { $in: unique } })
      .select('name phone role')
      .lean();
    return new Map(
      users.map((user) => [
        user._id.toString(),
        { name: user.name, phone: user.phone, role: user.role },
      ])
    );
  }

  private async toDto(
    doc: INomineeChangeRequestDocument
  ): Promise<NomineeChangeRequestDto> {
    const people = await this.loadPeople([
      doc.userId.toString(),
      doc.currentNomineeUserId.toString(),
      doc.requestedNomineeUserId.toString(),
    ]);
    return this.toDtoWithPeople(doc, people);
  }

  private toDtoWithPeople(
    doc: INomineeChangeRequestDocument,
    people: Map<string, { name: string; phone: string; role: string }>
  ): NomineeChangeRequestDto {
    const userId = doc.userId.toString();
    const currentId = doc.currentNomineeUserId.toString();
    const requestedId = doc.requestedNomineeUserId.toString();
    return {
      id: doc._id.toString(),
      userId,
      role: doc.role,
      status: doc.status,
      reason: doc.reason,
      reviewNote: doc.reviewNote ?? null,
      createdAt: doc.createdAt.toISOString(),
      reviewedAt: doc.reviewedAt ? doc.reviewedAt.toISOString() : null,
      requester: toPersonSummary(userId, people.get(userId)),
      currentNominee: toPersonSummary(currentId, people.get(currentId)),
      requestedNominee: toPersonSummary(requestedId, people.get(requestedId)),
    };
  }

  private async assertEligibleNominee(userId: string, requesterId: string) {
    if (userId === requesterId) {
      throw badRequest('You cannot set yourself as a nominee');
    }
    const nominee = await User.findOne({
      _id: userId,
      status: USER_STATUS.ACTIVE,
      role: { $in: NOMINEE_ELIGIBLE_ROLES },
    }).select('_id');
    if (!nominee) {
      throw badRequest(
        'Nominee must be an active agent, bidder or branch user'
      );
    }
  }

  private async notifyRequester(
    userId: string,
    role: NomineeChangeRequestRole,
    title: string,
    message: string
  ) {
    try {
      await notificationService.createSystemNotification({
        userId,
        audienceRole:
          role === NOMINEE_CHANGE_REQUEST_ROLES.AGENT
            ? NOTIFICATION_AUDIENCE_ROLES.AGENT
            : NOTIFICATION_AUDIENCE_ROLES.BIDDER,
        title,
        message,
        kind: USER_NOTIFICATION_KINDS.NOMINEE_CHANGE,
      });
    } catch {
      // Decision is already saved; inbox delivery should not roll it back.
    }
  }

  async createForUser(userId: string, input: CreateNomineeChangeRequestInput) {
    const user = await User.findById(userId).select('role nominees status');
    if (!user) {
      throw notFound('User not found');
    }
    if (
      user.role !== USER_ROLES.AGENT &&
      user.role !== USER_ROLES.BIDDER
    ) {
      throw accessDenied(
        'Only agents and bidders can request a nominee change'
      );
    }

    const linkedIds = (user.nominees ?? []).map((link) =>
      link.userId.toString()
    );
    if (linkedIds.length === 0) {
      throw badRequest('Add a nominee before requesting a change');
    }
    if (!linkedIds.includes(input.currentNomineeUserId)) {
      throw badRequest('Current nominee is not linked to this account');
    }
    if (input.currentNomineeUserId === input.requestedNomineeUserId) {
      throw badRequest('Choose a different person as the new nominee');
    }
    if (linkedIds.includes(input.requestedNomineeUserId)) {
      throw badRequest('This user is already added as your nominee');
    }

    await this.assertEligibleNominee(input.requestedNomineeUserId, userId);

    const existingPending = await NomineeChangeRequest.findOne({
      userId: user._id,
      status: NOMINEE_CHANGE_REQUEST_STATUSES.PENDING,
    }).select('_id');
    if (existingPending) {
      throw conflict('A nominee change request is already pending');
    }

    try {
      const created = await NomineeChangeRequest.create({
        userId: user._id,
        role:
          user.role === USER_ROLES.AGENT
            ? NOMINEE_CHANGE_REQUEST_ROLES.AGENT
            : NOMINEE_CHANGE_REQUEST_ROLES.BIDDER,
        currentNomineeUserId: new Types.ObjectId(input.currentNomineeUserId),
        requestedNomineeUserId: new Types.ObjectId(
          input.requestedNomineeUserId
        ),
        reason: input.reason,
        status: NOMINEE_CHANGE_REQUEST_STATUSES.PENDING,
      });
      return this.toDto(created);
    } catch (err) {
      if (isDuplicateKey(err)) {
        throw conflict('A nominee change request is already pending');
      }
      throw err;
    }
  }

  async getLatestForUser(userId: string) {
    const latest = await NomineeChangeRequest.findOne({ userId }).sort({
      createdAt: -1,
    });
    if (!latest) {
      return { request: null };
    }
    return { request: await this.toDto(latest) };
  }

  async list(query: ListNomineeChangeRequestsQuery) {
    const filter: Record<string, unknown> = {};
    if (query.status) {
      filter.status = query.status;
    }
    if (query.role) {
      filter.role = query.role;
    }

    const q = (query.q || '').trim();
    if (q) {
      const digits = q.replace(/\D/g, '');
      const or: Record<string, unknown>[] = [
        { name: { $regex: q, $options: 'i' } },
      ];
      if (digits) {
        or.push({ phone: { $regex: digits } });
      }
      const matchedUsers = await User.find({ $or: or }).select('_id').limit(200);
      const matchedIds = matchedUsers.map((user) => user._id);
      filter.$or = [
        { userId: { $in: matchedIds } },
        { currentNomineeUserId: { $in: matchedIds } },
        { requestedNomineeUserId: { $in: matchedIds } },
      ];
    }

    const sort =
      query.status === NOMINEE_CHANGE_REQUEST_STATUSES.PENDING
        ? { createdAt: 1 as const }
        : { createdAt: -1 as const };

    const rows = await NomineeChangeRequest.find(filter)
      .sort(sort)
      .limit(200);

    const people = await this.loadPeople(
      rows.flatMap((row) => [
        row.userId.toString(),
        row.currentNomineeUserId.toString(),
        row.requestedNomineeUserId.toString(),
      ])
    );

    return {
      items: rows.map((row) => this.toDtoWithPeople(row, people)),
    };
  }

  async approve(requestId: string, reviewerId: string) {
    const request = await NomineeChangeRequest.findById(requestId);
    if (!request) {
      throw notFound('Nominee change request not found');
    }
    if (request.status !== NOMINEE_CHANGE_REQUEST_STATUSES.PENDING) {
      throw badRequest('Only pending nominee change requests can be approved');
    }

    const user = await User.findById(request.userId);
    if (!user) {
      throw notFound('Requester not found');
    }

    const currentId = request.currentNomineeUserId.toString();
    const requestedId = request.requestedNomineeUserId.toString();
    const linkedIds = (user.nominees ?? []).map((link) =>
      link.userId.toString()
    );

    if (!linkedIds.includes(currentId)) {
      throw badRequest(
        'The current nominee is no longer linked to this account'
      );
    }
    if (linkedIds.includes(requestedId)) {
      throw badRequest('The requested nominee is already linked');
    }

    await this.assertEligibleNominee(requestedId, user._id.toString());

    const now = new Date();
    user.nominees = (user.nominees ?? []).map((link) => {
      if (link.userId.toString() !== currentId) {
        return link;
      }
      return {
        userId: new Types.ObjectId(requestedId),
        linkedAt: now,
      };
    });
    await user.save();

    request.status = NOMINEE_CHANGE_REQUEST_STATUSES.APPROVED;
    request.reviewedBy = new Types.ObjectId(reviewerId);
    request.reviewedAt = now;
    request.reviewNote = null;
    await request.save();

    await this.notifyRequester(
      user._id.toString(),
      request.role,
      'Nominee change approved',
      'Your nominee change request was approved. The new nominee is now linked to your account.'
    );

    return this.toDto(request);
  }

  async reject(requestId: string, reviewerId: string, reviewNote: string) {
    const request = await NomineeChangeRequest.findById(requestId);
    if (!request) {
      throw notFound('Nominee change request not found');
    }
    if (request.status !== NOMINEE_CHANGE_REQUEST_STATUSES.PENDING) {
      throw badRequest('Only pending nominee change requests can be rejected');
    }

    request.status = NOMINEE_CHANGE_REQUEST_STATUSES.REJECTED;
    request.reviewedBy = new Types.ObjectId(reviewerId);
    request.reviewedAt = new Date();
    request.reviewNote = reviewNote;
    await request.save();

    await this.notifyRequester(
      request.userId.toString(),
      request.role,
      'Nominee change rejected',
      `Your nominee change request was rejected. Reason: ${reviewNote}`
    );

    return this.toDto(request);
  }
}

export const nomineeChangeRequestService = new NomineeChangeRequestService();
