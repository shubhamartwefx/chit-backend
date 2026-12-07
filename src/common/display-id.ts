import { USER_ROLES, UserRole } from '../config/roles';

export type DisplayIdPrefix = 'CHIT' | 'BD' | 'AGN' | 'BR' | 'SA';

/**
 * Uniform public display codes.
 * Format: `{PREFIX}-{XXXX}-{XXXX}` from the last 8 hex/digit chars of the source id.
 * Full Mongo ids / chitCodes remain the system identity for APIs and storage.
 * Parsers still accept the legacy spaced form `{PREFIX}-{XXXX} {XXXX}`.
 */
export function formatDisplayId(
  raw: string | null | undefined,
  prefix: DisplayIdPrefix
): string {
  const body = String(raw || '')
    .replace(/[^a-fA-F0-9]/g, '')
    .slice(-8)
    .toUpperCase()
    .padStart(8, '0');
  return `${prefix}-${body.slice(0, 4)}-${body.slice(4)}`;
}

/** Prefer unique chitCode digits; fall back to Mongo id. */
export function formatChitDisplayId(
  chitCode?: string | null,
  mongoId?: string | null
): string {
  const code = (chitCode || '').trim();
  if (code) {
    const digits = code.replace(/\D/g, '');
    if (digits.length >= 8) {
      return formatDisplayId(digits, 'CHIT');
    }
  }
  return formatDisplayId(mongoId || '', 'CHIT');
}

export function formatAgentDisplayId(mongoId: string | null | undefined): string {
  return formatDisplayId(mongoId, 'AGN');
}

export function formatBidderDisplayId(mongoId: string | null | undefined): string {
  return formatDisplayId(mongoId, 'BD');
}

export function formatBranchDisplayId(mongoId: string | null | undefined): string {
  return formatDisplayId(mongoId, 'BR');
}

export function formatUserDisplayId(
  mongoId: string,
  role: UserRole | string
): string {
  switch (role) {
    case USER_ROLES.BIDDER:
    case 'bidder':
      return formatBidderDisplayId(mongoId);
    case USER_ROLES.BRANCH_STORE:
    case 'branch_store':
      return formatBranchDisplayId(mongoId);
    case USER_ROLES.SUPER_ADMIN:
    case 'super_admin':
      return formatDisplayId(mongoId, 'SA');
    case USER_ROLES.AGENT:
    case 'agent':
    default:
      return formatAgentDisplayId(mongoId);
  }
}

/**
 * Extract the 8-char suffix from a display id for Mongo `_id` suffix matching.
 * Accepts `BD-XXXX-XXXX`, `BD-XXXX XXXX`, `AGN-…`, `AG-…`, bare `XXXX-XXXX` / `XXXX XXXX`.
 */
export function parseDisplayIdSuffix(raw: string): string | null {
  const q = raw.trim();
  const match =
    /^(?:(?:CHIT|AGN|AG|BD|BR|SA)[- ]?)?([a-f0-9]{4})[- ]?([a-f0-9]{4})$/i.exec(
      q
    );
  if (!match) return null;
  return `${match[1]}${match[2]}`.toLowerCase();
}

export function parseDisplayIdPrefix(
  raw: string
): 'CHIT' | 'AGN' | 'BD' | 'BR' | 'SA' | null {
  const match = /^(CHIT|AGN|AG|BD|BR|SA)[- ]/i.exec(raw.trim());
  if (!match) return null;
  const p = match[1].toUpperCase();
  if (p === 'AG') return 'AGN';
  return p as 'CHIT' | 'AGN' | 'BD' | 'BR' | 'SA';
}
