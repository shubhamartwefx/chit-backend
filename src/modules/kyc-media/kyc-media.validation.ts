export const KYC_S3_PREFIX = {
  pdf: 'aadhar_uploads/pdf_uploads/',
  xml: 'aadhar_uploads/xml_uploads/',
} as const;

export type KycDocKind = keyof typeof KYC_S3_PREFIX;

export const KYC_UPLOAD_MAX_BYTES = 1 * 1024 * 1024;

export const ALLOWED_PDF_MIME_TYPES = ['application/pdf'] as const;

export const ALLOWED_XML_MIME_TYPES = [
  'application/xml',
  'text/xml',
] as const;

export type KycSignupRole = 'agent' | 'bidder';
