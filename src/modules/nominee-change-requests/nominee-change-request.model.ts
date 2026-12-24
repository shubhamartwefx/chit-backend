import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { USER_ROLES, UserRole } from '../../config/roles';

export const NOMINEE_CHANGE_REQUEST_STATUSES = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
} as const;

export type NomineeChangeRequestStatus =
  (typeof NOMINEE_CHANGE_REQUEST_STATUSES)[keyof typeof NOMINEE_CHANGE_REQUEST_STATUSES];

export const NOMINEE_CHANGE_REQUEST_ROLES = {
  AGENT: USER_ROLES.AGENT,
  BIDDER: USER_ROLES.BIDDER,
} as const;

export type NomineeChangeRequestRole =
  (typeof NOMINEE_CHANGE_REQUEST_ROLES)[keyof typeof NOMINEE_CHANGE_REQUEST_ROLES];

export interface INomineeChangeRequest {
  userId: Types.ObjectId;
  role: NomineeChangeRequestRole;
  currentNomineeUserId: Types.ObjectId;
  requestedNomineeUserId: Types.ObjectId;
  reason: string;
  status: NomineeChangeRequestStatus;
  reviewedBy?: Types.ObjectId | null;
  reviewedAt?: Date | null;
  reviewNote?: string | null;
}

export interface INomineeChangeRequestDocument
  extends INomineeChangeRequest,
    Document {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const nomineeChangeRequestSchema = new Schema<INomineeChangeRequestDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: Object.values(NOMINEE_CHANGE_REQUEST_ROLES),
      required: true,
    },
    currentNomineeUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    requestedNomineeUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: Object.values(NOMINEE_CHANGE_REQUEST_STATUSES),
      required: true,
      default: NOMINEE_CHANGE_REQUEST_STATUSES.PENDING,
      index: true,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewNote: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
  },
  { timestamps: true }
);

nomineeChangeRequestSchema.index({ userId: 1, createdAt: -1 });
nomineeChangeRequestSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: NOMINEE_CHANGE_REQUEST_STATUSES.PENDING,
    },
  }
);

export const NomineeChangeRequest: Model<INomineeChangeRequestDocument> =
  mongoose.models.NomineeChangeRequest ||
  mongoose.model<INomineeChangeRequestDocument>(
    'NomineeChangeRequest',
    nomineeChangeRequestSchema
  );

export type { UserRole };
