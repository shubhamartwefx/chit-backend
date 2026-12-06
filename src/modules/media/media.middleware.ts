import multer from 'multer';
import { NextFunction, Request, Response } from 'express';
import { badRequest } from '../../common/errors';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MEDIA_UPLOAD_ABSOLUTE_MAX_BYTES,
} from './media.validation';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MEDIA_UPLOAD_ABSOLUTE_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (
      !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.mimetype)
    ) {
      cb(
        badRequest(
          `Unsupported content type. Allowed: ${ALLOWED_IMAGE_MIME_TYPES.join(', ')}`
        )
      );
      return;
    }
    cb(null, true);
  },
});

export const uploadSingleImage = upload.single('file');

/** Ensure multer produced a file before the controller runs. */
export function requireUploadedFile(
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
