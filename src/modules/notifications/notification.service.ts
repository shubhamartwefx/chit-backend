import { Types } from 'mongoose';
import { badRequest, notFound } from '../../common/errors';
import { USER_ROLES, USER_STATUS } from '../../config/roles';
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
  UserNotification,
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

function toInboxDto(doc: IUserNotificationDocument) {
  return {
    id: doc._id.toString(),
    campaignId: doc.campaignId.toString(),
    title: doc.title,
    message: doc.message,
    time: formatRelativeTime(doc.createdAt),
    createdAt: doc.createdAt.toISOString(),
    read: Boolean(doc.readAt),
    type: doc.type,
    mediaUrl: doc.mediaUrl ?? undefined,
    link: doc.link ?? undefined,
  };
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
      for (const row of inserted) {
        notificationEvents.emitNew(row.userId.toString(), toInboxDto(row));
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
    // Metadata-only update — no re-fan-out of inbox rows.
    const dto = toCampaignDto(campaign);
    runRealtime(() =>
      notificationEvents.emitCampaignChanged({
        action: 'updated',
        audienceRole: campaign.audienceRole,
        campaign: dto,
      })
    );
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
    return rows.map(toInboxDto);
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
    return toInboxDto(doc);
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
