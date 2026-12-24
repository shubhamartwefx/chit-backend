import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../common/response';
import { nomineeChangeRequestService } from './nominee-change-request.service';
import type {
  CreateNomineeChangeRequestInput,
  ListNomineeChangeRequestsQuery,
  RejectNomineeChangeRequestInput,
} from './nominee-change-request.validation';

export class NomineeChangeRequestController {
  async createMine(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await nomineeChangeRequestService.createForUser(
        req.user!.sub,
        req.body as CreateNomineeChangeRequestInput
      );
      sendSuccess(res, data, 'Nominee change request submitted');
    } catch (err) {
      next(err);
    }
  }

  async getMine(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await nomineeChangeRequestService.getLatestForUser(
        req.user!.sub
      );
      sendSuccess(res, data, 'Nominee change request');
    } catch (err) {
      next(err);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await nomineeChangeRequestService.list(
        req.query as unknown as ListNomineeChangeRequestsQuery
      );
      sendSuccess(res, data, 'Nominee change requests');
    } catch (err) {
      next(err);
    }
  }

  async approve(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await nomineeChangeRequestService.approve(
        req.params.id as string,
        req.user!.sub
      );
      sendSuccess(res, data, 'Nominee change request approved');
    } catch (err) {
      next(err);
    }
  }

  async reject(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as RejectNomineeChangeRequestInput;
      const data = await nomineeChangeRequestService.reject(
        req.params.id as string,
        req.user!.sub,
        body.reviewNote
      );
      sendSuccess(res, data, 'Nominee change request rejected');
    } catch (err) {
      next(err);
    }
  }
}

export const nomineeChangeRequestController =
  new NomineeChangeRequestController();
