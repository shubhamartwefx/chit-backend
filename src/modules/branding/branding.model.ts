import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export const BRANDING_SCOPES = {
  AGENT: 'agent',
  BIDDER_APP: 'bidder-app',
} as const;

export type BrandingScope =
  (typeof BRANDING_SCOPES)[keyof typeof BRANDING_SCOPES];

export const BRANDING_SCOPE_VALUES = Object.values(
  BRANDING_SCOPES
) as BrandingScope[];

export const BRANDING_LIMITS = {
  APP_NAME: 120,
  URL: 500,
  TITLE: 200,
  BODY: 1000,
  COLOR: 32,
  MAX_BANNERS: 20,
  MAX_ONBOARDING: 10,
  MAX_LOGIN_IMAGES: 10,
} as const;

export interface IBrandingBanner {
  imageUrl: string;
  title?: string;
  linkUrl?: string;
  active: boolean;
  sortOrder: number;
}

export interface IBrandingOnboarding {
  imageUrl: string;
  title?: string;
  body?: string;
  sortOrder: number;
}

export interface IBrandingSplash {
  imageUrl?: string;
  backgroundColor?: string;
}

export interface IBranding {
  scope: BrandingScope;
  appName?: string;
  logoUrl?: string;
  splash?: IBrandingSplash;
  loginImages?: string[];
  showLogoOnLogin?: boolean;
  banners?: IBrandingBanner[];
  onboarding?: IBrandingOnboarding[];
  updatedBy?: Types.ObjectId | null;
}

export interface IBrandingDocument extends IBranding, Document {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const bannerSchema = new Schema<IBrandingBanner>(
  {
    imageUrl: {
      type: String,
      required: true,
      trim: true,
      maxlength: BRANDING_LIMITS.URL,
    },
    title: { type: String, default: '', trim: true, maxlength: BRANDING_LIMITS.TITLE },
    linkUrl: { type: String, default: '', trim: true, maxlength: BRANDING_LIMITS.URL },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: false }
);

const onboardingSchema = new Schema<IBrandingOnboarding>(
  {
    imageUrl: {
      type: String,
      required: true,
      trim: true,
      maxlength: BRANDING_LIMITS.URL,
    },
    title: { type: String, default: '', trim: true, maxlength: BRANDING_LIMITS.TITLE },
    body: { type: String, default: '', trim: true, maxlength: BRANDING_LIMITS.BODY },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: false }
);

const splashSchema = new Schema<IBrandingSplash>(
  {
    imageUrl: {
      type: String,
      default: '',
      trim: true,
      maxlength: BRANDING_LIMITS.URL,
    },
    backgroundColor: {
      type: String,
      default: '',
      trim: true,
      maxlength: BRANDING_LIMITS.COLOR,
    },
  },
  { _id: false }
);

const brandingSchema = new Schema<IBrandingDocument>(
  {
    scope: {
      type: String,
      enum: BRANDING_SCOPE_VALUES,
      required: true,
      unique: true,
      index: true,
    },
    appName: {
      type: String,
      default: '',
      trim: true,
      maxlength: BRANDING_LIMITS.APP_NAME,
    },
    logoUrl: {
      type: String,
      default: '',
      trim: true,
      maxlength: BRANDING_LIMITS.URL,
    },
    splash: { type: splashSchema, default: () => ({}) },
    loginImages: {
      type: [String],
      default: [],
      validate: {
        validator: (v: string[]) => v.length <= BRANDING_LIMITS.MAX_LOGIN_IMAGES,
        message: `At most ${BRANDING_LIMITS.MAX_LOGIN_IMAGES} login images`,
      },
    },
    showLogoOnLogin: { type: Boolean, default: true },
    banners: {
      type: [bannerSchema],
      default: [],
      validate: {
        validator: (v: IBrandingBanner[]) =>
          v.length <= BRANDING_LIMITS.MAX_BANNERS,
        message: `At most ${BRANDING_LIMITS.MAX_BANNERS} banners`,
      },
    },
    onboarding: {
      type: [onboardingSchema],
      default: [],
      validate: {
        validator: (v: IBrandingOnboarding[]) =>
          v.length <= BRANDING_LIMITS.MAX_ONBOARDING,
        message: `At most ${BRANDING_LIMITS.MAX_ONBOARDING} onboarding slides`,
      },
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

export const Branding: Model<IBrandingDocument> =
  mongoose.models.Branding ||
  mongoose.model<IBrandingDocument>('Branding', brandingSchema);
