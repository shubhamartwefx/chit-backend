import { z } from 'zod';

export const MEDIA_PURPOSES = {
  AGENT_LOGO: 'agent_logo',
  BIDDER_APP_LOGO: 'bidder_app_logo',
  AGENT_LOGIN_IMAGE: 'agent_login_image',
  BIDDER_APP_SPLASH: 'bidder_app_splash',
  BIDDER_APP_ONBOARDING: 'bidder_app_onboarding',
  AGENT_BANNER: 'agent_banner',
  BIDDER_APP_BANNER: 'bidder_app_banner',
  NOTIFICATION: 'notification',
} as const;

export type MediaPurpose =
  (typeof MEDIA_PURPOSES)[keyof typeof MEDIA_PURPOSES];

export const MEDIA_PURPOSE_VALUES = Object.values(
  MEDIA_PURPOSES
) as MediaPurpose[];

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

const LOGO_MAX_BYTES = 1 * 1024 * 1024;
const BANNER_MAX_BYTES = 3 * 1024 * 1024;

const LOGO_PURPOSES: MediaPurpose[] = [
  MEDIA_PURPOSES.AGENT_LOGO,
  MEDIA_PURPOSES.BIDDER_APP_LOGO,
  MEDIA_PURPOSES.AGENT_LOGIN_IMAGE,
];

export function maxBytesForPurpose(purpose: MediaPurpose): number {
  return LOGO_PURPOSES.includes(purpose) ? LOGO_MAX_BYTES : BANNER_MAX_BYTES;
}

/** Absolute max for multer (largest allowed purpose). */
export const MEDIA_UPLOAD_ABSOLUTE_MAX_BYTES = BANNER_MAX_BYTES;

export const PURPOSE_PREFIX: Record<MediaPurpose, string> = {
  [MEDIA_PURPOSES.AGENT_LOGO]: 'logos/agent/',
  [MEDIA_PURPOSES.BIDDER_APP_LOGO]: 'logos/bidder-app/',
  [MEDIA_PURPOSES.AGENT_LOGIN_IMAGE]: 'logos/agent/login/',
  [MEDIA_PURPOSES.BIDDER_APP_SPLASH]: 'logos/bidder-app/splash/',
  [MEDIA_PURPOSES.BIDDER_APP_ONBOARDING]: 'logos/bidder-app/onboarding/',
  [MEDIA_PURPOSES.AGENT_BANNER]: 'banner-images/agent/',
  [MEDIA_PURPOSES.BIDDER_APP_BANNER]: 'banner-images/bidder-app/',
  [MEDIA_PURPOSES.NOTIFICATION]: 'notifications/',
};

export const MIME_TO_EXT: Record<AllowedImageMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const mediaPurposeSchema = z.enum(
  MEDIA_PURPOSE_VALUES as [MediaPurpose, ...MediaPurpose[]]
);

export const uploadMediaBodySchema = z.object({
  purpose: mediaPurposeSchema,
});

export type UploadMediaBodyInput = z.infer<typeof uploadMediaBodySchema>;
