export const API_STATUS = {
  OK: {
    httpStatus: 200,
    code: 'OK',
    message: 'Request completed successfully',
  },
  CREATED: {
    httpStatus: 201,
    code: 'CREATED',
    message: 'Resource created successfully',
  },
  BAD_REQUEST: {
    httpStatus: 400,
    code: 'BAD_REQUEST',
    message: 'The request could not be processed',
  },
  UNAUTHORIZED: {
    httpStatus: 401,
    code: 'UNAUTHORIZED',
    message: 'Authentication required',
  },
  ACCESS_DENIED: {
    httpStatus: 403,
    code: 'ACCESS_DENIED',
    message: 'Access denied',
  },
  ACCOUNT_BLOCKED: {
    httpStatus: 403,
    code: 'ACCOUNT_BLOCKED',
    message: 'Account blocked',
  },
  INSUFFICIENT_PERMISSIONS: {
    httpStatus: 403,
    code: 'INSUFFICIENT_PERMISSIONS',
    message: 'Insufficient permissions for this action',
  },
  NOT_FOUND: {
    httpStatus: 404,
    code: 'NOT_FOUND',
    message: 'Resource not found',
  },
  CONFLICT: {
    httpStatus: 409,
    code: 'CONFLICT',
    message: 'Resource conflict',
  },
  SENSITIVE_DATA_NOT_ON_FILE: {
    httpStatus: 409,
    code: 'SENSITIVE_DATA_NOT_ON_FILE',
    message:
      'This value is not on file yet. It is captured on the user’s next login with Aadhaar.',
  },
  RATE_LIMITED: {
    httpStatus: 429,
    code: 'RATE_LIMITED',
    message: 'Too many requests. Try again later.',
  },
  INTERNAL_ERROR: {
    httpStatus: 500,
    code: 'INTERNAL_ERROR',
    message: 'Internal server error',
  },
  AADHAAR_INVALID: {
    httpStatus: 400,
    code: 'AADHAAR_INVALID',
    message: 'Enter a valid Aadhaar number',
  },
  AADHAAR_NOT_ACTIVE: {
    httpStatus: 400,
    code: 'AADHAAR_NOT_ACTIVE',
    message: 'This Aadhaar cannot be used for verification',
  },
  AADHAAR_OTP_INVALID: {
    httpStatus: 401,
    code: 'AADHAAR_OTP_INVALID',
    message: 'Invalid OTP',
  },
  AADHAAR_TXN_MISMATCH: {
    httpStatus: 401,
    code: 'AADHAAR_TXN_MISMATCH',
    message: 'OTP session mismatch. Request a new OTP.',
  },
  AADHAAR_TS_INVALID: {
    httpStatus: 400,
    code: 'AADHAAR_TS_INVALID',
    message: 'Aadhaar request timestamp is invalid. Try again.',
  },
  AADHAAR_DUPLICATE_REQUEST: {
    httpStatus: 409,
    code: 'AADHAAR_DUPLICATE_REQUEST',
    message: 'Duplicate Aadhaar request. Request a new OTP.',
  },
  AADHAAR_CONFIG_ERROR: {
    httpStatus: 502,
    code: 'AADHAAR_CONFIG_ERROR',
    message: 'Aadhaar verification is not configured correctly',
  },
  AADHAAR_LICENSE_ERROR: {
    httpStatus: 502,
    code: 'AADHAAR_LICENSE_ERROR',
    message: 'Aadhaar license configuration error',
  },
  AADHAAR_CRYPTO_ERROR: {
    httpStatus: 502,
    code: 'AADHAAR_CRYPTO_ERROR',
    message: 'Aadhaar encryption error',
  },
  AADHAAR_CHANNEL_UNAUTHORIZED: {
    httpStatus: 502,
    code: 'AADHAAR_CHANNEL_UNAUTHORIZED',
    message: 'Aadhaar channel is not authorized',
  },
  AADHAAR_SIGNATURE_FAILED: {
    httpStatus: 502,
    code: 'AADHAAR_SIGNATURE_FAILED',
    message: 'Aadhaar request signature failed',
  },
  AADHAAR_OTP_NOT_LICENSED: {
    httpStatus: 502,
    code: 'AADHAAR_OTP_NOT_LICENSED',
    message: 'OTP verification is not allowed for this license',
  },
  AADHAAR_UPSTREAM_ERROR: {
    httpStatus: 502,
    code: 'AADHAAR_UPSTREAM_ERROR',
    message: 'Aadhaar verification failed. Try again later.',
  },
} as const;

export type ApiStatusKey = keyof typeof API_STATUS;
export type ApiStatusCode = (typeof API_STATUS)[ApiStatusKey]['code'];

export type StatusDefinition = (typeof API_STATUS)[ApiStatusKey];

export const API_MESSAGES = {
  HEALTH_OK: 'Service is healthy',
  LOGIN_SUCCESS: 'Login successful',
  LOGOUT_SUCCESS:
    'Logged out successfully. Discard access and refresh tokens on the client.',
  LOGOUT_ALL_SUCCESS:
    'All sessions revoked. Discard tokens on every device and log in again.',
  TOKEN_REFRESHED: 'Access token refreshed successfully',
  OTP_SENT: 'OTP sent to registered phone number',
  AADHAAR_VERIFIED: 'Aadhaar verified successfully',
  DIGILOCKER_STARTED: 'DigiLocker authorization started',
  BIDDER_REGISTERED: 'Bidder registered successfully',
  AGENT_REGISTERED: 'Agent registered successfully',
  TWO_FA_SETUP: '2FA setup started. Confirm with a code from your authenticator app.',
  TWO_FA_ENABLED: '2FA enabled successfully',
  TWO_FA_DISABLED: '2FA disabled successfully',
  SECURITY_UPDATED: 'Security settings updated',
  SCREEN_LOCK_UPDATED: 'Screen lock settings updated',
  SCREEN_UNLOCKED: 'Screen unlocked successfully',
  PROFILE_UPDATED: 'Profile updated successfully',
  PREFERENCES_UPDATED: 'Preferences updated successfully',
  BIOMETRIC_UPDATED: 'Biometric settings updated',
  BRANCH_STORE_CREATED: 'Branch store user created successfully',
  AGENT_CREATED: 'Agent created successfully',
  BIDDER_CREATED: 'Bidder created successfully',
  BIDDER_UPDATED: 'Bidder updated successfully',
  STAFF_CREATED: 'Super admin staff created successfully',
  STAFF_PERMISSIONS_UPDATED: 'Staff permissions updated successfully',
  SENSITIVE_DATA_REVEALED: 'Sensitive data revealed',
  DIRECTORY_SEARCH_OK: 'Directory search completed',
  DIRECTORY_REPORTS_OK: 'Bidder reports fetched successfully',
  CHIT_CREATED: 'Chit created successfully',
  CHIT_UPDATED: 'Chit updated successfully',
  CHIT_DELETED: 'Chit deleted successfully',
  CHIT_BLOCKED: 'Chit blocked successfully',
  CHIT_UNBLOCKED: 'Chit unblocked successfully',
  CHIT_MEMBER_ADDED: 'Chit member added successfully',
  CHIT_MEMBER_UPDATED: 'Chit member updated successfully',
  CHIT_MEMBER_REMOVED: 'Chit member removed successfully',
  CHIT_MEMBER_TRANSFERRED: 'Chit tickets transferred successfully',
  CHIT_MEMBER_REPORTED: 'Bidder reported successfully',
  INSTALLMENT_RECORDED: 'Installment recorded successfully',
  INSTALLMENT_UPDATED: 'Installment updated successfully',
  MONTH_DETAIL_RECORDED: 'Month details recorded successfully',
  MONTH_SKIPPED: 'Month skipped successfully',
  AGENT_TAKEN_RECORDED: 'Agent taken recorded successfully',
  AUCTION_ROUND_CREATED: 'Auction round created successfully',
  AUCTION_ROUND_CLOSED: 'Auction round closed successfully',
  BID_PLACED: 'Bid placed successfully',
  CHIT_JOINED: 'Joined chit successfully',
  USER_BLOCKED: 'User blocked successfully',
  USER_UNBLOCKED: 'User unblocked successfully',
  SUBSCRIPTION_PURCHASED: 'Subscription plan purchased successfully',
  SUBSCRIPTION_UPGRADED: 'Subscription plan upgraded successfully',
  SUBSCRIPTION_ORDER_CREATED: 'Subscription payment order created',
  SUBSCRIPTION_ALREADY_SUBSCRIBED: 'This plan is already subscribed',
  SUBSCRIPTION_DOWNGRADE_BLOCKED:
    'Downgrade is not available while your current plan is active',
  SUBSCRIPTION_REQUIRED: 'Please subscribe to a plan to create a chit.',
  SUBSCRIPTION_LIMIT_REACHED: 'Please upgrade your plan to create chits',
  ROUTE_NOT_FOUND: 'Route not found',
} as const;

export type ApiMessageKey = keyof typeof API_MESSAGES;

const statusByCode = Object.values(API_STATUS).reduce(
  (acc, status) => {
    acc[status.code] = status;
    return acc;
  },
  {} as Record<ApiStatusCode, StatusDefinition>
);

export function getStatusByKey(key: ApiStatusKey): StatusDefinition {
  return API_STATUS[key];
}

export function getStatusByCode(code: string): StatusDefinition | undefined {
  return statusByCode[code as ApiStatusCode];
}

export function resolveMessage(
  key: ApiStatusKey,
  override?: string
): string {
  return override ?? API_STATUS[key].message;
}
