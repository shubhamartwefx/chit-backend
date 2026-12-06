import { z } from 'zod';
import {
  BRANDING_LIMITS,
  BRANDING_SCOPE_VALUES,
  BrandingScope,
} from './branding.model';

const optionalUrl = z
  .string()
  .trim()
  .max(BRANDING_LIMITS.URL)
  .refine((v) => v === '' || /^https?:\/\//i.test(v), {
    message: 'Must be an http(s) URL',
  });

const bannerSchema = z.object({
  imageUrl: optionalUrl,
  title: z.string().trim().max(BRANDING_LIMITS.TITLE).optional().default(''),
  linkUrl: optionalUrl.optional().default(''),
  active: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().optional().default(0),
});

const onboardingSchema = z.object({
  imageUrl: optionalUrl,
  title: z.string().trim().max(BRANDING_LIMITS.TITLE).optional().default(''),
  body: z.string().trim().max(BRANDING_LIMITS.BODY).optional().default(''),
  sortOrder: z.coerce.number().int().optional().default(0),
});

const splashSchema = z
  .object({
    imageUrl: optionalUrl.optional().default(''),
    backgroundColor: z
      .string()
      .trim()
      .max(BRANDING_LIMITS.COLOR)
      .optional()
      .default(''),
  })
  .optional();

export const brandingScopeParamsSchema = z.object({
  scope: z.enum(
    BRANDING_SCOPE_VALUES as [BrandingScope, ...BrandingScope[]]
  ),
});

export const upsertBrandingSchema = z.object({
  appName: z
    .string()
    .trim()
    .max(BRANDING_LIMITS.APP_NAME)
    .optional()
    .default(''),
  logoUrl: optionalUrl.optional().default(''),
  splash: splashSchema,
  loginImages: z
    .array(optionalUrl)
    .max(BRANDING_LIMITS.MAX_LOGIN_IMAGES)
    .optional()
    .default([]),
  showLogoOnLogin: z.boolean().optional().default(true),
  banners: z
    .array(bannerSchema)
    .max(BRANDING_LIMITS.MAX_BANNERS)
    .optional()
    .default([]),
  onboarding: z
    .array(onboardingSchema)
    .max(BRANDING_LIMITS.MAX_ONBOARDING)
    .optional()
    .default([]),
});

export type BrandingScopeParamsInput = z.infer<typeof brandingScopeParamsSchema>;
export type UpsertBrandingInput = z.infer<typeof upsertBrandingSchema>;
