import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { API_STATUS } from '../../common/status';
import { authenticate } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import { z } from 'zod';
import {
  requireKycUploadedFile,
  uploadKycPdf,
  uploadKycXml,
} from '../kyc-media';
import { kycResubmitController } from './kyc-resubmit.controller';

const router = Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: API_STATUS.RATE_LIMITED.message,
    code: API_STATUS.RATE_LIMITED.code,
  },
});

const pdfFieldsSchema = z.object({
  pdfPassword: z.string().min(1).max(128),
});

router.use(authenticate, limiter);

router.post(
  '/upload-pdf',
  uploadKycPdf,
  requireKycUploadedFile,
  validate(pdfFieldsSchema),
  (req, res, next) => kycResubmitController.uploadPdf(req, res, next)
);

router.post(
  '/upload-xml',
  uploadKycXml,
  requireKycUploadedFile,
  (req, res, next) => kycResubmitController.uploadXml(req, res, next)
);

router.post('/confirm', (req, res, next) =>
  kycResubmitController.confirm(req, res, next)
);

export default router;
