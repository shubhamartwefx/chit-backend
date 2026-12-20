import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../common/response';
import {
  KYC_REVIEWED_BY_ROLES,
  kycReviewService,
} from './kyc-review.service';
import {
  KycPendingListQueryInput,
  KycRejectBodyInput,
} from './kyc-review.validation';

export class KycReviewController {
  async listPendingSuperAdmin(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const query = req.query as unknown as KycPendingListQueryInput;
      const data = await kycReviewService.listPending({
        role: query.role,
        q: query.q,
      });
      sendSuccess(res, data, 'Pending KYC users');
    } catch (err) {
      next(err);
    }
  }

  async listRejectedSuperAdmin(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const query = req.query as unknown as KycPendingListQueryInput;
      const data = await kycReviewService.listRejected({
        role: query.role,
        q: query.q,
      });
      sendSuccess(res, data, 'Rejected KYC users');
    } catch (err) {
      next(err);
    }
  }

  async listPendingAgent(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kycReviewService.listPending({ role: 'bidder' });
      sendSuccess(res, data, 'Pending bidder KYC users');
    } catch (err) {
      next(err);
    }
  }

  async getDocumentsSuperAdmin(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const data = await kycReviewService.getDocuments(
        req.params.userId as string
      );
      sendSuccess(res, data, 'KYC documents');
    } catch (err) {
      next(err);
    }
  }

  async getDocumentsAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kycReviewService.getDocuments(
        req.params.userId as string,
        { bidderOnly: true }
      );
      sendSuccess(res, data, 'KYC documents');
    } catch (err) {
      next(err);
    }
  }

  async approveSuperAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kycReviewService.approve({
        userId: req.params.userId as string,
        reviewerId: req.user!.sub,
        reviewerRole: KYC_REVIEWED_BY_ROLES.SUPER_ADMIN,
      });
      sendSuccess(res, data, 'KYC approved');
    } catch (err) {
      next(err);
    }
  }

  async approveAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kycReviewService.approve({
        userId: req.params.userId as string,
        reviewerId: req.user!.sub,
        reviewerRole: KYC_REVIEWED_BY_ROLES.AGENT,
        bidderOnly: true,
      });
      sendSuccess(res, data, 'KYC approved');
    } catch (err) {
      next(err);
    }
  }

  async rejectSuperAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as KycRejectBodyInput;
      const data = await kycReviewService.reject({
        userId: req.params.userId as string,
        reviewerId: req.user!.sub,
        reviewerRole: KYC_REVIEWED_BY_ROLES.SUPER_ADMIN,
        reason: body.reason,
      });
      sendSuccess(res, data, 'KYC rejected');
    } catch (err) {
      next(err);
    }
  }

  async rejectAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as KycRejectBodyInput;
      const data = await kycReviewService.reject({
        userId: req.params.userId as string,
        reviewerId: req.user!.sub,
        reviewerRole: KYC_REVIEWED_BY_ROLES.AGENT,
        reason: body.reason,
        bidderOnly: true,
      });
      sendSuccess(res, data, 'KYC rejected');
    } catch (err) {
      next(err);
    }
  }
}

export const kycReviewController = new KycReviewController();
