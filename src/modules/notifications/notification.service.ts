import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Types } from 'mongoose';
import { badRequest, notFound } from '../../common/errors';
import { env } from '../../config/env';
import { USER_ROLES, USER_STATUS } from '../../config/roles';
import { getS3Client } from '../media/s3.client';
import { MEDIA_PURPOSES, PURPOSE_PREFIX } from '../media/media.validation';
import { User } from '../users/user.model';
import {
  INotificationCampaignDocument,
  IUserNotificationDocument,
  NOTIFICATION_AUDIENCE_FILTERS,
  NOTIFICATION_AUDIENCE_ROLES,
  NOTIFICATION_CAMPAIGN_STATUS,
  NOTIFICATION_TYPES,
  NotificationAudienceFilter,
  NotificationAudienceRole,
  NotificationCampaign,
  NotificationType,
  USER_NOTIFICATION_KINDS,
  UserNotification,
  UserNotificationKind,
} from './notification.model';
import { notificationEvents } from './notification.events';
import {
  CreateNotificationInput,
  ListCampaignsQuery,
  ListInboxQuery,
  UpdateNotificationInput,
} from './notification.validation';

const LANGUAGE_LABEL: Record<string, string> = {
  en: 'English',
  kn: 'Kannada',
  ta: 'Tamil',
  fr: 'French',
};

const FILTER_LABEL: Record<NotificationAudienceFilter, string> = {
  [NOTIFICATION_AUDIENCE_FILTERS.ALL]: 'All',
  [NOTIFICATION_AUDIENCE_FILTERS.ENGLISH_USERS]: 'English Users',
  [NOTIFICATION_AUDIENCE_FILTERS.KANNADA_USERS]: 'Kannada Users',
  [NOTIFICATION_AUDIENCE_FILTERS.TAMIL_USERS]: 'Tamil Users',
};

/**
 * Language audience filters are reserved for when users carry a preferred
 * language. Until then every filter resolves to all active users of the role.
 */
function resolveAudienceFilter(
  _filter: NotificationAudienceFilter
): Record<string, unknown> {
  return {};
}

export function deriveNotificationType(input: {
  imageUrl?: string | null;
  videoLink?: string | null;
  redirectLink?: string | null;
}): {
  type: NotificationType;
  mediaUrl: string | null;
  link: string | null;
} {
  const imageUrl = input.imageUrl?.trim() || null;
  const videoLink = input.videoLink?.trim() || null;
  const redirectLink = input.redirectLink?.trim() || null;

  if (imageUrl) {
    return { type: NOTIFICATION_TYPES.IMAGE, mediaUrl: imageUrl, link: null };
  }
  if (videoLink) {
    return { type: NOTIFICATION_TYPES.VIDEO, mediaUrl: videoLink, link: null };
  }
  if (redirectLink) {
    return {
      type: NOTIFICATION_TYPES.LINK,
      mediaUrl: null,
      link: redirectLink,
    };
  }
  return { type: NOTIFICATION_TYPES.TEXT, mediaUrl: null, link: null };
}

export function formatRelativeTime(date: Date, now = new Date()): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? '' : 's'} ago`;
}

function audienceFilterLabel(
  filter: NotificationAudienceFilter,
  role: NotificationAudienceRole
): string {
  if (filter === NOTIFICATION_AUDIENCE_FILTERS.ALL) {
    return role === NOTIFICATION_AUDIENCE_ROLES.AGENT
      ? 'All Agent'
      : 'All Bidder';
  }
  return FILTER_LABEL[filter];
}

function toCampaignDto(doc: INotificationCampaignDocument) {
  return {
    id: doc._id.toString(),
    audienceRole: doc.audienceRole,
    title: doc.title,
    message: doc.message,
    language: {
      value: doc.language,
      label: LANGUAGE_LABEL[doc.language] ?? doc.language,
    },
    users: {
      value: doc.audienceFilter,
      label: audienceFilterLabel(doc.audienceFilter, doc.audienceRole),
    },
    imageUrl: doc.imageUrl ?? null,
    videoLink: doc.videoLink ?? null,
    redirectLink: doc.redirectLink ?? null,
    status: doc.status,
    createdBy: doc.createdBy.toString(),
    sentAt: doc.sentAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

type InboxCampaign = Pick<
  INotificationCampaignDocument,
  '_id' | 'title' | 'message' | 'imageUrl' | 'videoLink' | 'redirectLink'
>;

/**
 * Inbox rows only snapshot one media item (`type` + `mediaUrl`). When the live
 * campaign is available its current content wins, so image, video and link are
 * all delivered and super-admin edits show up without rewriting rows.
 */
function toInboxDto(
  doc: IUserNotificationDocument,
  campaign?: InboxCampaign | null
) {
  const imageUrl = campaign
    ? campaign.imageUrl?.trim() || null
    : doc.type === NOTIFICATION_TYPES.IMAGE
      ? doc.mediaUrl ?? null
      : null;
  const videoUrl = campaign
    ? campaign.videoLink?.trim() || null
    : doc.type === NOTIFICATION_TYPES.VIDEO
      ? doc.mediaUrl ?? null
      : null;
  const link = campaign ? campaign.redirectLink?.trim() || null : doc.link ?? null;
  const derived = campaign
    ? deriveNotificationType({
        imageUrl,
        videoLink: videoUrl,
        redirectLink: link,
      })
    : { type: doc.type, mediaUrl: doc.mediaUrl ?? null };

  return {
    id: doc._id.toString(),
    campaignId: doc.campaignId ? doc.campaignId.toString() : null,
    kind: doc.kind ?? USER_NOTIFICATION_KINDS.CAMPAIGN,
    title: campaign?.title ?? doc.title,
    message: campaign?.message ?? doc.message,
    time: formatRelativeTime(doc.createdAt),
    createdAt: doc.createdAt.toISOString(),
    read: Boolean(doc.readAt),
    type: derived.type,
    mediaUrl: derived.mediaUrl ?? undefined,
    imageUrl: imageUrl ?? undefined,
    videoUrl: videoUrl ?? undefined,
    link: link ?? undefined,
  };
}

const MEDIA_URL_TTL_SECONDS = 12 * 60 * 60;

/**
 * Notification images are stored in a private S3 bucket, so the stored public
 * URL returns 403. Hand inbox clients a time-limited signed URL instead.
 * Anything outside our `notifications/` prefix is returned unchanged.
 */
async function signMediaUrl(url: string | undefined): Promise<string | undefined> {
  if (!url) return url;
  const base = `${env.S3_PUBLIC_BASE_URL.replace(/\/+$/, '')}/`;
  if (!url.startsWith(base)) return url;
  const key = decodeURIComponent(url.slice(base.length).split('?')[0]);
  if (
    !key ||
    key.includes('..') ||
    !key.startsWith(PURPOSE_PREFIX[MEDIA_PURPOSES.NOTIFICATION])
  ) {
    return url;
  }
  try {
    return await getSignedUrl(
      getS3Client(),
      new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
      { expiresIn: MEDIA_URL_TTL_SECONDS }
    );
  } catch {
    return url;
  }
}

type InboxDto = ReturnType<typeof toInboxDto>;

async function withSignedMedia(dto: InboxDto): Promise<InboxDto> {
  const [imageUrl, mediaUrl] = await Promise.all([
    signMediaUrl(dto.imageUrl),
    dto.type === NOTIFICATION_TYPES.IMAGE
      ? signMediaUrl(dto.mediaUrl)
      : Promise.resolve(dto.mediaUrl),
  ]);
  return { ...dto, imageUrl, mediaUrl };
}

async function loadInboxCampaigns(
  rows: IUserNotificationDocument[]
): Promise<Map<string, InboxCampaign>> {
  const ids = [
    ...new Set(
      rows
        .map((row) => row.campaignId?.toString())
        .filter((id): id is string => Boolean(id))
    ),
  ];
  if (ids.length === 0) return new Map();
  const campaigns = await NotificationCampaign.find({
    _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
    deletedAt: null,
  }).select('title message imageUrl videoLink redirectLink');
  return new Map(campaigns.map((c) => [c._id.toString(), c as InboxCampaign]));
}

function campaignFor(
  row: IUserNotificationDocument,
  campaigns: Map<string, InboxCampaign>
): InboxCampaign | null {
  const id = row.campaignId?.toString();
  return id ? campaigns.get(id) ?? null : null;
}

/** Unread counts for many users in one aggregation (users with 0 are included). */
async function unreadCountsFor(userIds: Types.ObjectId[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>(userIds.map((id) => [id.toString(), 0]));
  if (userIds.length === 0) return counts;
  const rows = await UserNotification.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { userId: { $in: userIds }, clearedAt: null, readAt: null } },
    { $group: { _id: '$userId', count: { $sum: 1 } } },
  ]);
  for (const row of rows) counts.set(row._id.toString(), row.count);
  return counts;
}

async function emitUnreadCounts(userIds: Types.ObjectId[]): Promise<void> {
  const counts = await unreadCountsFor(userIds);
  for (const [userId, count] of counts) {
    notificationEvents.emitUnreadCount(userId, count);
  }
}

/** Realtime fan-out must never fail the REST mutation that triggered it. */
function runRealtime(task: () => Promise<void> | void): void {
  void Promise.resolve()
    .then(task)
    .catch((err) => console.warn('[notifications] realtime emit failed', err));
}

async function loadCampaign(id: string): Promise<INotificationCampaignDocument> {
  if (!Types.ObjectId.isValid(id)) throw notFound('Notification not found');
  const doc = await NotificationCampaign.findOne({
    _id: new Types.ObjectId(id),
    deletedAt: null,
  });
  if (!doc) throw notFound('Notification not found');
  return doc;
}

export class NotificationService {
  async listCampaigns(query: ListCampaignsQuery) {
    const rows = await NotificationCampaign.find({
      audienceRole: query.audienceRole,
      deletedAt: null,
    }).sort({ createdAt: -1 });

    return rows.map(toCampaignDto);
  }

  /**
   * Create campaign and fan-out inbox rows immediately.
   * Phase 2: after insert, push via FCM using DeviceTokens — see PHASE2_PUSH.md.
   */
  async create(createdBy: string, input: CreateNotificationInput) {
    const derived = deriveNotificationType(input);
    const sentAt = new Date();

    const campaign = await NotificationCampaign.create({
      audienceRole: input.audienceRole,
      title: input.title.trim(),
      message: input.message.trim(),
      language: input.language,
      audienceFilter: input.users,
      imageUrl: input.imageUrl?.trim() || null,
      videoLink: input.videoLink?.trim() || null,
      redirectLink: input.redirectLink?.trim() || null,
      status: NOTIFICATION_CAMPAIGN_STATUS.SENT,
      createdBy: new Types.ObjectId(createdBy),
      sentAt,
    });

    const recipients = await User.find({
      role: input.audienceRole,
      status: USER_STATUS.ACTIVE,
      ...resolveAudienceFilter(input.users),
    }).select('_id');

    let inserted: IUserNotificationDocument[] = [];
    if (recipients.length > 0) {
      const rows = recipients.map((user) => ({
        userId: user._id,
        campaignId: campaign._id,
        audienceRole: input.audienceRole,
        title: campaign.title,
        message: campaign.message,
        type: derived.type,
        mediaUrl: derived.mediaUrl,
        link: derived.link,
        readAt: null,
        clearedAt: null,
        createdAt: sentAt,
        updatedAt: sentAt,
      }));
      inserted = (await UserNotification.insertMany(rows, {
        ordered: false,
      })) as unknown as IUserNotificationDocument[];
    }

    const dto = {
      ...toCampaignDto(campaign),
      recipientCount: recipients.length,
    };

    runRealtime(async () => {
      if (inserted.length > 0) {
        // Same media for every recipient: sign once, reuse per row.
        const signed = await withSignedMedia(toInboxDto(inserted[0], campaign));
        for (const row of inserted) {
          notificationEvents.emitNew(row.userId.toString(), {
            ...toInboxDto(row, campaign),
            imageUrl: signed.imageUrl,
            mediaUrl: signed.mediaUrl,
          });
        }
      }
      await emitUnreadCounts(inserted.map((row) => row.userId));
      notificationEvents.emitCampaignChanged({
        action: 'created',
        audienceRole: campaign.audienceRole,
        campaign: dto,
      });
    });

    return dto;
  }

  async update(id: string, input: UpdateNotificationInput) {
    const campaign = await loadCampaign(id);

    if (input.title !== undefined) campaign.title = input.title.trim();
    if (input.message !== undefined) campaign.message = input.message.trim();
    if (input.language !== undefined) campaign.language = input.language;
    if (input.users !== undefined) campaign.audienceFilter = input.users;
    if (input.imageUrl !== undefined) {
      campaign.imageUrl =
        input.imageUrl === null ? null : input.imageUrl.trim() || null;
    }
    if (input.videoLink !== undefined) {
      campaign.videoLink =
        input.videoLink === null ? null : input.videoLink.trim() || null;
    }
    if (input.redirectLink !== undefined) {
      campaign.redirectLink =
        input.redirectLink === null
          ? null
          : input.redirectLink.trim() || null;
    }

    await campaign.save();
    // Inbox rows are not rewritten: listInbox reads the live campaign content.
    // Keep the row snapshot of title/message in sync for any other readers.
    await UserNotification.updateMany(
      { campaignId: campaign._id },
      { $set: { title: campaign.title, message: campaign.message } }
    );
    const dto = toCampaignDto(campaign);
    const campaignId = campaign._id.toString();
    runRealtime(async () => {
      const affectedUserIds = (await UserNotification.distinct('userId', {
        campaignId: campaign._id,
        clearedAt: null,
      })) as Types.ObjectId[];
      notificationEvents.emitUpdated(
        affectedUserIds.map((uid) => uid.toString()),
        campaignId
      );
      notificationEvents.emitCampaignChanged({
        action: 'updated',
        audienceRole: campaign.audienceRole,
        campaign: dto,
      });
    });
    return dto;
  }

  async remove(id: string) {
    const campaign = await loadCampaign(id);
    const now = new Date();
    campaign.deletedAt = now;
    await campaign.save();

    const affectedUserIds = (await UserNotification.distinct('userId', {
      campaignId: campaign._id,
      clearedAt: null,
    })) as Types.ObjectId[];

    await UserNotification.updateMany(
      { campaignId: campaign._id, clearedAt: null },
      { $set: { clearedAt: now } }
    );

    const campaignId = campaign._id.toString();
    runRealtime(async () => {
      notificationEvents.emitRemoved(
        affectedUserIds.map((uid) => uid.toString()),
        campaignId
      );
      await emitUnreadCounts(affectedUserIds);
      notificationEvents.emitCampaignChanged({
        action: 'deleted',
        audienceRole: campaign.audienceRole,
        campaign: { id: campaignId },
      });
    });

    return { id: campaignId, deleted: true };
  }

  async listInbox(userId: string, query: ListInboxQuery) {
    if (!Types.ObjectId.isValid(userId)) {
      throw badRequest('Invalid user');
    }

    const filter: Record<string, unknown> = {
      userId: new Types.ObjectId(userId),
      clearedAt: null,
    };
    if (query.filter === 'unread') {
      filter.readAt = null;
    }

    const rows = await UserNotification.find(filter).sort({ createdAt: -1 });
    const campaigns = await loadInboxCampaigns(rows);
    return Promise.all(
      rows.map((row) =>
        withSignedMedia(toInboxDto(row, campaignFor(row, campaigns)))
      )
    );
  }

  /**
   * One-off inbox entry not tied to a campaign (e.g. subscription expiry
   * reminders). Pushed live like campaign notifications.
   */
  async createSystemNotification(input: {
    userId: Types.ObjectId | string;
    audienceRole: NotificationAudienceRole;
    title: string;
    message: string;
    kind: UserNotificationKind;
  }) {
    const userId = new Types.ObjectId(input.userId.toString());
    const row = await UserNotification.create({
      userId,
      campaignId: null,
      kind: input.kind,
      audienceRole: input.audienceRole,
      title: input.title.trim().slice(0, 200),
      message: input.message.trim().slice(0, 2000),
      type: NOTIFICATION_TYPES.TEXT,
      mediaUrl: null,
      link: null,
      readAt: null,
      clearedAt: null,
    });
    const dto = toInboxDto(row);
    runRealtime(async () => {
      notificationEvents.emitNew(userId.toString(), dto);
      await emitUnreadCounts([userId]);
    });
    return dto;
  }

  async unreadCount(userId: string) {
    if (!Types.ObjectId.isValid(userId)) {
      throw badRequest('Invalid user');
    }
    const count = await UserNotification.countDocuments({
      userId: new Types.ObjectId(userId),
      clearedAt: null,
      readAt: null,
    });
    return { count };
  }

  async markRead(userId: string, notificationId: string) {
    if (!Types.ObjectId.isValid(notificationId)) {
      throw notFound('Notification not found');
    }
    const doc = await UserNotification.findOne({
      _id: new Types.ObjectId(notificationId),
      userId: new Types.ObjectId(userId),
      clearedAt: null,
    });
    if (!doc) throw notFound('Notification not found');

    if (!doc.readAt) {
      doc.readAt = new Date();
      await doc.save();
      const id = doc._id.toString();
      runRealtime(async () => {
        notificationEvents.emitRead(userId, id);
        await emitUnreadCounts([new Types.ObjectId(userId)]);
      });
    }
    const campaigns = await loadInboxCampaigns([doc]);
    return withSignedMedia(toInboxDto(doc, campaignFor(doc, campaigns)));
  }

  async clearAll(userId: string) {
    if (!Types.ObjectId.isValid(userId)) {
      throw badRequest('Invalid user');
    }
    const now = new Date();
    const result = await UserNotification.updateMany(
      { userId: new Types.ObjectId(userId), clearedAt: null },
      { $set: { clearedAt: now } }
    );
    runRealtime(() => {
      notificationEvents.emitCleared(userId);
      notificationEvents.emitUnreadCount(userId, 0);
    });
    return { cleared: result.modifiedCount };
  }
}

export const notificationService = new NotificationService();

/** Role constants re-exported for route guards. */
export const INBOX_ROLES = [USER_ROLES.AGENT, USER_ROLES.BIDDER] as const;
