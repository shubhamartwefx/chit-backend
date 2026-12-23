import { conflict } from '../../common/errors';
import { USER_ROLES, type UserRole } from '../../config/roles';
import { User } from './user.model';

const ROLE_LABEL: Record<UserRole, string> = {
  [USER_ROLES.SUPER_ADMIN]: 'Super Admin',
  [USER_ROLES.BRANCH_STORE]: 'Branch Store',
  [USER_ROLES.AGENT]: 'Agent',
  [USER_ROLES.BIDDER]: 'Bidder',
};

export function roleDisplayName(role: string): string {
  return ROLE_LABEL[role as UserRole] ?? role;
}

/**
 * One Aadhaar may create at most one account per role.
 * The same Aadhaar can still be used once as agent and once as bidder.
 */
export async function assertAadhaarFingerprintAvailable(
  aadhaarFingerprint: string,
  role: UserRole
): Promise<void> {
  const existing = await User.findOne({ aadhaarFingerprint, role })
    .select('_id role')
    .lean();

  if (existing) {
    throw conflict(
      `A user with role ${roleDisplayName(existing.role)} is already created with this Aadhaar number.`
    );
  }
}
