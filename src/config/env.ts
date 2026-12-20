import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  PORT_FALLBACK_MAX_ATTEMPTS: z.coerce.number().default(10),
  API_VERSION: z.string().default('v1'),
  MONGODB_URI: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  /** Base64-encoded 32-byte key (AES-256-GCM) for revealable sensitive fields. */
  SENSITIVE_DATA_ENCRYPTION_KEY: z
    .string()
    .refine((value) => Buffer.from(value, 'base64').length === 32, {
      message: 'Must be a base64-encoded 32-byte key',
    }),
  /** @deprecated Prefer JWT_ACCESS_EXPIRES_IN; kept as fallback alias. */
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  /**
   * `embedded`: Socket.IO runs inside the API process (local dev, single box).
   * `external`: the API only publishes through Redis; sockets are served by the
   * separate `realtime-server` process.
   */
  REALTIME_MODE: z.enum(['embedded', 'external']).default('embedded'),
  /** e.g. redis://:password@127.0.0.1:6379 — required for `external` mode and the realtime server. */
  REDIS_URL: z.string().optional().default(''),
  REALTIME_PORT: z.coerce.number().default(4100),
  /** Bind address for the realtime server; use 127.0.0.1 when nginx runs on the same host. */
  REALTIME_HOST: z.string().default('0.0.0.0'),
  /** Login SMS OTP: `mock` (console) or `2factor` (2factor.in). */
  SMS_PROVIDER: z.enum(['mock', '2factor']).default('mock'),
  MOCK_OTP: z.string().length(6).default('123456'),
  /** Fixed 6-digit OTP used exclusively for `isDemo` accounts (skips SMS delivery). */
  DEMO_OTP: z.string().regex(/^\d{6}$/).default('123456'),
  OTP_EXPIRY_MINUTES: z.coerce.number().default(5),
  OTP_MAX_ATTEMPTS: z.coerce.number().default(5),
  TWOFACTOR_API_KEY: z.string().optional().default(''),
  TWOFACTOR_BASE_URL: z.string().default('https://2factor.in/API/V1'),
  /** Optional approved DLT/OTP template name on 2Factor. */
  TWOFACTOR_TEMPLATE_NAME: z.string().optional().default(''),
  SEED_SUPER_ADMIN_PHONE: z.string().default('9999999999'),
  SEED_SUPER_ADMIN_COUNTRY_CODE: z.string().default('+91'),
  SEED_SUPER_ADMIN_AADHAAR: z.string().default('123456789012'),
  SEED_SUPER_ADMIN_NAME: z.string().default('Saina Super Admin'),
  SIGNUP_SESSION_TTL_MINUTES: z.coerce.number().default(30),
  DIGILOCKER_PROVIDER: z.enum(['mock']).default('mock'),
  DIGILOCKER_CLIENT_ID: z.string().default('mock-digilocker-client'),
  DIGILOCKER_CLIENT_SECRET: z.string().default('mock-digilocker-secret'),
  DIGILOCKER_REDIRECT_URI: z
    .string()
    .default(
      'http://localhost:4000/api/v1/auth/bidder/register/digilocker/callback'
    ),
  DIGILOCKER_SUCCESS_REDIRECT_URL: z
    .string()
    .default('http://localhost:3000/auth/register'),
  DIGILOCKER_AGENT_REDIRECT_URI: z
    .string()
    .default(
      'http://localhost:4000/api/v1/auth/agent/register/digilocker/callback'
    ),
  DIGILOCKER_AGENT_SUCCESS_REDIRECT_URL: z
    .string()
    .default('http://localhost:3000/agent/register'),
  /**
   * Aadhaar KYC for signup: mock (local) or uidai (sandbox/prod OTP + eKYC).
   * Secrets (license key, cert paths) must never be logged or returned to clients.
   */
  AADHAAR_KYC_PROVIDER: z.enum(['mock', 'uidai']).default('mock'),
  UIDAI_OTP_BASE_URL: z
    .string()
    .default('https://apisandbox.uidai.gov.in/uidotpserver/2.5'),
  UIDAI_AUTH_BASE_URL: z
    .string()
    .default('https://apisandbox.uidai.gov.in/uidauthserver/2.5'),
  UIDAI_EKYC_BASE_URL: z
    .string()
    .default('https://apisandbox.uidai.gov.in/uidkycserver/kyc/2.5'),
  UIDAI_AUA_CODE: z.string().default('public'),
  UIDAI_SUB_AUA_CODE: z.string().default('public'),
  UIDAI_ASA_CODE: z.string().default('public'),
  UIDAI_LICENSE_KEY: z.string().optional().default(''),
  UIDAI_CI: z.string().default('20300811'),
  UIDAI_PUBLIC_CERT_PATH: z.string().optional().default(''),
  UIDAI_AUA_SIGNING_CERT_PATH: z.string().optional().default(''),
  UIDAI_AUA_SIGNING_KEY_PATH: z.string().optional().default(''),
  TOTP_ISSUER: z.string().default('Saina Chit Funds'),
  SCREEN_LOCK_INACTIVITY_MINUTES: z.coerce.number().default(5),
  WEBAUTHN_RP_ID: z.string().default('localhost'),
  WEBAUTHN_ORIGIN: z.string().default('http://localhost:3000'),
  WEBAUTHN_RP_NAME: z.string().default('Saina Chit Funds'),
  SIGNUP_FEE_AGENT: z.coerce.number().default(700),
  SIGNUP_FEE_BIDDER: z.coerce.number().default(300),
  PAYMENT_MODE: z.enum(['demo']).default('demo'),
  /** GST rate applied to invoices; listed prices are treated as tax-inclusive. */
  INVOICE_GST_PERCENT: z.coerce.number().min(0).max(100).default(18),
  SUBSCRIPTION_VALIDITY_DAYS: z.coerce.number().int().min(1).default(365),
  SUBSCRIPTION_GRACE_DAYS: z.coerce.number().int().min(0).default(30),
  SUBSCRIPTION_EXPIRING_SOON_DAYS: z.coerce.number().int().min(0).default(30),
  /** S3 branding media uploads (logos / banners). */
  AWS_REGION: z.string().default('ap-south-2'),
  AWS_ACCESS_KEY_ID: z.string().optional().default(''),
  AWS_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_BUCKET: z.string().default('chitfund-artwefx'),
  /** Public base URL for objects (CloudFront or S3 website/virtual-host URL). */
  S3_PUBLIC_BASE_URL: z
    .string()
    .default('https://chitfund-artwefx.s3.ap-south-2.amazonaws.com'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

if (parsed.data.REALTIME_MODE === 'external' && !parsed.data.REDIS_URL) {
  console.error('Invalid environment variables: REDIS_URL is required when REALTIME_MODE=external');
  process.exit(1);
}

export const env = parsed.data;
