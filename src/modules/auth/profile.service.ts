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
import { Chit, CHIT_STATUS } from '../chits/chit.model';
import { normalizePreferences } from '../user-preferences/user-preferences.service';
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
  /** Nominee must be an active user enrolled in at least one non-deleted chit. */
  private async filterEnrolledUserIds(userIds: string[]): Promise<string[]> {
    if (!userIds.length) return [];
    const objectIds = userIds
      .filter((id) => OBJECT_ID_RE.test(id))
      .map((id) => new Types.ObjectId(id));
    if (!objectIds.length) return [];

    const enrolled = await Chit.distinct('members.bidderId', {
      status: { $ne: CHIT_STATUS.DELETED },
      'members.bidderId': { $in: objectIds },
    });

    return enrolled.map((id) => id.toString());
  }

  private async assertEnrolledNomineeIds(userIds: string[]) {
    const enrolled = await this.filterEnrolledUserIds(userIds);
    const enrolledSet = new Set(enrolled);
    const missing = userIds.filter((id) => !enrolledSet.has(id));
    if (missing.length) {
      throw badRequest(
        'Nominee must have chit-fund enrollment (be a member of an active chit)'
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
          'nominees',
          'preferences',
        ].join(' ')
      )
      .lean();
    if (!user) {
      throw unauthorized('User not found');
    }

    const nominees = await this.resolveNominees(user);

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
      nominees,
      preferences: normalizePreferences(user.preferences),
      redirectTo: ROLE_DASHBOARD_PATH[user.role],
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
      if (uniqueIds.length > 2) {
        throw badRequest('You can link at most 2 nominees');
      }
      if (uniqueIds.includes(userId)) {
        throw badRequest('You cannot set yourself as a nominee');
      }

      if (uniqueIds.length === 0) {
        user.nominees = [];
      } else {
        const nominees = await User.find({
          _id: { $in: uniqueIds },
          status: USER_STATUS.ACTIVE,
        }).select('_id');

        if (nominees.length !== uniqueIds.length) {
          throw badRequest(
            'One or more nominees were not found or are inactive'
          );
        }

        await this.assertEnrolledNomineeIds(uniqueIds);

        const now = new Date();
        user.nominees = uniqueIds.map((id) => ({
          userId: nominees.find((n) => n._id.toString() === id)!._id,
          linkedAt: now,
        }));
      }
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

    const candidates = users.filter((u) => u._id.toString() !== userId);
    if (!candidates.length) return [];

    const enrolledIds = new Set(
      await this.filterEnrolledUserIds(candidates.map((u) => u._id.toString()))
    );

    return candidates
      .filter((u) => enrolledIds.has(u._id.toString()))
      .map(toNomineeSummary);
  }
}

export const profileService = new ProfileService();
