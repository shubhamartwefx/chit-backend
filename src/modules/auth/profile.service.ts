import { Types } from 'mongoose';
import {
  fingerprintAadhaar,
  isValidAadhaar,
  isValidIndianPhone,
  normalizeAadhaar,
  normalizePhone,
} from '../../common/crypto';
import { formatUserDisplayId } from '../../common/display-id';
import { badRequest, unauthorized } from '../../common/errors';
import { env } from '../../config/env';
import {
  ROLE_DASHBOARD_PATH,
  toClientRole,
  USER_ROLES,
  USER_STATUS,
  type UserRole,
} from '../../config/roles';
import { resolveSuperAdminTier } from '../../config/rbac';
import { normalizePreferences } from '../user-preferences/user-preferences.service';
import { photoFromOfflineXmlKey } from '../offline-signup/offline-signup.helpers';
import { User } from '../users/user.model';
import type { UpdateProfileInput } from './auth.validation';

export type NomineeSummary = {
  id: string;
  displayId: string;
  name: string;
  phone: string;
  countryCode: string;
  aadhaarLast4: string | null;
  role: string;
};

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

/** Roles that may be linked as a nominee (super admin is excluded). */
const NOMINEE_ELIGIBLE_ROLES: UserRole[] = [
  USER_ROLES.AGENT,
  USER_ROLES.BIDDER,
  USER_ROLES.BRANCH_STORE,
];

function toNomineeSummary(user: {
  _id: { toString(): string };
  name: string;
  phone: string;
  countryCode: string;
  aadhaarLast4?: string | null;
  role: string;
}): NomineeSummary {
  const id = user._id.toString();
  return {
    id,
    displayId: formatUserDisplayId(id, user.role),
    name: user.name,
    phone: user.phone,
    countryCode: user.countryCode,
    aadhaarLast4: user.aadhaarLast4 ?? null,
    role: toClientRole(user.role as UserRole),
  };
}

export class ProfileService {
  /** Nominee must be an active agent, bidder or branch user (not super admin). */
  private async assertEligibleNomineeRoles(userIds: string[]) {
    const eligible = await User.find({
      _id: { $in: userIds },
      status: USER_STATUS.ACTIVE,
      role: { $in: NOMINEE_ELIGIBLE_ROLES },
    }).select('_id');
    if (eligible.length !== userIds.length) {
      throw badRequest(
        'Nominee must be an active agent, bidder or branch user'
      );
    }
  }

  private async resolveNominees(user: {
    nominees?: Array<{ userId: Types.ObjectId }>;
  }): Promise<NomineeSummary[]> {
    const links = user.nominees ?? [];
    if (!links.length) return [];

    const ids = links.map((link) => link.userId);
    const found = await User.find({
      _id: { $in: ids },
      status: USER_STATUS.ACTIVE,
    })
      .select('name phone countryCode aadhaarLast4 role')
      .lean();

    const byId = new Map(found.map((u) => [u._id.toString(), u]));
    const summaries: NomineeSummary[] = [];
    for (const link of links) {
      const nominee = byId.get(link.userId.toString());
      if (nominee) summaries.push(toNomineeSummary(nominee));
    }
    return summaries;
  }

  async formatProfile(userId: string) {
    const user = await User.findById(userId)
      .select(
        [
          'name',
          'companyName',
          'phone',
          'phone2',
          'countryCode',
          'role',
          'permissions',
          'status',
          'isDemo',
          'statusReason',
          'lastLoginAt',
          'totpEnabled',
          'screenLockEnabled',
          'biometricEnabled',
          'gender',
          'dateOfBirth',
          'aadhaarLast4',
          'aadhaarAddress',
          'currentAddress',
          'verificationMethod',
          'kycReviewStatus',
          'kycRejectReason',
          'aadhaarXmlKey',
          'nominees',
          'preferences',
        ].join(' ')
      )
      .lean();
    if (!user) {
      throw unauthorized('User not found');
    }

    const nominees = await this.resolveNominees(user);
    const verificationMethod =
      (user as { verificationMethod?: string | null }).verificationMethod ?? null;
    const kycReviewStatus =
      (user as { kycReviewStatus?: string | null }).kycReviewStatus ?? null;
    const kycRejectReason =
      (user as { kycRejectReason?: string | null }).kycRejectReason ?? null;
    const signupPaymentDone =
      verificationMethod === 'offline' &&
      (kycReviewStatus === 'pending' ||
        kycReviewStatus === 'rejected' ||
        kycReviewStatus === 'approved');

    const xmlKey =
      (user as { aadhaarXmlKey?: string | null }).aadhaarXmlKey ?? null;
    // Display-only KYC photo; never persist or log the base64 payload.
    const photoBase64 = xmlKey ? await photoFromOfflineXmlKey(xmlKey) : null;

    const id = user._id.toString();
    return {
      id,
      displayId: formatUserDisplayId(id, user.role),
      name: user.name,
      companyName: user.companyName ?? null,
      phone: user.phone,
      phone2: user.phone2 ?? null,
      countryCode: user.countryCode,
      role: toClientRole(user.role),
      permissions: user.permissions,
      internalRole: user.role,
      status: user.status,
      isDemo: Boolean(user.isDemo),
      statusReason: user.statusReason ?? null,
      lastLoginAt: user.lastLoginAt,
      totpEnabled: Boolean(user.totpEnabled),
      screenLockEnabled: Boolean(user.screenLockEnabled),
      biometricEnabled: Boolean(user.biometricEnabled),
      gender: user.gender ?? null,
      dateOfBirth: user.dateOfBirth ?? null,
      aadhaarLast4: user.aadhaarLast4 ?? null,
      aadhaarAddress: user.aadhaarAddress ?? null,
      currentAddress: user.currentAddress ?? null,
      verificationMethod,
      kycReviewStatus,
      kycRejectReason,
      photoBase64,
      signupPaymentDone,
      nominees,
      preferences: normalizePreferences(user.preferences),
      redirectTo:
        verificationMethod === 'offline' && kycReviewStatus === 'rejected'
          ? `/auth/kyc-resubmit?role=${toClientRole(user.role)}`
          : ROLE_DASHBOARD_PATH[user.role],
      ...(user.role === USER_ROLES.SUPER_ADMIN
        ? { tier: resolveSuperAdminTier(user.permissions) }
        : {}),
    };
  }

  async updateProfile(userId: string, input: UpdateProfileInput) {
    const user = await User.findById(userId);
    if (!user) {
      throw unauthorized('User not found');
    }

    if (input.phone2 !== undefined) {
      const raw = (input.phone2 ?? '').trim();
      if (!raw) {
        user.phone2 = null;
      } else {
        const phone2 = normalizePhone(raw);
        if (!isValidIndianPhone(phone2)) {
          throw badRequest('Enter a valid 10-digit Indian mobile number for phone2');
        }
        user.phone2 = phone2;
      }
    }

    if (input.companyName !== undefined) {
      const raw = (input.companyName ?? '').trim();
      user.companyName = raw.length > 0 ? raw : null;
    }

    if (input.currentAddress !== undefined) {
      user.currentAddress = input.currentAddress
        ? {
            street: input.currentAddress.street.trim(),
            city: input.currentAddress.city.trim(),
            state: input.currentAddress.state.trim(),
            pincode: input.currentAddress.pincode.trim(),
            country: (input.currentAddress.country ?? 'India').trim(),
          }
        : null;
    }

    if (input.nomineeUserIds !== undefined) {
      const uniqueIds = [...new Set(input.nomineeUserIds)];
      if (uniqueIds.length === 0) {
        throw badRequest('At least one nominee is required');
      }
      if (uniqueIds.length > 2) {
        throw badRequest('You can link at most 2 nominees');
      }
      if (uniqueIds.includes(userId)) {
        throw badRequest('You cannot set yourself as a nominee');
      }

      const existingLinks = user.nominees ?? [];
      const existingIds = existingLinks.map((link) => link.userId.toString());
      const existingIdSet = new Set(existingIds);
      const missingExisting = existingIds.filter((id) => !uniqueIds.includes(id));
      if (missingExisting.length > 0) {
        throw badRequest('Nominees cannot be changed or removed once added');
      }

      const addedIds = uniqueIds.filter((id) => !existingIdSet.has(id));
      if (addedIds.length > 0) {
        const nominees = await User.find({
          _id: { $in: addedIds },
          status: USER_STATUS.ACTIVE,
        }).select('_id');

        if (nominees.length !== addedIds.length) {
          throw badRequest(
            'One or more nominees were not found or are inactive'
          );
        }

        await this.assertEligibleNomineeRoles(addedIds);
      }

      const existingById = new Map(
        existingLinks.map((link) => [link.userId.toString(), link])
      );
      const now = new Date();
      // Keep already-linked nominees, and only append newly added ones.
      user.nominees = uniqueIds.map((id) => {
        const existing = existingById.get(id);
        if (existing) {
          return existing;
        }
        return {
          userId: new Types.ObjectId(id),
          linkedAt: now,
        };
      });
    }

    await user.save();
    return this.formatProfile(userId);
  }

  async searchNominees(userId: string, q: string) {
    const query = q.replace(/\s/g, '').trim();
    if (!query) {
      throw badRequest(
        'Enter a user ID, phone number, or Aadhaar number to search'
      );
    }

    let filter: Record<string, unknown>;
    if (OBJECT_ID_RE.test(query)) {
      filter = { _id: new Types.ObjectId(query), status: USER_STATUS.ACTIVE };
    } else if (/^\d{10}$/.test(query) && isValidIndianPhone(query)) {
      filter = { phone: normalizePhone(query), status: USER_STATUS.ACTIVE };
    } else if (isValidAadhaar(query)) {
      filter = {
        aadhaarFingerprint: fingerprintAadhaar(
          normalizeAadhaar(query),
          env.JWT_SECRET
        ),
        status: USER_STATUS.ACTIVE,
      };
    } else {
      throw badRequest(
        'Search with a user ID, 10-digit phone number, or 12-digit Aadhaar number'
      );
    }

    const users = await User.find(filter)
      .select('name phone countryCode aadhaarLast4 role')
      .limit(10);

    return users
      .filter(
        (u) =>
          u._id.toString() !== userId &&
          NOMINEE_ELIGIBLE_ROLES.includes(u.role as UserRole)
      )
      .map(toNomineeSummary);
  }
}

export const profileService = new ProfileService();
