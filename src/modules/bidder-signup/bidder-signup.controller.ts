import { NextFunction, Request, Response } from 'express';
import { API_MESSAGES } from '../../common/status';
import { sendSuccess, sendSuccessWithKey } from '../../common/response';
import { env } from '../../config/env';
import { bidderSignupService } from './bidder-signup.service';
import {
  CompleteRegistrationInput,
  DigilockerCallbackQuery,
  OfflineAadhaarInput,
  OfflineStartInput,
  OfflineVerifyPhoneOtpInput,
  RequestAadhaarOtpInput,
  SessionIdBody,
  VerifyAadhaarOtpInput,
} from './bidder-signup.validation';

export class BidderSignupController {
  async requestAadhaarOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await bidderSignupService.requestAadhaarOtp(
        req.body as RequestAadhaarOtpInput
      );
      sendSuccess(res, data, data.message ?? API_MESSAGES.OTP_SENT);
    } catch (err) {
      next(err);
    }
  }

  async resendAadhaarOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { sessionId } = req.body as SessionIdBody;
      const data = await bidderSignupService.resendAadhaarOtp(sessionId);
      sendSuccess(res, data, data.message ?? API_MESSAGES.OTP_SENT);
    } catch (err) {
      next(err);
    }
  }

  async verifyAadhaarOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await bidderSignupService.verifyAadhaarOtp(
        req.body as VerifyAadhaarOtpInput
      );
      sendSuccess(res, data, API_MESSAGES.AADHAAR_VERIFIED);
    } catch (err) {
      next(err);
    }
  }

  async startDigiLocker(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await bidderSignupService.startDigiLocker();
      sendSuccess(res, data, API_MESSAGES.DIGILOCKER_STARTED);
    } catch (err) {
      next(err);
    }
  }

  async digilockerCallback(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await bidderSignupService.digilockerCallback(
        req.query as unknown as DigilockerCallbackQuery
      );

      const accept = req.get('Accept') ?? '';
      if (accept.includes('application/json')) {
        sendSuccess(res, data, API_MESSAGES.AADHAAR_VERIFIED);
        return;
      }

      const redirect = new URL(env.DIGILOCKER_SUCCESS_REDIRECT_URL);
      redirect.searchParams.set('sessionId', data.sessionId);
      redirect.searchParams.set('status', data.status);
      res.redirect(302, redirect.toString());
    } catch (err) {
      next(err);
    }
  }

  async getSession(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await bidderSignupService.getSession(
        req.params.sessionId as string
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async completeRegistration(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await bidderSignupService.completeRegistration(
        req.body as CompleteRegistrationInput,
        {
          userAgent: req.get('user-agent') ?? undefined,
          ip: req.ip,
        }
      );
      sendSuccessWithKey(
        res,
        data,
        'CREATED',
        API_MESSAGES.BIDDER_REGISTERED
      );
    } catch (err) {
      next(err);
    }
  }

  async startOffline(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await bidderSignupService.startOffline(
        req.body as OfflineStartInput
      );
      sendSuccess(res, data, data.message ?? API_MESSAGES.OTP_SENT);
    } catch (err) {
      next(err);
    }
  }

  async resendOfflinePhoneOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { sessionId } = req.body as SessionIdBody;
      const data = await bidderSignupService.resendOfflinePhoneOtp(sessionId);
      sendSuccess(res, data, data.message ?? API_MESSAGES.OTP_SENT);
    } catch (err) {
      next(err);
    }
  }

  async verifyOfflinePhoneOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await bidderSignupService.verifyOfflinePhoneOtp(
        req.body as OfflineVerifyPhoneOtpInput
      );
      sendSuccess(res, data, 'Phone verified successfully');
    } catch (err) {
      next(err);
    }
  }

  async captureOfflineAadhaar(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await bidderSignupService.captureOfflineAadhaar(
        req.body as OfflineAadhaarInput
      );
      sendSuccess(res, data, 'Aadhaar details saved');
    } catch (err) {
      next(err);
    }
  }

  async uploadOfflinePdf(req: Request, res: Response, next: NextFunction) {
    try {
      const sessionId = String(req.body.sessionId ?? '');
      const pdfPassword = String(req.body.pdfPassword ?? '');
      const data = await bidderSignupService.uploadOfflinePdf({
        sessionId,
        pdfPassword,
        file: req.file!,
      });
      sendSuccess(res, data, 'Aadhaar PDF uploaded');
    } catch (err) {
      next(err);
    }
  }

  async uploadOfflineXml(req: Request, res: Response, next: NextFunction) {
    try {
      const sessionId = String(req.body.sessionId ?? '');
      const data = await bidderSignupService.uploadOfflineXml({
        sessionId,
        file: req.file!,
      });
      sendSuccess(res, data, 'Aadhaar XML uploaded');
    } catch (err) {
      next(err);
    }
  }

  async confirmOfflineDocs(req: Request, res: Response, next: NextFunction) {
    try {
      const { sessionId } = req.body as SessionIdBody;
      const data = await bidderSignupService.confirmOfflineDocs(sessionId);
      sendSuccess(res, data, 'Offline KYC documents confirmed');
    } catch (err) {
      next(err);
    }
  }
}
export const bidderSignupController = new BidderSignupController();
