import { AppError } from '../../../common/errors';
import type { IVerifiedAadhaarProfile } from '../types';
import { findRoot, getAttr, parseXml } from './uidai-xml';

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null;
  return value as Record<string, unknown>;
}

function pickString(...values: unknown[]): string {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (v != null && typeof v !== 'object' && String(v).trim()) {
      return String(v).trim();
    }
  }
  return '';
}

function genderLabel(raw: string): string {
  const g = raw.trim().toUpperCase();
  if (g === 'M' || g === 'MALE') return 'Male';
  if (g === 'F' || g === 'FEMALE') return 'Female';
  if (g === 'T' || g === 'O' || g === 'TRANSGENDER') return 'Other';
  return raw || 'Other';
}

function formatDob(raw: string): string {
  // UIDAI often uses YYYY-MM-DD; app stores DD/MM/YYYY in mock profiles.
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return raw;
}

function findUidData(parsed: Record<string, unknown>): Record<string, unknown> | null {
  const roots = [
    findRoot(parsed, [
      'OfflinePaperlessKyc',
      'offlinePaperlessKyc',
      'KycRes',
      'Resp',
      'AuthRes',
    ]),
    parsed,
  ];
  for (const root of roots) {
    const r = asRecord(root);
    if (!r) continue;
    const uidData =
      asRecord(r.UidData) ||
      asRecord(r.uidData) ||
      asRecord(asRecord(r.KycRes)?.UidData) ||
      asRecord(asRecord(r.OfflinePaperlessKyc)?.UidData);
    if (uidData) return uidData;

    // Nested CertificateData / Poi / Poa sometimes at top level after decrypt
    if (r.Poi || r.Poa || r.poi || r.poa) return r;
  }
  return null;
}

/**
 * Base64 JPEG from the `<Pht>` element of an Aadhaar offline XML, or null when
 * absent/unreadable. Display-only: callers must not persist or log it.
 */
export function extractEkycPhotoBase64(kycXml: string): string | null {
  try {
    const uidData = findUidData(parseXml(kycXml));
    if (!uidData) return null;

    // Accept `Pht`, `pht`, `PHT` and namespaced variants such as `ns2:Pht`.
    const photoKey = Object.keys(uidData).find((key) =>
      /(^|:)pht$/i.test(key)
    );
    const raw = photoKey ? uidData[photoKey] : undefined;
    const text =
      typeof raw === 'string'
        ? raw
        : asRecord(raw) && typeof asRecord(raw)?.['#text'] === 'string'
          ? (asRecord(raw)?.['#text'] as string)
          : '';

    // Drop whitespace and an optional `data:image/...;base64,` prefix.
    const cleaned = text.replace(/\s+/g, '').replace(/^data:[^,]*,/i, '');
    if (cleaned.length <= 100) return null;

    // Check only the leading chunk (like the web panel's parser) so a single
    // stray character further in does not discard the whole photo.
    return /^[A-Za-z0-9+/=]+$/.test(cleaned.slice(0, 50)) ? cleaned : null;
  } catch {
    return null;
  }
}

/**
 * Map UIDAI eKYC XML (plain or already decrypted) to sealed profile shape.
 */
export function mapEkycXmlToProfile(
  kycXml: string,
  aadhaarLast4: string
): IVerifiedAadhaarProfile {
  let parsed: Record<string, unknown>;
  try {
    parsed = parseXml(kycXml);
  } catch {
    throw new AppError(
      'Aadhaar verification failed. Try again later.',
      502,
      'AADHAAR_UPSTREAM_ERROR'
    );
  }

  const uidData = findUidData(parsed);
  if (!uidData) {
    throw new AppError(
      'Aadhaar verification failed. Try again later.',
      502,
      'AADHAAR_UPSTREAM_ERROR',
      { reason: 'missing_uid_data' }
    );
  }

  const poi =
    asRecord(uidData.Poi) ||
    asRecord(uidData.poi) ||
    asRecord(uidData.POI) ||
    {};
  const poa =
    asRecord(uidData.Poa) ||
    asRecord(uidData.poa) ||
    asRecord(uidData.POA) ||
    {};

  const fullName = pickString(
    getAttr(poi, 'name'),
    poi.name,
    getAttr(uidData, 'name')
  );
  const gender = genderLabel(
    pickString(getAttr(poi, 'gender'), poi.gender, 'O')
  );
  const dateOfBirth = formatDob(
    pickString(getAttr(poi, 'dob'), poi.dob, getAttr(poi, 'dobt'))
  );

  const careof = pickString(
    getAttr(poa, 'careof'),
    getAttr(poa, 'co'),
    poa.careof,
    poa.co
  );
  const house = pickString(getAttr(poa, 'house'), poa.house);
  const street = pickString(getAttr(poa, 'street'), poa.street);
  const loc = pickString(getAttr(poa, 'loc'), poa.loc);
  const landmark = pickString(getAttr(poa, 'lm'), getAttr(poa, 'landmark'), poa.lm);
  const vtc = pickString(getAttr(poa, 'vtc'), poa.vtc);
  const subdist = pickString(getAttr(poa, 'subdist'), poa.subdist);
  const dist = pickString(getAttr(poa, 'dist'), poa.dist);
  const state = pickString(getAttr(poa, 'state'), poa.state);
  const pc = pickString(getAttr(poa, 'pc'), poa.pc, getAttr(poa, 'pincode'));
  const country = pickString(getAttr(poa, 'country'), poa.country, 'India');

  const streetLine = [careof, house, street, loc, landmark, vtc, subdist]
    .filter(Boolean)
    .join(', ');

  if (!fullName || !dateOfBirth) {
    throw new AppError(
      'Aadhaar verification failed. Try again later.',
      502,
      'AADHAAR_UPSTREAM_ERROR',
      { reason: 'incomplete_kyc' }
    );
  }

  return {
    fullName,
    gender,
    dateOfBirth,
    aadhaarAddress: {
      street: streetLine || dist || '—',
      city: dist || vtc || '—',
      state: state || '—',
      pincode: pc || '000000',
      country: country || 'India',
    },
    aadhaarLast4,
  };
}
