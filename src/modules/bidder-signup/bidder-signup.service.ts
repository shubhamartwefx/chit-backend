import crypto from 'crypto';
import {
  fingerprintAadhaar,
  isValidAadhaar,
  isValidIndianPhone,
  normalizeAadhaar,
  normalizePhone,
} from '../../common/crypto';
import { decryptAadhaar, encryptAadhaar } from '../../common/sensitive-data';
import {
  AppError,
  badRequest,
  conflict,
  notFound,
  unauthorized,
} from '../../common/errors';
import { env } from '../../config/env';
import {
  BIDDER_DEFAULT,
  USER_ROLES,
  USER_STATUS,
} from '../../config/roles';
import { TokenPairMeta, tokenService } from '../auth/token.service';
import { signupPaymentService } from '../signup-payment/signup-payment.service';
import { invoiceService } from '../invoices/invoice.service';
import {
  KYC_REVIEW_STATUS,
  User,
  VERIFICATION_METHODS,
} from '../users/user.model';
import { assertAadhaarFingerprintAvailable } from '../users/assert-aadhaar-unique';
import {
  createAadhaarKycProvider,
  isUidaiAadhaarProvider,
  type AadhaarKycProvider,
} from '../kyc-providers/aadhaar-kyc.provider';
import { isInvalidOtpErr } from '../kyc-providers/uidai/uidai-error-map';
import {
  createDigiLockerProvider,
  type DigiLockerProvider,
} from '../kyc-providers/digilocker.provider';
import type { IVerifiedAadhaarProfile } from '../kyc-providers/types';
import {
  BidderSignupSession,
  IBidderSignupSessionDocument,
  SIGNUP_METHODS,
  SIGNUP_STATUS,
} from './bidder-signup.model';
import { kycMediaService } from '../kyc-media';
import {
  encryptPdfPassword,
  issuePhoneOtp,
  maskPhone,
  offlinePlaceholderProfile,
  photoFromOfflineXmlKey,
  profileFromOfflineXmlKey,
  verifyPhoneOtpHash,
} from '../offline-signup/offline-signup.helpers';
import {
  CompleteRegistrationInput,
  DigilockerCallbackQuery,
  OfflineAadhaarInput,
  OfflineStartInput,
  OfflineVerifyPhoneOtpInput,
  RequestAadhaarOtpInput,
  VerifyAadhaarOtpInput,
} from './bidder-signup.validation';

function newSessionId(): string {
  return crypto.randomBytes(24).toString('hex');
}

function newOAuthState(): string {
  return crypto.randomBytes(24).toString('hex');
}

function sessionExpiresAt(): Date {
  return new Date(
    Date.now() + env.SIGNUP_SESSION_TTL_MINUTES * 60 * 1000
  );
}

/** Deterministic 12-digit synthetic Aadhaar scoped to a DigiLocker session. */
function syntheticAadhaarFromSession(sessionId: string): string {
  const hash = crypto.createHash('sha256').update(sessionId).digest('hex');
  let digits = '';
  for (const c of hash) {
    if (digits.length >= 12) break;
    digits += String(parseInt(c, 16) % 10);
  }
  return digits.padEnd(12, '0').slice(0, 12);
}

function formatSealedProfile(profile: IVerifiedAadhaarProfile) {
  return {
    fullName: profile.fullName,
    gender: profile.gender,
    dateOfBirth: profile.dateOfBirth,
    aadhaarAddress: { ...profile.aadhaarAddress },
    aadhaarLast4: profile.aadhaarLast4,
  };
}

export class BidderSignupService {
  constructor(
    private readonly aadhaarKyc: AadhaarKycProvider = createAadhaarKycProvider(
      'bidder'
    ),
    private readonly digiLocker: DigiLockerProvider = createDigiLockerProvider(
      'bidder'
    )
  ) {}

  private async assertNoExistingBidderByFingerprint(
    aadhaarFingerprint: string
  ): Promise<void> {
    await assertAadhaarFingerprintAvailable(aadhaarFingerprint, USER_ROLES.BIDDER);
  }

  private async assertNoExistingBidderByPhone(phone: string): Promise<void> {
    const existing = await User.findOne({
      phone,
      role: USER_ROLES.BIDDER,
    });
    if (existing) {
      throw conflict(
        'A user with role Bidder is already created with this phone number.'
      );
    }
  }

  private async getActiveSession(
    sessionId: string
  ): Promise<IBidderSignupSessionDocument> {
    const session = await BidderSignupSession.findOne({ sessionId });
    if (!session) {
      throw notFound('Signup session not found');
    }
    if (
      session.status === SIGNUP_STATUS.EXPIRED ||
      session.expiresAt.getTime() < Date.now()
    ) {
      session.status = SIGNUP_STATUS.EXPIRED;
      await session.save();
      throw unauthorized('Signup session has expired. Start again.');
    }
    if (session.status === SIGNUP_STATUS.COMPLETED) {
      throw conflict('Signup session already completed');
    }
    return session;
  }

  async requestAadhaarOtp(input: RequestAadhaarOtpInput) {
    if (!isValidAadhaar(input.aadhaarNumber)) {
      throw badRequest('Enter a valid 12-digit Aadhaar number');
    }

    const aadhaar = normalizeAadhaar(input.aadhaarNumber);
    const aadhaarFingerprint = fingerprintAadhaar(aadhaar, env.JWT_SECRET);
    await this.assertNoExistingBidderByFingerprint(aadhaarFingerprint);

    const challenge = await this.aadhaarKyc.requestOtp(aadhaar);
    const otpExpiresAt = new Date(
      Date.now() + env.OTP_EXPIRY_MINUTES * 60 * 1000
    );

    const sessionId = newSessionId();
    await BidderSignupSession.create({
      sessionId,
      method: SIGNUP_METHODS.MANUAL,
      status: SIGNUP_STATUS.PENDING_OTP,
      aadhaarFingerprint,
      aadhaarLast4: aadhaar.slice(-4),
      aadhaarEncrypted: encryptAadhaar(aadhaar),
      maskedPhone: challenge.maskedPhone ?? null,
      aadhaarTxn: challenge.txn,
      // Mock only — UIDAI must never persist OTP or OTP hash
      otpHash: challenge.mockOtpHash ?? null,
      attempts: 0,
      otpExpiresAt,
      expiresAt: sessionExpiresAt(),
    });

    return {
      sessionId,
      maskedPhone: challenge.maskedPhone,
      expiresInMinutes: env.OTP_EXPIRY_MINUTES,
      message: 'OTP sent to Aadhaar-linked mobile number',
      ...(env.NODE_ENV === 'development' && !isUidaiAadhaarProvider()
        ? { mockOtpHint: env.MOCK_OTP }
        : {}),
    };
  }

  async resendAadhaarOtp(sessionId: string) {
    const session = await this.getActiveSession(sessionId);

    if (session.method !== SIGNUP_METHODS.MANUAL) {
      throw badRequest(
        'OTP resend is only available for manual Aadhaar verification'
      );
    }
    if (session.status !== SIGNUP_STATUS.PENDING_OTP) {
      throw badRequest('OTP has already been verified for this session');
    }
    if (!session.aadhaarEncrypted) {
      throw badRequest('Signup session is missing Aadhaar details');
    }

    const aadhaar = decryptAadhaar(session.aadhaarEncrypted);
    const challenge = await this.aadhaarKyc.resendOtp(
      aadhaar,
      session.aadhaarTxn ?? undefined
    );

    session.aadhaarTxn = challenge.txn;
    session.maskedPhone = challenge.maskedPhone ?? session.maskedPhone ?? null;
    session.otpHash = challenge.mockOtpHash ?? null;
    session.attempts = 0;
    session.otpExpiresAt = new Date(
      Date.now() + env.OTP_EXPIRY_MINUTES * 60 * 1000
    );
    session.expiresAt = sessionExpiresAt();
    await session.save();

    return {
      sessionId: session.sessionId,
      maskedPhone: session.maskedPhone ?? undefined,
      expiresInMinutes: env.OTP_EXPIRY_MINUTES,
      message: 'OTP resent to Aadhaar-linked mobile number',
      ...(env.NODE_ENV === 'development' && !isUidaiAadhaarProvider()
        ? { mockOtpHint: env.MOCK_OTP }
        : {}),
    };
  }

  async verifyAadhaarOtp(input: VerifyAadhaarOtpInput) {
    const session = await this.getActiveSession(input.sessionId);

    if (session.method !== SIGNUP_METHODS.MANUAL) {
      throw badRequest(
        'OTP verify is only available for manual Aadhaar verification'
      );
    }
    if (session.status !== SIGNUP_STATUS.PENDING_OTP) {
      throw badRequest('OTP has already been verified for this session');
    }
    if (
      !session.aadhaarTxn ||
      !session.otpExpiresAt ||
      !session.aadhaarLast4 ||
      !session.aadhaarEncrypted
    ) {
      throw badRequest('Invalid OTP session state');
    }

    if (session.otpExpiresAt.getTime() < Date.now()) {
      throw unauthorized('OTP has expired. Request a new OTP.');
    }

    if (session.attempts >= env.OTP_MAX_ATTEMPTS) {
      throw unauthorized('Too many invalid OTP attempts. Request a new OTP.');
    }

    const aadhaar = decryptAadhaar(session.aadhaarEncrypted);

    let profile: IVerifiedAadhaarProfile;
    try {
      profile = await this.aadhaarKyc.verifyOtpAndFetchKyc({
        aadhaarNumber: aadhaar,
        txn: session.aadhaarTxn,
        otp: input.otp,
        mockOtpHash: session.otpHash,
      });
    } catch (err) {
      if (
        isInvalidOtpErr(err) ||
        (err instanceof AppError && err.code === 'UNAUTHORIZED')
      ) {
        session.attempts += 1;
        await session.save();
      }
      throw err;
    }

    session.verifiedProfile = profile;
    session.status = SIGNUP_STATUS.VERIFIED;
    session.otpHash = null;
    session.aadhaarTxn = null;
    session.expiresAt = sessionExpiresAt();
    await session.save();

    return {
      sessionId: session.sessionId,
      status: session.status,
      maskedPhone: session.maskedPhone,
      profile: formatSealedProfile(profile),
    };
  }

  async startDigiLocker() {
    const sessionId = newSessionId();
    const digilockerState = newOAuthState();

    await BidderSignupSession.create({
      sessionId,
      method: SIGNUP_METHODS.DIGILOCKER,
      status: SIGNUP_STATUS.DIGILOCKER_PENDING,
      digilockerState,
      expiresAt: sessionExpiresAt(),
    });

    const authorizationUrl = this.digiLocker.buildAuthorizationUrl(
      digilockerState,
      env.DIGILOCKER_REDIRECT_URI
    );

    return {
      sessionId,
      authorizationUrl,
      message: 'Redirect the user to DigiLocker to complete Aadhaar verification',
      ...(env.NODE_ENV === 'development'
        ? {
            mockHint:
              'Mock DigiLocker: open authorizationUrl or GET the callback with code=mock-digilocker-code and the returned state',
          }
        : {}),
    };
  }

  async digilockerCallback(query: DigilockerCallbackQuery) {
    const session = await BidderSignupSession.findOne({
      digilockerState: query.state,
      method: SIGNUP_METHODS.DIGILOCKER,
    });

    if (!session) {
      throw notFound('DigiLocker signup session not found for this state');
    }

    if (
      session.status === SIGNUP_STATUS.EXPIRED ||
      session.expiresAt.getTime() < Date.now()
    ) {
      session.status = SIGNUP_STATUS.EXPIRED;
      await session.save();
      throw unauthorized('Signup session has expired. Start again.');
    }

    if (session.status === SIGNUP_STATUS.COMPLETED) {
      throw conflict('Signup session already completed');
    }

    if (session.status === SIGNUP_STATUS.VERIFIED && session.verifiedProfile) {
      return {
        sessionId: session.sessionId,
        status: session.status,
        profile: formatSealedProfile(session.verifiedProfile),
      };
    }

    if (session.status !== SIGNUP_STATUS.DIGILOCKER_PENDING) {
      throw badRequest('Invalid DigiLocker session state');
    }

    const syntheticAadhaar = syntheticAadhaarFromSession(session.sessionId);
    const aadhaarFingerprint = fingerprintAadhaar(
      syntheticAadhaar,
      env.JWT_SECRET
    );
    await this.assertNoExistingBidderByFingerprint(aadhaarFingerprint);

    const profile = await this.digiLocker.exchangeAndFetchProfile(
      query.code,
      syntheticAadhaar.slice(-4)
    );

    session.aadhaarFingerprint = aadhaarFingerprint;
    session.aadhaarLast4 = profile.aadhaarLast4;
    session.maskedPhone = `XXXXXX${profile.aadhaarLast4}`;
    session.verifiedProfile = profile;
    session.status = SIGNUP_STATUS.VERIFIED;
    session.digilockerState = null;
    session.expiresAt = sessionExpiresAt();
    await session.save();

    return {
      sessionId: session.sessionId,
      status: session.status,
      maskedPhone: session.maskedPhone,
      profile: formatSealedProfile(profile),
    };
  }

  async getSession(sessionId: string) {
    const session = await BidderSignupSession.findOne({ sessionId });
    if (!session) {
      throw notFound('Signup session not found');
    }

    const expired =
      session.status === SIGNUP_STATUS.EXPIRED ||
      (session.status !== SIGNUP_STATUS.COMPLETED &&
        session.expiresAt.getTime() < Date.now());

    return {
      sessionId: session.sessionId,
      method: session.method,
      status: expired ? SIGNUP_STATUS.EXPIRED : session.status,
      maskedPhone: session.maskedPhone ?? undefined,
      profile:
        session.status === SIGNUP_STATUS.VERIFIED ||
        session.status === SIGNUP_STATUS.COMPLETED
          ? session.verifiedProfile
            ? formatSealedProfile(session.verifiedProfile)
            : undefined
          : undefined,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  async startOffline(input: OfflineStartInput) {
    if (input.aadhaarNumber !== input.aadhaarNumberConfirm) {
      throw badRequest('Aadhaar number and confirmation do not match');
    }
    if (!isValidAadhaar(input.aadhaarNumber)) {
      throw badRequest('Enter a valid 12-digit Aadhaar number');
    }

    const aadhaar = normalizeAadhaar(input.aadhaarNumber);
    const aadhaarFingerprint = fingerprintAadhaar(aadhaar, env.JWT_SECRET);
    await this.assertNoExistingBidderByFingerprint(aadhaarFingerprint);

    const phone = normalizePhone(input.phone);
    if (!isValidIndianPhone(phone)) {
      throw badRequest('Enter a valid 10-digit Indian mobile number');
    }
    await this.assertNoExistingBidderByPhone(phone);

    const countryCode = input.countryCode?.trim() || '+91';
    const last4 = aadhaar.slice(-4);
    const challenge = await issuePhoneOtp({ phone, countryCode });
    const sessionId = newSessionId();
    const masked = maskPhone(phone);

    await BidderSignupSession.create({
      sessionId,
      method: SIGNUP_METHODS.OFFLINE,
      status: SIGNUP_STATUS.PENDING_PHONE_OTP,
      countryCode,
      phone,
      maskedPhone: masked,
      aadhaarFingerprint,
      aadhaarLast4: last4,
      aadhaarEncrypted: encryptAadhaar(aadhaar),
      verifiedProfile: offlinePlaceholderProfile(last4),
      otpHash: challenge.otpHash,
      attempts: 0,
      otpExpiresAt: challenge.expiresAt,
      expiresAt: sessionExpiresAt(),
    });

    return {
      sessionId,
      maskedPhone: masked,
      aadhaarLast4: last4,
      expiresInMinutes: env.OTP_EXPIRY_MINUTES,
      message: 'OTP sent to mobile number',
      ...(challenge.mockOtpHint ? { mockOtpHint: challenge.mockOtpHint } : {}),
    };
  }

  async resendOfflinePhoneOtp(sessionId: string) {
    const session = await this.getActiveSession(sessionId);
    if (session.method !== SIGNUP_METHODS.OFFLINE) {
      throw badRequest('Phone OTP resend is only for offline KYC signup');
    }
    if (session.status !== SIGNUP_STATUS.PENDING_PHONE_OTP) {
      throw badRequest('Phone OTP has already been verified for this session');
    }
    if (!session.phone || !session.countryCode) {
      throw badRequest('Signup session is missing phone details');
    }

    const challenge = await issuePhoneOtp({
      phone: session.phone,
      countryCode: session.countryCode,
    });
    session.otpHash = challenge.otpHash;
    session.attempts = 0;
    session.otpExpiresAt = challenge.expiresAt;
    session.expiresAt = sessionExpiresAt();
    await session.save();

    return {
      sessionId: session.sessionId,
      maskedPhone: session.maskedPhone ?? maskPhone(session.phone),
      expiresInMinutes: env.OTP_EXPIRY_MINUTES,
      message: 'OTP resent to mobile number',
      ...(challenge.mockOtpHint ? { mockOtpHint: challenge.mockOtpHint } : {}),
    };
  }

  async verifyOfflinePhoneOtp(input: OfflineVerifyPhoneOtpInput) {
    const session = await this.getActiveSession(input.sessionId);
    if (session.method !== SIGNUP_METHODS.OFFLINE) {
      throw badRequest('Phone OTP verify is only for offline KYC signup');
    }
    if (session.status !== SIGNUP_STATUS.PENDING_PHONE_OTP) {
      throw badRequest('Phone OTP has already been verified for this session');
    }
    if (!session.otpExpiresAt || session.otpExpiresAt.getTime() < Date.now()) {
      throw unauthorized('OTP has expired. Request a new OTP.');
    }
    if (session.attempts >= env.OTP_MAX_ATTEMPTS) {
      throw unauthorized('Too many invalid OTP attempts. Request a new OTP.');
    }

    const valid = await verifyPhoneOtpHash(input.otp, session.otpHash);
    if (!valid) {
      session.attempts += 1;
      await session.save();
      throw unauthorized('Invalid OTP');
    }

    session.status = SIGNUP_STATUS.PHONE_VERIFIED;
    session.otpHash = null;
    session.attempts = 0;
    session.otpExpiresAt = null;
    session.expiresAt = sessionExpiresAt();
    await session.save();

    return {
      sessionId: session.sessionId,
      status: session.status,
      maskedPhone: session.maskedPhone,
    };
  }

  async captureOfflineAadhaar(input: OfflineAadhaarInput) {
    const session = await this.getActiveSession(input.sessionId);
    if (session.method !== SIGNUP_METHODS.OFFLINE) {
      throw badRequest('Aadhaar capture is only for offline KYC signup');
    }
    if (
      session.status !== SIGNUP_STATUS.PHONE_VERIFIED &&
      session.status !== SIGNUP_STATUS.AADHAAR_CAPTURED
    ) {
      throw badRequest('Verify phone OTP before capturing Aadhaar');
    }
    if (input.aadhaarNumber !== input.aadhaarNumberConfirm) {
      throw badRequest('Aadhaar number and confirmation do not match');
    }
    if (!isValidAadhaar(input.aadhaarNumber)) {
      throw badRequest('Enter a valid 12-digit Aadhaar number');
    }

    const aadhaar = normalizeAadhaar(input.aadhaarNumber);
    const aadhaarFingerprint = fingerprintAadhaar(aadhaar, env.JWT_SECRET);
    await this.assertNoExistingBidderByFingerprint(aadhaarFingerprint);

    const last4 = aadhaar.slice(-4);
    session.aadhaarFingerprint = aadhaarFingerprint;
    session.aadhaarLast4 = last4;
    session.aadhaarEncrypted = encryptAadhaar(aadhaar);
    session.verifiedProfile = offlinePlaceholderProfile(last4);
    session.status = SIGNUP_STATUS.AADHAAR_CAPTURED;
    session.expiresAt = sessionExpiresAt();
    await session.save();

    return {
      sessionId: session.sessionId,
      status: session.status,
      aadhaarLast4: last4,
    };
  }

  async uploadOfflinePdf(input: {
    sessionId: string;
    pdfPassword: string;
    file: Express.Multer.File;
  }) {
    const session = await this.getActiveSession(input.sessionId);
    if (session.method !== SIGNUP_METHODS.OFFLINE) {
      throw badRequest('PDF upload is only for offline KYC signup');
    }
    if (
      session.status !== SIGNUP_STATUS.PHONE_VERIFIED &&
      session.status !== SIGNUP_STATUS.AADHAAR_CAPTURED &&
      session.status !== SIGNUP_STATUS.DOCS_UPLOADED &&
      session.status !== SIGNUP_STATUS.VERIFIED
    ) {
      throw badRequest('Verify phone OTP before uploading PDF');
    }
    if (!session.aadhaarFingerprint) {
      throw badRequest('Aadhaar is missing on this signup session');
    }
    if (!input.pdfPassword?.trim()) {
      throw badRequest('PDF password is required');
    }

    const uploaded = await kycMediaService.uploadBuffer({
      kind: 'pdf',
      role: 'bidder',
      sessionId: session.sessionId,
      buffer: input.file.buffer,
      contentType: input.file.mimetype,
      originalName: input.file.originalname,
    });

    session.aadhaarPdfKey = uploaded.key;
    session.aadhaarPdfFileName = uploaded.fileName;
    session.aadhaarPdfPasswordEncrypted = encryptPdfPassword(
      input.pdfPassword.trim()
    );
    session.expiresAt = sessionExpiresAt();
    await session.save();

    return {
      sessionId: session.sessionId,
      uploaded: true as const,
      fileName: uploaded.fileName,
      byteSize: uploaded.byteSize,
    };
  }

  async uploadOfflineXml(input: {
    sessionId: string;
    file: Express.Multer.File;
  }) {
    const session = await this.getActiveSession(input.sessionId);
    if (session.method !== SIGNUP_METHODS.OFFLINE) {
      throw badRequest('XML upload is only for offline KYC signup');
    }
    if (!session.aadhaarPdfKey) {
      throw badRequest('Upload Aadhaar PDF before uploading XML');
    }
    if (
      session.status !== SIGNUP_STATUS.PHONE_VERIFIED &&
      session.status !== SIGNUP_STATUS.AADHAAR_CAPTURED &&
      session.status !== SIGNUP_STATUS.DOCS_UPLOADED &&
      session.status !== SIGNUP_STATUS.VERIFIED
    ) {
      throw badRequest('Verify phone OTP before uploading XML');
    }
    if (!session.aadhaarFingerprint) {
      throw badRequest('Aadhaar is missing on this signup session');
    }

    const uploaded = await kycMediaService.uploadBuffer({
      kind: 'xml',
      role: 'bidder',
      sessionId: session.sessionId,
      buffer: input.file.buffer,
      contentType: input.file.mimetype,
      originalName: input.file.originalname,
    });

    session.aadhaarXmlKey = uploaded.key;
    session.aadhaarXmlFileName = uploaded.fileName;
    session.status = SIGNUP_STATUS.DOCS_UPLOADED;
    session.expiresAt = sessionExpiresAt();
    await session.save();

    return {
      sessionId: session.sessionId,
      uploaded: true as const,
      fileName: uploaded.fileName,
      byteSize: uploaded.byteSize,
    };
  }

  async confirmOfflineDocs(sessionId: string) {
    const session = await this.getActiveSession(sessionId);
    if (session.method !== SIGNUP_METHODS.OFFLINE) {
      throw badRequest('Confirm docs is only for offline KYC signup');
    }
    if (
      session.status !== SIGNUP_STATUS.DOCS_UPLOADED &&
      session.status !== SIGNUP_STATUS.VERIFIED
    ) {
      throw badRequest('Upload PDF and XML before confirming documents');
    }
    if (
      !session.phone ||
      !session.aadhaarFingerprint ||
      !session.aadhaarPdfKey ||
      !session.aadhaarXmlKey
    ) {
      throw badRequest('Offline KYC documents are incomplete');
    }

    const last4 = session.aadhaarLast4 || '0000';
    session.verifiedProfile = await profileFromOfflineXmlKey(
      session.aadhaarXmlKey,
      last4
    );
    session.status = SIGNUP_STATUS.VERIFIED;
    session.expiresAt = sessionExpiresAt();
    await session.save();

    return {
      sessionId: session.sessionId,
      status: session.status,
      aadhaarLast4: session.aadhaarLast4,
      profile: formatSealedProfile(session.verifiedProfile),
      // Display-only preview photo from the XML <Pht>; not persisted or logged.
      photoBase64: await photoFromOfflineXmlKey(session.aadhaarXmlKey),
    };
  }

  async completeRegistration(
    input: CompleteRegistrationInput,
    meta: TokenPairMeta = {}
  ) {
    const session = await BidderSignupSession.findOne({
      sessionId: input.sessionId,
    }).select('+aadhaarPdfPasswordEncrypted');
    if (!session) {
      throw notFound('Signup session not found');
    }
    if (
      session.status === SIGNUP_STATUS.EXPIRED ||
      session.expiresAt.getTime() < Date.now()
    ) {
      session.status = SIGNUP_STATUS.EXPIRED;
      await session.save();
      throw unauthorized('Signup session has expired. Start again.');
    }
    if (session.status === SIGNUP_STATUS.COMPLETED) {
      throw conflict('Signup session already completed');
    }
    if (session.status !== SIGNUP_STATUS.VERIFIED) {
      throw badRequest(
        'Complete Aadhaar verification before finishing registration'
      );
    }

    if (!session.verifiedProfile || !session.aadhaarFingerprint) {
      throw badRequest('Verified Aadhaar profile is missing on this session');
    }

    const isOffline = session.method === SIGNUP_METHODS.OFFLINE;
    if (isOffline) {
      if (!session.aadhaarPdfKey || !session.aadhaarXmlKey) {
        throw badRequest('Offline KYC documents are missing on this session');
      }
    }

    const phone = normalizePhone(
      isOffline && session.phone ? session.phone : input.phone
    );
    if (!isValidIndianPhone(phone)) {
      throw badRequest('Enter a valid 10-digit Indian mobile number');
    }

    const countryCode =
      isOffline && session.countryCode
        ? session.countryCode
        : input.countryCode;

    await this.assertNoExistingBidderByFingerprint(session.aadhaarFingerprint);
    await this.assertNoExistingBidderByPhone(phone);

    const paidOrder = await signupPaymentService.consumePaidOrder({
      role: 'bidder',
      sessionId: input.sessionId,
      paymentId: input.paymentId,
    });

    const profile = session.verifiedProfile;
    const verificationMethod =
      session.method === SIGNUP_METHODS.DIGILOCKER
        ? VERIFICATION_METHODS.DIGILOCKER
        : session.method === SIGNUP_METHODS.OFFLINE
          ? VERIFICATION_METHODS.OFFLINE
          : VERIFICATION_METHODS.MANUAL;

    let user;
    try {
      user = await User.create({
        name: profile.fullName,
        countryCode,
        phone,
        aadhaarFingerprint: session.aadhaarFingerprint,
        role: USER_ROLES.BIDDER,
        permissions: [...BIDDER_DEFAULT],
        status: isOffline ? USER_STATUS.INACTIVE : USER_STATUS.ACTIVE,
        statusReason: isOffline ? 'Pending offline KYC review' : null,
        createdBy: null,
        gender: profile.gender || null,
        dateOfBirth: profile.dateOfBirth || null,
        aadhaarAddress: { ...profile.aadhaarAddress },
        currentAddress: input.currentAddress
          ? {
              street: input.currentAddress.street.trim(),
              city: input.currentAddress.city.trim(),
              state: input.currentAddress.state.trim(),
              pincode: input.currentAddress.pincode.trim(),
              country: (input.currentAddress.country ?? 'India').trim(),
            }
          : null,
        aadhaarLast4: profile.aadhaarLast4,
        aadhaarEncrypted: session.aadhaarEncrypted ?? null,
        aadhaarVerifiedAt: isOffline ? null : new Date(),
        verificationMethod,
        kycReviewStatus: isOffline ? KYC_REVIEW_STATUS.PENDING : null,
        aadhaarPdfKey: isOffline ? session.aadhaarPdfKey : null,
        aadhaarXmlKey: isOffline ? session.aadhaarXmlKey : null,
        aadhaarPdfPasswordEncrypted: isOffline
          ? session.aadhaarPdfPasswordEncrypted ?? null
          : null,
        aadhaarPdfFileName: isOffline ? session.aadhaarPdfFileName : null,
        aadhaarXmlFileName: isOffline ? session.aadhaarXmlFileName : null,
        lastLoginAt: isOffline ? null : new Date(),
      });
    } catch (err: unknown) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code?: number }).code === 11000
      ) {
        throw conflict(
          'A user with role Bidder is already created with this phone or Aadhaar number.'
        );
      }
      throw err;
    }

    session.status = SIGNUP_STATUS.COMPLETED;
    session.completedUserId = user._id;
    session.aadhaarEncrypted = null;
    session.aadhaarPdfPasswordEncrypted = null;
    await session.save();

    try {
      await invoiceService.createSignupInvoice({
        userId: user._id,
        role: USER_ROLES.BIDDER,
        orderId: paidOrder.orderId,
        paymentId: paidOrder.paymentId,
        amount: paidOrder.amount,
        verificationMethod,
      });
    } catch (err) {
      // The invoice is rebuilt lazily by invoiceService.ensureSignupInvoice.
      console.error('Failed to create bidder signup invoice', err);
    }

    if (isOffline) {
      return {
        accessToken: null,
        refreshToken: null,
        tokenType: 'Bearer' as const,
        expiresIn: 0,
        refreshExpiresIn: 0,
        pendingKycReview: true as const,
        user: {
          id: user._id.toString(),
          name: user.name,
          phone: user.phone,
          countryCode: user.countryCode,
          role: user.role,
          status: user.status,
          aadhaarLast4: user.aadhaarLast4,
          verificationMethod: user.verificationMethod,
          kycReviewStatus: user.kycReviewStatus,
        },
        redirectTo: null,
        message:
          'Registration received. Your account will activate after KYC verification.',
      };
    }

    const tokens = await tokenService.issueTokenPair(user, meta);

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenType: tokens.tokenType,
      expiresIn: tokens.expiresIn,
      refreshExpiresIn: tokens.refreshExpiresIn,
      pendingKycReview: false as const,
      user: {
        ...tokens.user,
        gender: user.gender,
        dateOfBirth: user.dateOfBirth,
        aadhaarAddress: user.aadhaarAddress,
        currentAddress: user.currentAddress,
        aadhaarLast4: user.aadhaarLast4,
        verificationMethod: user.verificationMethod,
      },
      redirectTo: tokens.redirectTo,
    };
  }
}
export const bidderSignupService = new BidderSignupService();
