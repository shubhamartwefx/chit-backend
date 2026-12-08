import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import {
  USER_ROLES,
  USER_STATUS,
  UserRole,
  UserStatus,
} from '../../config/roles';

export const VERIFICATION_METHODS = {
  MANUAL: 'manual',
  DIGILOCKER: 'digilocker',
  ADMIN_PROVISIONED: 'admin_provisioned',
} as const;

export type VerificationMethod =
  (typeof VERIFICATION_METHODS)[keyof typeof VERIFICATION_METHODS];

export interface IAadhaarAddress {
  street: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
}

export interface IWebAuthnCredential {
  credentialId: string;
  publicKey: string;
  counter: number;
  transports?: string[];
  createdAt: Date;
}

export interface INomineeLink {
  userId: Types.ObjectId;
  linkedAt: Date;
}

export const PREFERENCE_THEMES = {
  SYSTEM: 'system',
  LIGHT: 'light',
  DARK: 'dark',
} as const;

export type PreferenceTheme =
  (typeof PREFERENCE_THEMES)[keyof typeof PREFERENCE_THEMES];

export const PREFERENCE_CURRENCIES = {
  INR: 'INR',
  USD: 'USD',
  EUR: 'EUR',
} as const;

export type PreferenceCurrency =
  (typeof PREFERENCE_CURRENCIES)[keyof typeof PREFERENCE_CURRENCIES];

export const PREFERENCE_DATE_FORMATS = {
  DMY: 'DD/MM/YYYY',
  MDY: 'MM/DD/YYYY',
  YMD: 'YYYY-MM-DD',
} as const;

export type PreferenceDateFormat =
  (typeof PREFERENCE_DATE_FORMATS)[keyof typeof PREFERENCE_DATE_FORMATS];

export interface IUserPreferences {
  theme: PreferenceTheme;
  currency: PreferenceCurrency;
  dateFormat: PreferenceDateFormat;
}

export const DEFAULT_USER_PREFERENCES: IUserPreferences = {
  theme: PREFERENCE_THEMES.SYSTEM,
  currency: PREFERENCE_CURRENCIES.INR,
  dateFormat: PREFERENCE_DATE_FORMATS.DMY,
};

export interface IUser {
  name: string;
  /** Optional business / firm name (mainly agents). */
  companyName?: string | null;
  countryCode: string;
  phone: string;
  phone2?: string | null;
  aadhaarFingerprint: string;
  role: UserRole;
  permissions: string[];
  status: UserStatus;
  statusReason?: string | null;
  statusChangedAt?: Date | null;
  statusChangedBy?: Types.ObjectId | null;
  createdBy?: Types.ObjectId | null;
  lastLoginAt?: Date | null;
  gender?: string | null;
  dateOfBirth?: string | null;
  aadhaarAddress?: IAadhaarAddress | null;
  currentAddress?: IAadhaarAddress | null;
  aadhaarLast4?: string | null;
  aadhaarEncrypted?: string | null;
  aadhaarVerifiedAt?: Date | null;
  verificationMethod?: VerificationMethod | null;
  nominees?: INomineeLink[];
  preferences?: IUserPreferences;
  totpSecret?: string | null;
  totpPendingSecret?: string | null;
  totpEnabled?: boolean;
  totpVerifiedAt?: Date | null;
  pinHash?: string | null;
  screenLockEnabled?: boolean;
  biometricEnabled?: boolean;
  webauthnCredentials?: IWebAuthnCredential[];
  webauthnChallenge?: string | null;
  webauthnChallengeExpiresAt?: Date | null;
}

export interface IUserDocument extends IUser, Document {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const aadhaarAddressSchema = new Schema<IAadhaarAddress>(
  {
    street: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const webauthnCredentialSchema = new Schema<IWebAuthnCredential>(
  {
    credentialId: { type: String, required: true },
    publicKey: { type: String, required: true },
    counter: { type: Number, required: true, default: 0 },
    transports: { type: [String], default: undefined },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const nomineeLinkSchema = new Schema<INomineeLink>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    linkedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const userPreferencesSchema = new Schema<IUserPreferences>(
  {
    theme: {
      type: String,
      enum: Object.values(PREFERENCE_THEMES),
      default: DEFAULT_USER_PREFERENCES.theme,
    },
    currency: {
      type: String,
      enum: Object.values(PREFERENCE_CURRENCIES),
      default: DEFAULT_USER_PREFERENCES.currency,
    },
    dateFormat: {
      type: String,
      enum: Object.values(PREFERENCE_DATE_FORMATS),
      default: DEFAULT_USER_PREFERENCES.dateFormat,
    },
  },
  { _id: false }
);

const userSchema = new Schema<IUserDocument>(
  {
    name: { type: String, required: true, trim: true },
    companyName: { type: String, default: null, trim: true, maxlength: 120 },
    countryCode: { type: String, required: true, default: '+91' },
    phone: { type: String, required: true, trim: true, index: true },
    phone2: { type: String, default: null, trim: true },
    aadhaarFingerprint: { type: String, required: true, index: true },
    role: {
      type: String,
      enum: Object.values(USER_ROLES),
      required: true,
      index: true,
    },
    permissions: { type: [String], default: [] },
    status: {
      type: String,
      enum: Object.values(USER_STATUS),
      default: USER_STATUS.ACTIVE,
    },
    statusReason: { type: String, default: null, trim: true },
    statusChangedAt: { type: Date, default: null },
    statusChangedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lastLoginAt: { type: Date, default: null },
    gender: { type: String, default: null, trim: true },
    dateOfBirth: { type: String, default: null, trim: true },
    aadhaarAddress: { type: aadhaarAddressSchema, default: null },
    currentAddress: { type: aadhaarAddressSchema, default: null },
    aadhaarLast4: { type: String, default: null, trim: true },
    aadhaarEncrypted: { type: String, default: null, select: false },
    aadhaarVerifiedAt: { type: Date, default: null },
    verificationMethod: {
      type: String,
      enum: Object.values(VERIFICATION_METHODS),
      default: undefined,
    },
    nominees: { type: [nomineeLinkSchema], default: [] },
    preferences: {
      type: userPreferencesSchema,
      default: () => ({ ...DEFAULT_USER_PREFERENCES }),
    },
    totpSecret: { type: String, default: null, select: false },
    totpPendingSecret: { type: String, default: null, select: false },
    totpEnabled: { type: Boolean, default: false },
    totpVerifiedAt: { type: Date, default: null },
    pinHash: { type: String, default: null, select: false },
    screenLockEnabled: { type: Boolean, default: false },
    biometricEnabled: { type: Boolean, default: false },
    webauthnCredentials: { type: [webauthnCredentialSchema], default: [] },
    webauthnChallenge: { type: String, default: null, select: false },
    webauthnChallengeExpiresAt: { type: Date, default: null, select: false },
  },
  { timestamps: true }
);

/** Same phone may exist across roles (e.g. agent + bidder); unique within a role. */
userSchema.index({ phone: 1, role: 1 }, { unique: true });
/** Aadhaar is one-person-one-account platform-wide (any role). */
userSchema.index({ aadhaarFingerprint: 1 }, { unique: true });

export const User: Model<IUserDocument> =
  mongoose.models.User || mongoose.model<IUserDocument>('User', userSchema);
