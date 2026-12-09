import { z } from 'zod';
import { addressObjectSchema } from '../../common/address';
import { ROLE_URL_SLUGS } from '../../config/roles';

export const roleParamSchema = z.object({
  role: z.enum(ROLE_URL_SLUGS as [string, ...string[]]),
});

const phoneFields = {
  countryCode: z.string().min(1).default('+91'),
  phone: z
    .string()
    .min(10)
    .max(15)
    .regex(/^\d+$/, 'Phone must contain digits only'),
};

const optionalAadhaar = z.preprocess(
  (val) => (val === '' || val === null || val === undefined ? undefined : val),
  z
    .string()
    .regex(/^\d{12}$/, 'Aadhaar must be exactly 12 digits')
    .optional()
);

/**
 * Login credentials.
 * Agent / bidder / super-admin may omit aadhaarNumber (phone + OTP only).
 * Other roles must provide aadhaarNumber (enforced in service).
 * preferOtp: agent + super-admin — request/verify SMS OTP even when TOTP is enabled (recovery).
 */
export const requestOtpSchema = z.object({
  ...phoneFields,
  aadhaarNumber: optionalAadhaar,
  preferOtp: z.boolean().optional(),
});

export const verifyOtpSchema = z.object({
  ...phoneFields,
  aadhaarNumber: optionalAadhaar,
  otp: z.string().regex(/^\d{6}$/, 'OTP must be exactly 6 digits'),
  preferOtp: z.boolean().optional(),
});

export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;

export const verify2faSchema = z.object({
  ...phoneFields,
  aadhaarNumber: optionalAadhaar,
  totp: z
    .string()
    .regex(/^\d{6}$/, 'Authenticator code must be exactly 6 digits'),
});

export type Verify2faInput = z.infer<typeof verify2faSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(20).max(512),
});

export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

const pinSchema = z.string().regex(/^\d{6}$/, 'PIN must be exactly 6 digits');
const totpCodeSchema = z
  .string()
  .regex(/^\d{6}$/, 'Authenticator code must be exactly 6 digits');

const otpCodeSchema = z
  .string()
  .regex(/^\d{6}$/, 'OTP must be exactly 6 digits');

export const securityConfigureSchema = z
  .object({
    method: z.enum(['totp', 'screen_lock', 'biometric']),
    enabled: z.boolean(),
    pin: pinSchema.optional(),
    currentPin: pinSchema.optional(),
    totp: totpCodeSchema.optional(),
    otp: otpCodeSchema.optional(),
    webauthnResponse: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.method === 'totp' && val.enabled === false) {
      const hasTotp = Boolean(val.totp);
      const hasOtp = Boolean(val.otp);
      if (hasTotp === hasOtp) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'Provide exactly one of authenticator code (totp) or SMS OTP (otp) to disable 2FA',
          path: hasTotp && hasOtp ? ['otp'] : ['totp'],
        });
      }
    }
  });

export type SecurityConfigureInput = z.infer<typeof securityConfigureSchema>;

export const securityUnlockSchema = z
  .object({
    method: z.enum(['pin', 'totp', 'biometric']),
    pin: pinSchema.optional(),
    totp: totpCodeSchema.optional(),
    webauthnResponse: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.method === 'pin' && !val.pin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'PIN is required',
        path: ['pin'],
      });
    }
    if (val.method === 'totp' && !val.totp) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Authenticator code is required',
        path: ['totp'],
      });
    }
  });

export type SecurityUnlockInput = z.infer<typeof securityUnlockSchema>;

export const updateProfileSchema = z
  .object({
    phone2: z
      .string()
      .max(15)
      .regex(/^$|^\d+$/, 'Phone must contain digits only')
      .optional(),
    companyName: z.string().trim().max(120).nullable().optional(),
    currentAddress: addressObjectSchema.nullable().optional(),
    nomineeUserIds: z
      .array(z.string().regex(/^[a-f\d]{24}$/i, 'Invalid user id'))
      .max(2)
      .optional(),
  })
  .refine(
    (val) =>
      val.phone2 !== undefined ||
      val.companyName !== undefined ||
      val.currentAddress !== undefined ||
      val.nomineeUserIds !== undefined,
    {
      message:
        'Provide at least one of phone2, companyName, currentAddress, or nomineeUserIds',
    }
  );

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const nomineeSearchQuerySchema = z.object({
  q: z.string().min(10).max(24),
});

export type NomineeSearchQuery = z.infer<typeof nomineeSearchQuerySchema>;
