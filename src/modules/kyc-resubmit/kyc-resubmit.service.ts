import { Types } from 'mongoose';
import { badRequest, notFound } from '../../common/errors';
import { USER_ROLES, USER_STATUS } from '../../config/roles';
import { kycMediaService, type KycSignupRole } from '../kyc-media';
import {
  encryptPdfPassword,
  profileFromOfflineXmlKey,
} from '../offline-signup/offline-signup.helpers';
import { invalidateAccountStatus } from '../users/account-status-cache';
import {
  KYC_REVIEW_STATUS,
  User,
  VERIFICATION_METHODS,
} from '../users/user.model';

function roleSlugToDb(role: KycSignupRole) {
  return role === 'agent' ? USER_ROLES.AGENT : USER_ROLES.BIDDER;
}

export class KycResubmitService {
  private async loadRejectedUser(userId: string, role: KycSignupRole) {
    if (!Types.ObjectId.isValid(userId)) throw notFound('User not found');
    const user = await User.findById(userId).select(
      '+aadhaarPdfPasswordEncrypted role status verificationMethod kycReviewStatus aadhaarLast4 aadhaarPdfKey aadhaarXmlKey aadhaarPdfFileName aadhaarXmlFileName'
    );
    if (!user) throw notFound('User not found');
    if (user.role !== roleSlugToDb(role)) {
      throw badRequest('KYC resubmit is only available for your account role');
    }
    if (
      user.verificationMethod !== VERIFICATION_METHODS.OFFLINE ||
      user.kycReviewStatus !== KYC_REVIEW_STATUS.REJECTED ||
      user.status !== USER_STATUS.INACTIVE
    ) {
      throw badRequest(
        'KYC resubmit is only available after offline KYC rejection'
      );
    }
    return user;
  }

  async uploadPdf(input: {
    userId: string;
    role: KycSignupRole;
    pdfPassword: string;
    file: Express.Multer.File;
  }) {
    if (!input.pdfPassword?.trim()) {
      throw badRequest('PDF password is required');
    }
    const user = await this.loadRejectedUser(input.userId, input.role);
    const previousKey = user.aadhaarPdfKey;

    const uploaded = await kycMediaService.uploadBuffer({
      kind: 'pdf',
      role: input.role,
      sessionId: user._id.toString(),
      buffer: input.file.buffer,
      contentType: input.file.mimetype,
      originalName: input.file.originalname,
    });

    user.aadhaarPdfKey = uploaded.key;
    user.aadhaarPdfFileName = uploaded.fileName;
    user.aadhaarPdfPasswordEncrypted = encryptPdfPassword(
      input.pdfPassword.trim()
    );
    await user.save();
    await kycMediaService.deleteObjectQuiet(previousKey);

    return {
      uploaded: true as const,
      fileName: uploaded.fileName,
      byteSize: uploaded.byteSize,
    };
  }

  async uploadXml(input: {
    userId: string;
    role: KycSignupRole;
    file: Express.Multer.File;
  }) {
    const user = await this.loadRejectedUser(input.userId, input.role);
    const previousKey = user.aadhaarXmlKey;

    const uploaded = await kycMediaService.uploadBuffer({
      kind: 'xml',
      role: input.role,
      sessionId: user._id.toString(),
      buffer: input.file.buffer,
      contentType: input.file.mimetype,
      originalName: input.file.originalname,
    });

    const aadhaarLast4 = user.aadhaarLast4 || '0000';
    let profile;
    try {
      profile = await profileFromOfflineXmlKey(uploaded.key, aadhaarLast4);
    } catch (err) {
      await kycMediaService.deleteObjectQuiet(uploaded.key);
      throw err;
    }

    user.aadhaarXmlKey = uploaded.key;
    user.aadhaarXmlFileName = uploaded.fileName;
    await user.save();
    await kycMediaService.deleteObjectQuiet(previousKey);

    return {
      uploaded: true as const,
      fileName: uploaded.fileName,
      byteSize: uploaded.byteSize,
      aadhaarLast4,
      profile,
    };
  }

  async confirm(userId: string, role: KycSignupRole) {
    const user = await this.loadRejectedUser(userId, role);
    if (!user.aadhaarPdfKey || !user.aadhaarXmlKey) {
      throw badRequest('Upload both Aadhaar PDF and XML before confirming');
    }
    if (!user.aadhaarPdfPasswordEncrypted) {
      throw badRequest('PDF password is required');
    }

    if (!user.aadhaarXmlKey) {
      throw badRequest('Upload both Aadhaar PDF and XML before confirming');
    }

    const profile = await profileFromOfflineXmlKey(
      user.aadhaarXmlKey,
      user.aadhaarLast4 || '0000'
    );
    user.name = profile.fullName;
    user.gender = profile.gender;
    user.dateOfBirth = profile.dateOfBirth;
    user.aadhaarAddress = { ...profile.aadhaarAddress };
    user.kycReviewStatus = KYC_REVIEW_STATUS.PENDING;
    user.kycRejectReason = null;
    user.statusReason = 'Pending offline KYC review';
    user.kycReviewedAt = null;
    user.kycReviewedBy = null;
    user.kycReviewedByRole = null;
    await user.save();
    invalidateAccountStatus(user._id.toString());

    return {
      status: user.status,
      kycReviewStatus: user.kycReviewStatus,
      message:
        'Documents resubmitted. Your account will activate after KYC verification.',
    };
  }
}

export const kycResubmitService = new KycResubmitService();
