import {
  decryptSensitive,
  encryptSensitive,
  hashOtp,
  verifyOtpHash,
} from '../../common/crypto';
import { AppError, badRequest } from '../../common/errors';
import { env } from '../../config/env';
import { kycMediaService } from '../kyc-media';
import {
  extractEkycPhotoBase64,
  mapEkycXmlToProfile,
} from '../kyc-providers/uidai/uidai-kyc-map';
import type { IVerifiedAadhaarProfile } from '../kyc-providers/types';
import { createOtpProvider } from '../otp/otp.service';

const otpProvider = createOtpProvider();

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return 'XXXXXX';
  return `XXXXXX${digits.slice(-4)}`;
}

export function offlinePlaceholderProfile(
  aadhaarLast4: string
): IVerifiedAadhaarProfile {
  // Temporary until XML is confirmed; Mongoose treats '' as missing for required String paths.
  return {
    fullName: `Offline KYC ****${aadhaarLast4}`,
    gender: 'U',
    dateOfBirth: 'Pending',
    aadhaarAddress: {
      street: 'Pending',
      city: 'Pending',
      state: 'Pending',
      pincode: '000000',
      country: 'India',
    },
    aadhaarLast4,
  };
}

export function isOfflinePlaceholderProfile(
  profile: Pick<IVerifiedAadhaarProfile, 'fullName' | 'dateOfBirth'> | null | undefined
): boolean {
  if (!profile?.fullName) return true;
  return (
    profile.fullName.startsWith('Offline KYC ****') ||
    profile.dateOfBirth === 'Pending'
  );
}

/**
 * Load offline Aadhaar XML from S3 and map demographics onto verified profile.
 * Keeps the session/user aadhaarLast4 (from typed Aadhaar) as source of truth.
 */
export async function profileFromOfflineXmlKey(
  xmlKey: string,
  aadhaarLast4: string
): Promise<IVerifiedAadhaarProfile> {
  if (!xmlKey) {
    throw badRequest('Aadhaar XML is missing');
  }
  let xmlText: string;
  try {
    xmlText = await kycMediaService.getObjectUtf8(xmlKey);
  } catch {
    throw badRequest('Could not read uploaded Aadhaar XML. Re-upload and try again.');
  }
  if (!xmlText.trim()) {
    throw badRequest('Uploaded Aadhaar XML is empty');
  }

  try {
    const profile = mapEkycXmlToProfile(xmlText, aadhaarLast4);
    return {
      ...profile,
      aadhaarLast4: aadhaarLast4 || profile.aadhaarLast4,
    };
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 400) throw err;
    throw badRequest(
      'Could not read name/address from Aadhaar XML. Upload a valid Offline eAadhaar XML.'
    );
  }
}

/** Display-only photo from the uploaded XML; never throws, never stored. */
export async function photoFromOfflineXmlKey(
  xmlKey: string
): Promise<string | null> {
  try {
    return extractEkycPhotoBase64(await kycMediaService.getObjectUtf8(xmlKey));
  } catch {
    return null;
  }
}

export async function issuePhoneOtp(input: {
  phone: string;
  countryCode: string;
}): Promise<{ otpHash: string; expiresAt: Date; mockOtpHint?: string }> {
  const otp = otpProvider.generateOtp();
  const otpHash = await hashOtp(otp);
  const expiresAt = new Date(Date.now() + env.OTP_EXPIRY_MINUTES * 60 * 1000);
  await otpProvider.deliver(input.phone, input.countryCode, otp);
  return {
    otpHash,
    expiresAt,
    ...(env.SMS_PROVIDER === 'mock' ? { mockOtpHint: env.MOCK_OTP } : {}),
  };
}

export async function verifyPhoneOtpHash(
  otp: string,
  otpHash: string | null | undefined
): Promise<boolean> {
  if (!otpHash) return false;
  return verifyOtpHash(otp, otpHash);
}

export function encryptPdfPassword(password: string): string {
  return encryptSensitive(password, env.SENSITIVE_DATA_ENCRYPTION_KEY);
}

export function decryptPdfPassword(payload: string): string {
  return decryptSensitive(payload, env.SENSITIVE_DATA_ENCRYPTION_KEY);
}
