import { publishToRooms, REALTIME_ROOMS } from '../../realtime/io';

export const NOTIFICATION_EVENTS = {
  NEW: 'notification:new',
  READ: 'notification:read',
  CLEARED: 'notification:cleared',
  REMOVED: 'notification:removed',
  UPDATED: 'notification:updated',
  UNREAD_COUNT: 'notification:unread-count',
  CAMPAIGN_CHANGED: 'campaign:changed',
} as const;

export type CampaignChangeAction = 'created' | 'updated' | 'deleted';

/** Socket fan-out for notification changes. Every helper no-ops without a realtime publisher. */
export const notificationEvents = {
  emitNew(userId: string, notification: unknown): void {
    publishToRooms(REALTIME_ROOMS.user(userId), NOTIFICATION_EVENTS.NEW, {
      notification,
    });
  },

  emitRead(userId: string, id: string): void {
    publishToRooms(REALTIME_ROOMS.user(userId), NOTIFICATION_EVENTS.READ, { id });
  },

  emitCleared(userId: string): void {
    publishToRooms(REALTIME_ROOMS.user(userId), NOTIFICATION_EVENTS.CLEARED, {});
  },

  emitRemoved(userIds: string[], campaignId: string): void {
    publishToRooms(
      userIds.map((id) => REALTIME_ROOMS.user(id)),
      NOTIFICATION_EVENTS.REMOVED,
      { campaignId }
    );
  },

  /** Campaign content (title, message, media) changed; clients should refetch. */
  emitUpdated(userIds: string[], campaignId: string): void {
    publishToRooms(
      userIds.map((id) => REALTIME_ROOMS.user(id)),
      NOTIFICATION_EVENTS.UPDATED,
      { campaignId }
    );
  },

  emitUnreadCount(userId: string, count: number): void {
    publishToRooms(REALTIME_ROOMS.user(userId), NOTIFICATION_EVENTS.UNREAD_COUNT, {
      count,
    });
  },

  emitCampaignChanged(payload: {
    action: CampaignChangeAction;
    audienceRole: string;
    campaign: unknown;
  }): void {
    publishToRooms(
      REALTIME_ROOMS.notificationAdmins,
      NOTIFICATION_EVENTS.CAMPAIGN_CHANGED,
      payload
    );
  },
};
