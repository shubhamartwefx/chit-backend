import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { USER_ROLES, UserRole } from '../../config/roles';

export const NOTIFICATION_AUDIENCE_ROLES = {
  AGENT: USER_ROLES.AGENT,
  BIDDER: USER_ROLES.BIDDER,
} as const;

export type NotificationAudienceRole =
  (typeof NOTIFICATION_AUDIENCE_ROLES)[keyof typeof NOTIFICATION_AUDIENCE_ROLES];

export const NOTIFICATION_LANGUAGES = {
  EN: 'en',
  KN: 'kn',
  TA: 'ta',
  FR: 'fr',
} as const;

export type NotificationLanguage =
  (typeof NOTIFICATION_LANGUAGES)[keyof typeof NOTIFICATION_LANGUAGES];

export const NOTIFICATION_AUDIENCE_FILTERS = {
  ALL: 'all',
  ENGLISH_USERS: 'english_users',
  KANNADA_USERS: 'kannada_users',
  TAMIL_USERS: 'tamil_users',
} as const;

export type NotificationAudienceFilter =
  (typeof NOTIFICATION_AUDIENCE_FILTERS)[keyof typeof NOTIFICATION_AUDIENCE_FILTERS];

export const NOTIFICATION_TYPES = {
  TEXT: 'text',
  IMAGE: 'image',
  VIDEO: 'video',
  LINK: 'link',
} as const;

export type NotificationType =
  (typeof NOTIFICATION_TYPES)[keyof typeof NOTIFICATION_TYPES];

export const NOTIFICATION_CAMPAIGN_STATUS = {
  SENT: 'sent',
} as const;

export type NotificationCampaignStatus =
  (typeof NOTIFICATION_CAMPAIGN_STATUS)[keyof typeof NOTIFICATION_CAMPAIGN_STATUS];

export interface INotificationCampaign {
  audienceRole: NotificationAudienceRole;
  title: string;
  message: string;
  language: NotificationLanguage;
  audienceFilter: NotificationAudienceFilter;
  imageUrl?: string | null;
  videoLink?: string | null;
  redirectLink?: string | null;
  status: NotificationCampaignStatus;
  createdBy: Types.ObjectId;
  sentAt: Date;
  deletedAt?: Date | null;
}

export interface INotificationCampaignDocument
  extends INotificationCampaign,
    Document {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const notificationCampaignSchema = new Schema<INotificationCampaignDocument>(
  {
    audienceRole: {
      type: String,
      enum: Object.values(NOTIFICATION_AUDIENCE_ROLES),
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    language: {
      type: String,
      enum: Object.values(NOTIFICATION_LANGUAGES),
      required: true,
    },
    audienceFilter: {
      type: String,
      enum: Object.values(NOTIFICATION_AUDIENCE_FILTERS),
      required: true,
      default: NOTIFICATION_AUDIENCE_FILTERS.ALL,
    },
    imageUrl: { type: String, default: null, trim: true, maxlength: 1000 },
    videoLink: { type: String, default: null, trim: true, maxlength: 1000 },
    redirectLink: { type: String, default: null, trim: true, maxlength: 1000 },
    status: {
      type: String,
      enum: Object.values(NOTIFICATION_CAMPAIGN_STATUS),
      default: NOTIFICATION_CAMPAIGN_STATUS.SENT,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    sentAt: { type: Date, required: true },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

notificationCampaignSchema.index({ audienceRole: 1, deletedAt: 1, createdAt: -1 });

export const NotificationCampaign: Model<INotificationCampaignDocument> =
  mongoose.models.NotificationCampaign ||
  mongoose.model<INotificationCampaignDocument>(
    'NotificationCampaign',
    notificationCampaignSchema
  );

export const USER_NOTIFICATION_KINDS = {
  CAMPAIGN: 'campaign',
  SUBSCRIPTION_EXPIRY: 'subscription_expiry',
  NOMINEE_CHANGE: 'nominee_change',
} as const;

export type UserNotificationKind =
  (typeof USER_NOTIFICATION_KINDS)[keyof typeof USER_NOTIFICATION_KINDS];

export interface IUserNotification {
  userId: Types.ObjectId;
  /** Null for system notifications (e.g. subscription expiry reminders). */
  campaignId?: Types.ObjectId | null;
  kind: UserNotificationKind;
  audienceRole: NotificationAudienceRole;
  title: string;
  message: string;
  type: NotificationType;
  mediaUrl?: string | null;
  link?: string | null;
  readAt?: Date | null;
  clearedAt?: Date | null;
}

export interface IUserNotificationDocument extends IUserNotification, Document {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const userNotificationSchema = new Schema<IUserNotificationDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: 'NotificationCampaign',
      default: null,
      index: true,
    },
    kind: {
      type: String,
      enum: Object.values(USER_NOTIFICATION_KINDS),
      required: true,
      default: USER_NOTIFICATION_KINDS.CAMPAIGN,
    },
    audienceRole: {
      type: String,
      enum: Object.values(NOTIFICATION_AUDIENCE_ROLES),
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    type: {
      type: String,
      enum: Object.values(NOTIFICATION_TYPES),
      required: true,
    },
    mediaUrl: { type: String, default: null, trim: true, maxlength: 1000 },
    link: { type: String, default: null, trim: true, maxlength: 1000 },
    readAt: { type: Date, default: null },
    clearedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userNotificationSchema.index({ userId: 1, clearedAt: 1, createdAt: -1 });
userNotificationSchema.index({ userId: 1, readAt: 1 });
userNotificationSchema.index({ campaignId: 1 });

export const UserNotification: Model<IUserNotificationDocument> =
  mongoose.models.UserNotification ||
  mongoose.model<IUserNotificationDocument>(
    'UserNotification',
    userNotificationSchema
  );

/** Kept for typing imports that expect UserRole alongside audience. */
export type { UserRole };
