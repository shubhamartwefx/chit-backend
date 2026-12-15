export { kycMediaService, KycMediaService } from './kyc-media.service';
export {
  uploadKycPdf,
  uploadKycXml,
  requireKycUploadedFile,
} from './kyc-media.middleware';
export {
  KYC_S3_PREFIX,
  KYC_UPLOAD_MAX_BYTES,
  ALLOWED_PDF_MIME_TYPES,
  ALLOWED_XML_MIME_TYPES,
} from './kyc-media.validation';
export type { KycDocKind, KycSignupRole } from './kyc-media.validation';
