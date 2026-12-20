import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export const AGENT_BACKUP_STATUS = {
  READY: 'ready',
  FAILED: 'failed',
  DELETED: 'deleted',
} as const;

export type AgentBackupStatus =
  (typeof AGENT_BACKUP_STATUS)[keyof typeof AGENT_BACKUP_STATUS];

export type AgentBackupSnapshotMember = {
  bidderId: string;
  name: string | null;
  phone: string | null;
  countryCode: string | null;
  numberOfTickets: number;
  joinedAt: string | null;
};

export type AgentBackupSnapshotInstallment = {
  bidderId: string | null;
  monthNumber: number;
  amount: number;
  balanceAmount: number;
  status: string;
  kind: string;
  paidAt: string | null;
  note: string | null;
  skipReason: string | null;
};

export type AgentBackupSnapshotChit = {
  id: string;
  chitCode: string;
  type: string;
  amountInLakhs: number;
  govtBettingAmount: number;
  monthlyInstallment: number;
  maxBidders: number;
  totalMonths: number;
  govtBettingUnits: number;
  startDate: string;
  endDate: string;
  collectionDayOfMonth: number | null;
  collectionTime: string | null;
  completedMonths: number;
  status: string;
  subscriptionId: string | null;
  branchStoreId: string | null;
};

export type AgentBackupSnapshot = {
  version: 1;
  createdAt: string;
  range: { from: string; to: string };
  chit: AgentBackupSnapshotChit;
  members: AgentBackupSnapshotMember[];
  installments: AgentBackupSnapshotInstallment[];
};

export interface IAgentBackupSummary {
  chitDisplayId?: string | null;
  memberCount: number;
  installmentCount: number;
  type?: string | null;
  amountInLakhs?: number | null;
  status?: string | null;
}

export interface IAgentBackup {
  agentId: Types.ObjectId;
  chitId: Types.ObjectId;
  from: Date;
  to: Date;
  status: AgentBackupStatus;
  storageKey?: string | null;
  snapshot: AgentBackupSnapshot;
  summary: IAgentBackupSummary;
  deletedAt?: Date | null;
}

export interface IAgentBackupDocument extends IAgentBackup, Document {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const agentBackupSchema = new Schema<IAgentBackupDocument>(
  {
    agentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    chitId: {
      type: Schema.Types.ObjectId,
      ref: 'Chit',
      required: true,
      index: true,
    },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    status: {
      type: String,
      enum: Object.values(AGENT_BACKUP_STATUS),
      required: true,
      default: AGENT_BACKUP_STATUS.READY,
      index: true,
    },
    storageKey: { type: String, default: null },
    snapshot: { type: Schema.Types.Mixed, required: true },
    summary: {
      chitDisplayId: { type: String, default: null },
      memberCount: { type: Number, required: true, default: 0 },
      installmentCount: { type: Number, required: true, default: 0 },
      type: { type: String, default: null },
      amountInLakhs: { type: Number, default: null },
      status: { type: String, default: null },
    },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

agentBackupSchema.index({ agentId: 1, chitId: 1, createdAt: -1 });

export const AgentBackup: Model<IAgentBackupDocument> =
  mongoose.models.AgentBackup ||
  mongoose.model<IAgentBackupDocument>('AgentBackup', agentBackupSchema);
