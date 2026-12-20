import { Types } from 'mongoose';
import {
  badRequest,
  conflict,
  notFound,
} from '../../common/errors';
import { USER_ROLES, USER_STATUS } from '../../config/roles';
import { invalidateAccountStatus } from '../users/account-status-cache';
import {
  KYC_REVIEW_STATUS,
  KYC_REVIEWED_BY_ROLES,
  KycReviewedByRole,
  User,
  VERIFICATION_METHODS,
} from '../users/user.model';
import { decryptAadhaar } from '../../common/sensitive-data';
import { kycMediaService } from '../kyc-media';
import {
  decryptPdfPassword,
  isOfflinePlaceholderProfile,
  profileFromOfflineXmlKey,
} from '../offline-signup/offline-signup.helpers';

function formatAadhaarDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 12) return raw;
  return `${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8)}`;
}

function toUserDto(user: {
  _id: Types.ObjectId;
  name: string;
  phone: string;
  countryCode: string;
  role: string;
  status: string;
  statusReason?: string | null;
  aadhaarLast4?: string | null;
  verificationMethod?: string | null;
  kycReviewStatus?: string | null;
  kycReviewedAt?: Date | null;
  kycReviewedByRole?: string | null;
  kycRejectReason?: string | null;
  aadhaarPdfFileName?: string | null;
  aadhaarXmlFileName?: string | null;
}) {
  return {
    id: user._id.toString(),
    name: user.name,
    phone: user.phone,
    countryCode: user.countryCode,
    role: user.role,
    status: user.status,
    statusReason: user.statusReason ?? null,
    aadhaarLast4: user.aadhaarLast4 ?? null,
    verificationMethod: user.verificationMethod ?? null,
    kycReviewStatus: user.kycReviewStatus ?? null,
    kycReviewedAt: user.kycReviewedAt?.toISOString() ?? null,
    kycReviewedByRole: user.kycReviewedByRole ?? null,
    kycRejectReason: user.kycRejectReason ?? null,
    aadhaarPdfFileName: user.aadhaarPdfFileName ?? null,
    aadhaarXmlFileName: user.aadhaarXmlFileName ?? null,
  };
}

export class KycReviewService {
  private async listByReviewStatus(
    reviewStatus: (typeof KYC_REVIEW_STATUS)[keyof typeof KYC_REVIEW_STATUS],
    input?: { role?: 'agent' | 'bidder'; q?: string }
  ) {
    const filter: Record<string, unknown> = {
      verificationMethod: VERIFICATION_METHODS.OFFLINE,
      kycReviewStatus: reviewStatus,
      status: USER_STATUS.INACTIVE,
    };
    if (input?.role === 'agent') {
      filter.role = USER_ROLES.AGENT;
    } else if (input?.role === 'bidder') {
      filter.role = USER_ROLES.BIDDER;
    }

    const digits = (input?.q || '').replace(/\D/g, '');
    if (digits) {
      const or: Record<string, unknown>[] = [];
      // Phone may be stored with or without spaces; match digit sequence
      or.push({ phone: { $regex: digits } });
      if (digits.length >= 4) {
        or.push({ aadhaarLast4: digits.slice(-4) });
      }
      filter.$or = or;
    }

    // Oldest request first; newest / recently resubmitted last (FIFO queue)
    const users = await User.find(filter)
      .sort({ updatedAt: 1, createdAt: 1 })
      .limit(200)
      .select(
        '+aadhaarEncrypted name phone countryCode role status statusReason aadhaarLast4 verificationMethod kycReviewStatus kycReviewedAt kycReviewedByRole kycRejectReason aadhaarPdfFileName aadhaarXmlFileName createdAt'
      );

    return {
      items: users.map((u) => {
        let aadhaarNumber: string | null = null;
        if (u.aadhaarEncrypted) {
          try {
            aadhaarNumber = formatAadhaarDisplay(
              decryptAadhaar(u.aadhaarEncrypted)
            );
          } catch {
            aadhaarNumber = null;
          }
        }
        return {
          ...toUserDto(u),
          aadhaarNumber,
          createdAt: u.createdAt.toISOString(),
        };
      }),
    };
  }

  async listPending(input?: { role?: 'agent' | 'bidder'; q?: string }) {
    return this.listByReviewStatus(KYC_REVIEW_STATUS.PENDING, input);
  }

  async listRejected(input?: { role?: 'agent' | 'bidder'; q?: string }) {
    return this.listByReviewStatus(KYC_REVIEW_STATUS.REJECTED, input);
  }

  async getDocuments(userId: string, opts?: { bidderOnly?: boolean }) {
    if (!Types.ObjectId.isValid(userId)) {
      throw notFound('User not found');
    }

    const user = await User.findById(userId).select(
      '+aadhaarPdfPasswordEncrypted +aadhaarEncrypted name phone countryCode role status gender dateOfBirth aadhaarAddress aadhaarLast4 verificationMethod kycReviewStatus aadhaarPdfKey aadhaarXmlKey aadhaarPdfFileName aadhaarXmlFileName'
    );
    if (!user) throw notFound('User not found');
    if (opts?.bidderOnly && user.role !== USER_ROLES.BIDDER) {
      throw badRequest('Agents can only review bidder KYC documents');
    }
    if (user.verificationMethod !== VERIFICATION_METHODS.OFFLINE) {
      throw badRequest('User does not have offline KYC documents');
    }
    if (!user.aadhaarPdfKey || !user.aadhaarXmlKey) {
      throw notFound('KYC documents not found for this user');
    }

    // Backfill demographics for users created before XML parsing on confirm-docs.
    if (
      isOfflinePlaceholderProfile({
        fullName: user.name,
        dateOfBirth: (user as { dateOfBirth?: string | null }).dateOfBirth || 'Pending',
      })
    ) {
      try {
        const profile = await profileFromOfflineXmlKey(
          user.aadhaarXmlKey,
          user.aadhaarLast4 || '0000'
        );
        user.name = profile.fullName;
        user.gender = profile.gender;
        user.dateOfBirth = profile.dateOfBirth;
        user.aadhaarAddress = { ...profile.aadhaarAddress };
        await user.save();
      } catch {
        // Preview can still proceed; approve will require parse if still placeholder.
      }
    }

    const [pdfUrl, xmlUrl, xmlContent] = await Promise.all([
      kycMediaService.getSignedDownloadUrl(user.aadhaarPdfKey),
      kycMediaService.getSignedDownloadUrl(user.aadhaarXmlKey),
      kycMediaService.getObjectUtf8(user.aadhaarXmlKey),
    ]);

    let pdfPassword: string | null = null;
    if (user.aadhaarPdfPasswordEncrypted) {
      try {
        pdfPassword = decryptPdfPassword(user.aadhaarPdfPasswordEncrypted);
      } catch {
        pdfPassword = null;
      }
    }

    // Full Aadhaar for KYC review UI (masked by default + eye toggle). Audit later.
    let aadhaarNumber: string | null = null;
    if (user.aadhaarEncrypted) {
      try {
        aadhaarNumber = formatAadhaarDisplay(decryptAadhaar(user.aadhaarEncrypted));
      } catch {
        aadhaarNumber = null;
      }
    }

    return {
      user: {
        ...toUserDto(user),
        aadhaarNumber,
      },
      documents: {
        pdf: {
          fileName: user.aadhaarPdfFileName ?? 'aadhaar.pdf',
          url: pdfUrl,
          password: pdfPassword,
        },
        xml: {
          fileName: user.aadhaarXmlFileName ?? 'aadhaar.xml',
          url: xmlUrl,
          content: xmlContent,
        },
      },
    };
  }

  async approve(input: {
    userId: string;
    reviewerId: string;
    reviewerRole: KycReviewedByRole;
    bidderOnly?: boolean;
  }) {
    if (!Types.ObjectId.isValid(input.userId)) {
      throw notFound('User not found');
    }

    const filter: Record<string, unknown> = {
      _id: new Types.ObjectId(input.userId),
      verificationMethod: VERIFICATION_METHODS.OFFLINE,
      kycReviewStatus: KYC_REVIEW_STATUS.PENDING,
      status: USER_STATUS.INACTIVE,
    };
    if (input.bidderOnly) {
      filter.role = USER_ROLES.BIDDER;
    }

    const pending = await User.findOne(filter).select(
      'name dateOfBirth aadhaarLast4 aadhaarXmlKey'
    );
    if (!pending) {
      const existing = await User.findById(input.userId).select(
        'role verificationMethod kycReviewStatus status'
      );
      if (!existing) throw notFound('User not found');
      if (input.bidderOnly && existing.role !== USER_ROLES.BIDDER) {
        throw badRequest('Agents can only approve bidder KYC');
      }
      throw conflict('KYC has already been reviewed for this user');
    }

    const profilePatch: Record<string, unknown> = {};
    if (pending.aadhaarXmlKey) {
      try {
        const profile = await profileFromOfflineXmlKey(
          pending.aadhaarXmlKey,
          pending.aadhaarLast4 || '0000'
        );
        profilePatch.name = profile.fullName;
        profilePatch.gender = profile.gender;
        profilePatch.dateOfBirth = profile.dateOfBirth;
        profilePatch.aadhaarAddress = { ...profile.aadhaarAddress };
      } catch (err) {
        // Keep approval usable if XML cannot be re-parsed; placeholders may remain.
        if (
          isOfflinePlaceholderProfile({
            fullName: pending.name,
            dateOfBirth: pending.dateOfBirth || 'Pending',
          })
        ) {
          throw err;
        }
      }
    }

    const now = new Date();
    const user = await User.findOneAndUpdate(
      filter,
      {
        $set: {
          kycReviewStatus: KYC_REVIEW_STATUS.APPROVED,
          status: USER_STATUS.ACTIVE,
          statusReason: null,
          statusChangedAt: now,
          statusChangedBy: new Types.ObjectId(input.reviewerId),
          aadhaarVerifiedAt: now,
          kycReviewedAt: now,
          kycReviewedBy: new Types.ObjectId(input.reviewerId),
          kycReviewedByRole: input.reviewerRole,
          kycRejectReason: null,
          ...profilePatch,
        },
      },
      { new: true }
    ).select(
      'name phone countryCode role status statusReason aadhaarLast4 verificationMethod kycReviewStatus kycReviewedAt kycReviewedByRole kycRejectReason aadhaarPdfFileName aadhaarXmlFileName'
    );

    if (!user) {
      throw conflict('KYC has already been reviewed for this user');
    }

    invalidateAccountStatus(user._id.toString());
    return toUserDto(user);
  }

  async reject(input: {
    userId: string;
    reviewerId: string;
    reviewerRole: KycReviewedByRole;
    reason?: string;
    bidderOnly?: boolean;
  }) {
    if (!Types.ObjectId.isValid(input.userId)) {
      throw notFound('User not found');
    }

    const filter: Record<string, unknown> = {
      _id: new Types.ObjectId(input.userId),
      verificationMethod: VERIFICATION_METHODS.OFFLINE,
      kycReviewStatus: KYC_REVIEW_STATUS.PENDING,
      status: USER_STATUS.INACTIVE,
    };
    if (input.bidderOnly) {
      filter.role = USER_ROLES.BIDDER;
    }

    const now = new Date();
    const reason =
      input.reason?.trim() || 'Offline KYC documents rejected';

    const user = await User.findOneAndUpdate(
      filter,
      {
        $set: {
          kycReviewStatus: KYC_REVIEW_STATUS.REJECTED,
          status: USER_STATUS.INACTIVE,
          statusReason: reason,
          statusChangedAt: now,
          statusChangedBy: new Types.ObjectId(input.reviewerId),
          kycReviewedAt: now,
          kycReviewedBy: new Types.ObjectId(input.reviewerId),
          kycReviewedByRole: input.reviewerRole,
          kycRejectReason: reason,
        },
      },
      { new: true }
    ).select(
      'name phone countryCode role status statusReason aadhaarLast4 verificationMethod kycReviewStatus kycReviewedAt kycReviewedByRole kycRejectReason aadhaarPdfFileName aadhaarXmlFileName'
    );

    if (!user) {
      const existing = await User.findById(input.userId).select(
        'role verificationMethod kycReviewStatus status'
      );
      if (!existing) throw notFound('User not found');
      if (input.bidderOnly && existing.role !== USER_ROLES.BIDDER) {
        throw badRequest('Agents can only reject bidder KYC');
      }
      throw conflict('KYC has already been reviewed for this user');
    }

    invalidateAccountStatus(user._id.toString());
    return toUserDto(user);
  }
}

export const kycReviewService = new KycReviewService();
export { KYC_REVIEWED_BY_ROLES };
