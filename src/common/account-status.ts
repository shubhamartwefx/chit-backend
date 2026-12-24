import { USER_ROLES, USER_STATUS, UserRole, UserStatus } from '../config/constants';
import { accessDenied, accountBlocked } from './errors';

const FALLBACK_BLOCK_REASON = 'Account blocked by administrator.';

export interface AccountStatusCheck {
  status: UserStatus;
  statusReason?: string | null;
  /** When present, blocked bidders and agents may still obtain a session (locked dashboard). */
  role?: UserRole | string;
  verificationMethod?: string | null;
  kycReviewStatus?: string | null;
}

/** Offline KYC rejected users may log in to re-upload documents. */
export function isOfflineKycRejectedResubmit(account: AccountStatusCheck): boolean {
  return (
    account.status === USER_STATUS.INACTIVE &&
    account.verificationMethod === 'offline' &&
    account.kycReviewStatus === 'rejected'
  );
}

/**
 * Reject inactive accounts at login/refresh.
 * Blocked bidders and agents may sign in so the FE can show a locked dashboard.
 * Offline KYC-rejected users may sign in to resubmit documents.
 * Other roles stay locked out at login when blocked/inactive.
 */
export function assertAccountCanAuthenticate(
  account: AccountStatusCheck
): void {
  if (account.status === USER_STATUS.BLOCKED) {
    if (
      account.role === USER_ROLES.BIDDER ||
      account.role === USER_ROLES.AGENT
    ) {
      return;
    }
    throw accountBlocked(
      account.statusReason?.trim() || FALLBACK_BLOCK_REASON
    );
  }
  if (isOfflineKycRejectedResubmit(account)) {
    return;
  }
  if (account.status !== USER_STATUS.ACTIVE) {
    throw accessDenied('Your account is inactive. Contact support.');
  }
}

/**
 * Reject inactive accounts; allow blocked through bearer auth so /me can
 * return status. Offline KYC-rejected users are also allowed for resubmit.
 * Use assertNotBlocked on mutating routes.
 */
export function assertAccountActiveOrBlocked(
  account: AccountStatusCheck
): void {
  if (account.status === USER_STATUS.BLOCKED) {
    return;
  }
  if (isOfflineKycRejectedResubmit(account)) {
    return;
  }
  if (account.status !== USER_STATUS.ACTIVE) {
    throw accessDenied('Your account is inactive. Contact support.');
  }
}

/** Reject blocked accounts on write operations. */
export function assertNotBlocked(account: AccountStatusCheck): void {
  if (account.status === USER_STATUS.BLOCKED) {
    throw accountBlocked(
      account.statusReason?.trim() || FALLBACK_BLOCK_REASON
    );
  }
}
