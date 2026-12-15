import multer from 'multer';
import { NextFunction, Request, Response } from 'express';
import { badRequest } from '../../common/errors';
import {
  ALLOWED_PDF_MIME_TYPES,
  ALLOWED_XML_MIME_TYPES,
  KYC_UPLOAD_MAX_BYTES,
} from './kyc-media.validation';

function createKycUpload(allowed: readonly string[]) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: KYC_UPLOAD_MAX_BYTES, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (!(allowed as readonly string[]).includes(file.mimetype)) {
        cb(
          badRequest(
            `Unsupported content type. Allowed: ${allowed.join(', ')}`
          )
        );
        return;
      }
      cb(null, true);
    },
  }).single('file');
}

export const uploadKycPdf = createKycUpload(ALLOWED_PDF_MIME_TYPES);
export const uploadKycXml = createKycUpload(ALLOWED_XML_MIME_TYPES);

export function requireKycUploadedFile(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.file) {
    next(badRequest('file is required'));
    return;
  }
  next();
}
