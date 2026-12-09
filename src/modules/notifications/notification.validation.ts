import { z } from 'zod';
import {
  NOTIFICATION_AUDIENCE_FILTERS,
  NOTIFICATION_AUDIENCE_ROLES,
  NOTIFICATION_LANGUAGES,
} from './notification.model';

const objectIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'Invalid id');

const optionalUrl = z.preprocess(
  (val) => (val === '' || val === null || val === undefined ? undefined : val),
  z.string().trim().max(1000).optional()
);

export const createNotificationSchema = z.object({
  audienceRole: z.enum([
    NOTIFICATION_AUDIENCE_ROLES.AGENT,
    NOTIFICATION_AUDIENCE_ROLES.BIDDER,
  ]),
  title: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(2000),
  language: z.enum([
    NOTIFICATION_LANGUAGES.EN,
    NOTIFICATION_LANGUAGES.KN,
    NOTIFICATION_LANGUAGES.TA,
    NOTIFICATION_LANGUAGES.FR,
  ]),
  /** Matches SA "Send To" dropdown values. */
  users: z.enum([
    NOTIFICATION_AUDIENCE_FILTERS.ALL,
    NOTIFICATION_AUDIENCE_FILTERS.ENGLISH_USERS,
    NOTIFICATION_AUDIENCE_FILTERS.KANNADA_USERS,
    NOTIFICATION_AUDIENCE_FILTERS.TAMIL_USERS,
  ]),
  imageUrl: optionalUrl,
  videoLink: optionalUrl,
  redirectLink: optionalUrl,
});

export type CreateNotificationInput = z.infer<typeof createNotificationSchema>;

export const updateNotificationSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    message: z.string().trim().min(1).max(2000).optional(),
    language: z
      .enum([
        NOTIFICATION_LANGUAGES.EN,
        NOTIFICATION_LANGUAGES.KN,
        NOTIFICATION_LANGUAGES.TA,
        NOTIFICATION_LANGUAGES.FR,
      ])
      .optional(),
    users: z
      .enum([
        NOTIFICATION_AUDIENCE_FILTERS.ALL,
        NOTIFICATION_AUDIENCE_FILTERS.ENGLISH_USERS,
        NOTIFICATION_AUDIENCE_FILTERS.KANNADA_USERS,
        NOTIFICATION_AUDIENCE_FILTERS.TAMIL_USERS,
      ])
      .optional(),
    imageUrl: optionalUrl.nullable(),
    videoLink: optionalUrl.nullable(),
    redirectLink: optionalUrl.nullable(),
  })
  .refine(
    (val) =>
      val.title !== undefined ||
      val.message !== undefined ||
      val.language !== undefined ||
      val.users !== undefined ||
      val.imageUrl !== undefined ||
      val.videoLink !== undefined ||
      val.redirectLink !== undefined,
    { message: 'Provide at least one field to update' }
  );

export type UpdateNotificationInput = z.infer<typeof updateNotificationSchema>;

export const listCampaignsQuerySchema = z.object({
  audienceRole: z.enum([
    NOTIFICATION_AUDIENCE_ROLES.AGENT,
    NOTIFICATION_AUDIENCE_ROLES.BIDDER,
  ]),
});

export type ListCampaignsQuery = z.infer<typeof listCampaignsQuerySchema>;

export const notificationIdParamsSchema = z.object({
  id: objectIdSchema,
});

export const listInboxQuerySchema = z.object({
  filter: z.enum(['all', 'unread']).optional().default('all'),
});

export type ListInboxQuery = z.infer<typeof listInboxQuerySchema>;
