/**
 * One-off cleanup: remove agent, bidder, and branch_store users and all related
 * data (including their Aadhaar KYC files and agent backup snapshots in S3).
 * Keeps super_admin accounts.
 *
 * Usage:
 *   npm run cleanup:operators:dry   # preview counts only
 *   npm run cleanup:operators       # delete
 */
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/db';
import { env } from '../config/env';
import { USER_ROLES } from '../config/roles';
import { AgentBackup } from '../modules/agent-backups/agent-backup.model';
import { AgentReport } from '../modules/agent-reports/agent-report.model';
import { AgentSignupSession } from '../modules/agent-signup/agent-signup.model';
import { AgentSubscription } from '../modules/agent-subscriptions/agent-subscription.model';
import { SubscriptionPaymentOrder } from '../modules/agent-subscriptions/subscription-payment.model';
import { AuctionRound } from '../modules/auctions/auction.model';
import { RefreshSession } from '../modules/auth/refresh-session.model';
import { BidderSignupSession } from '../modules/bidder-signup/bidder-signup.model';
import { CalendarEvent } from '../modules/calendar-events/calendar-event.model';
import { Chit } from '../modules/chits/chit.model';
import { Installment } from '../modules/installments/installment.model';
import { Invoice } from '../modules/invoices/invoice.model';
import { kycMediaService } from '../modules/kyc-media';
import { getS3Client } from '../modules/media/s3.client';
import { OtpSession } from '../modules/otp/otp.model';
import { PromotionPdf } from '../modules/promotion-pdfs/promotion-pdf.model';
import { SensitiveDataAccessLog } from '../modules/sensitive-data/access-log.model';
import { SignupPaymentOrder } from '../modules/signup-payment/signup-payment.model';
import { User } from '../modules/users/user.model';

const TARGET_ROLES = [
  USER_ROLES.AGENT,
  USER_ROLES.BIDDER,
  USER_ROLES.BRANCH_STORE,
] as const;

const DRY_RUN = process.argv.includes('--dry-run');

type KeyDoc = { aadhaarPdfKey?: string | null; aadhaarXmlKey?: string | null };

function collectKycKeys(docs: KeyDoc[]): string[] {
  const keys = new Set<string>();
  for (const doc of docs) {
    if (doc.aadhaarPdfKey) keys.add(doc.aadhaarPdfKey);
    if (doc.aadhaarXmlKey) keys.add(doc.aadhaarXmlKey);
  }
  return [...keys];
}

async function deleteBackupSnapshot(key: string): Promise<boolean> {
  if (!env.S3_BUCKET) return false;
  try {
    await getS3Client().send(
      new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key })
    );
    return true;
  } catch (err) {
    console.error('Failed to delete backup snapshot', {
      key,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

async function cleanup() {
  await connectDatabase();
  console.log(
    `${DRY_RUN ? '[DRY RUN] ' : ''}Database: ${mongoose.connection.name} @ ${mongoose.connection.host}`
  );

  const targets = await User.find({ role: { $in: [...TARGET_ROLES] } })
    .select('_id role phone aadhaarPdfKey aadhaarXmlKey')
    .lean();
  const ids = targets.map((u) => u._id);
  console.log(
    `Found ${targets.length} users to remove:`,
    targets.map((u) => `${u.role}:${u.phone}`).join(', ') || '(none)'
  );

  const chits = await Chit.find({
    $or: [
      { agentId: { $in: ids } },
      { branchStoreId: { $in: ids } },
      { createdBy: { $in: ids } },
      { 'members.bidderId': { $in: ids } },
    ],
  })
    .select('_id')
    .lean();
  const chitIds = chits.map((c) => c._id);

  // Collect S3 keys before the documents that reference them are deleted.
  const [bidderSessions, agentSessions, backups] = await Promise.all([
    BidderSignupSession.find({}).select('aadhaarPdfKey aadhaarXmlKey').lean(),
    AgentSignupSession.find({}).select('aadhaarPdfKey aadhaarXmlKey').lean(),
    AgentBackup.find({
      $or: [{ agentId: { $in: ids } }, { chitId: { $in: chitIds } }],
    })
      .select('storageKey')
      .lean(),
  ]);
  const kycKeys = collectKycKeys([
    ...targets,
    ...bidderSessions,
    ...agentSessions,
  ]);
  const backupKeys = backups
    .map((b) => b.storageKey)
    .filter((k): k is string => Boolean(k));

  const byUser = { userId: { $in: ids } };
  const filters = {
    installments: {
      $or: [
        { chitId: { $in: chitIds } },
        { bidderId: { $in: ids } },
        { recordedBy: { $in: ids } },
      ],
    },
    auctionRounds: {
      $or: [{ chitId: { $in: chitIds } }, { createdBy: { $in: ids } }],
    },
    agentReports: {
      $or: [
        { agentId: { $in: ids } },
        { reporterId: { $in: ids } },
        { chitId: { $in: chitIds } },
      ],
    },
    agentBackups: {
      $or: [{ agentId: { $in: ids } }, { chitId: { $in: chitIds } }],
    },
    promotionPdfs: {
      $or: [{ agentId: { $in: ids } }, { createdBy: { $in: ids } }],
    },
    calendarEvents: {
      $or: [
        { ownerId: { $in: ids } },
        { chitId: { $in: chitIds } },
        { createdBy: { $in: ids } },
      ],
    },
    accessLogs: {
      $or: [{ actorId: { $in: ids } }, { targetUserId: { $in: ids } }],
    },
  };

  if (DRY_RUN) {
    const counts = await Promise.all([
      Installment.countDocuments(filters.installments),
      AuctionRound.countDocuments(filters.auctionRounds),
      RefreshSession.countDocuments(byUser),
      OtpSession.countDocuments({ role: { $in: [...TARGET_ROLES] } }),
      AgentSignupSession.countDocuments({}),
      BidderSignupSession.countDocuments({}),
      SignupPaymentOrder.countDocuments({}),
      Invoice.countDocuments(byUser),
      AgentSubscription.countDocuments(byUser),
      SubscriptionPaymentOrder.countDocuments(byUser),
      AgentReport.countDocuments(filters.agentReports),
      AgentBackup.countDocuments(filters.agentBackups),
      PromotionPdf.countDocuments(filters.promotionPdfs),
      CalendarEvent.countDocuments(filters.calendarEvents),
      SensitiveDataAccessLog.countDocuments(filters.accessLogs),
    ]);
    const names = [
      'installments',
      'auctionRounds',
      'refreshSessions',
      'otpSessions',
      'agentSignupSessions',
      'bidderSignupSessions',
      'signupPayments',
      'invoices',
      'agentSubscriptions',
      'subscriptionPayments',
      'agentReports',
      'agentBackups',
      'promotionPdfs',
      'calendarEvents',
      'sensitiveAccessLogs',
    ];
    console.log('[DRY RUN] Would delete:', {
      users: targets.length,
      chits: chitIds.length,
      ...Object.fromEntries(names.map((n, i) => [n, counts[i]])),
      kycS3Files: kycKeys.length,
      backupS3Snapshots: backupKeys.length,
    });
    await mongoose.disconnect();
    return;
  }

  const results = await Promise.all([
    Installment.deleteMany(filters.installments),
    AuctionRound.deleteMany(filters.auctionRounds),
    RefreshSession.deleteMany(byUser),
    OtpSession.deleteMany({ role: { $in: [...TARGET_ROLES] } }),
    AgentSignupSession.deleteMany({}),
    BidderSignupSession.deleteMany({}),
    SignupPaymentOrder.deleteMany({}),
    Invoice.deleteMany(byUser),
    AgentSubscription.deleteMany(byUser),
    SubscriptionPaymentOrder.deleteMany(byUser),
    AgentReport.deleteMany(filters.agentReports),
    AgentBackup.deleteMany(filters.agentBackups),
    PromotionPdf.deleteMany(filters.promotionPdfs),
    CalendarEvent.deleteMany(filters.calendarEvents),
    SensitiveDataAccessLog.deleteMany(filters.accessLogs),
    Chit.deleteMany({ _id: { $in: chitIds } }),
    User.deleteMany({ _id: { $in: ids } }),
  ]);

  // Also strip dangling nominee links pointing to deleted users on remaining accounts.
  if (ids.length > 0) {
    await User.updateMany(
      { 'nominees.userId': { $in: ids } },
      { $pull: { nominees: { userId: { $in: ids } } } }
    );
  }

  // S3 last: a failed object delete must not leave DB rows behind.
  for (const key of kycKeys) {
    await kycMediaService.deleteObjectQuiet(key);
  }
  let backupsDeleted = 0;
  for (const key of backupKeys) {
    if (await deleteBackupSnapshot(key)) backupsDeleted += 1;
  }

  const names = [
    'installments',
    'auctionRounds',
    'refreshSessions',
    'otpSessions',
    'agentSignupSessions',
    'bidderSignupSessions',
    'signupPayments',
    'invoices',
    'agentSubscriptions',
    'subscriptionPayments',
    'agentReports',
    'agentBackups',
    'promotionPdfs',
    'calendarEvents',
    'sensitiveAccessLogs',
    'chits',
    'users',
  ];
  console.log('Deleted counts:', {
    ...Object.fromEntries(
      names.map((n, i) => [n, results[i].deletedCount ?? 0])
    ),
    kycS3FilesAttempted: kycKeys.length,
    backupS3SnapshotsDeleted: backupsDeleted,
  });

  const remaining = await User.aggregate([
    { $group: { _id: '$role', count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]);
  console.log('Remaining users by role:', remaining);

  await mongoose.disconnect();
}

cleanup().catch(async (err) => {
  console.error(err);
  try {
    await mongoose.disconnect();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
