import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../common/response';
import { USER_ROLES } from '../../config/roles';
import type { KycSignupRole } from '../kyc-media';
import { kycResubmitService } from './kyc-resubmit.service';

function roleFromUser(req: Request): KycSignupRole {
  return req.user?.role === USER_ROLES.AGENT ? 'agent' : 'bidder';
}

export class KycResubmitController {
  async uploadPdf(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kycResubmitService.uploadPdf({
        userId: req.user!.sub,
        role: roleFromUser(req),
        pdfPassword: String(req.body.pdfPassword ?? ''),
        file: req.file!,
      });
      sendSuccess(res, data, 'Aadhaar PDF uploaded');
    } catch (err) {
      next(err);
    }
  }

  async uploadXml(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kycResubmitService.uploadXml({
        userId: req.user!.sub,
        role: roleFromUser(req),
        file: req.file!,
      });
      sendSuccess(res, data, 'Aadhaar XML uploaded');
    } catch (err) {
      next(err);
    }
  }

  async confirm(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kycResubmitService.confirm(
        req.user!.sub,
        roleFromUser(req)
      );
      sendSuccess(res, data, data.message);
    } catch (err) {
      next(err);
    }
  }
}

export const kycResubmitController = new KycResubmitController();
