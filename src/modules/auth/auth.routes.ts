import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { API_STATUS } from '../../common/status';
import { authenticate, rejectIfBlocked } from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import agentSignupRoutes from '../agent-signup/agent-signup.routes';
import bidderSignupRoutes from '../bidder-signup/bidder-signup.routes';
import signupPaymentRoutes from '../signup-payment/signup-payment.routes';
import userPreferencesRoutes from '../user-preferences/user-preferences.routes';
import { registerTutorialsController } from '../offline-signup/register-tutorials.controller';
import kycResubmitRoutes from '../kyc-resubmit/kyc-resubmit.routes';
import { listTutorialsQuerySchema } from '../tutorials/tutorial.validation';
import { authController } from './auth.controller';
import { nomineeChangeRequestController } from '../nominee-change-requests/nominee-change-request.controller';
import { createNomineeChangeRequestSchema } from '../nominee-change-requests/nominee-change-request.validation';
import {
  nomineeSearchQuerySchema,
  refreshTokenSchema,
  requestOtpSchema,
  roleParamSchema,
  securityConfigureSchema,
  securityUnlockSchema,
  updateProfileSchema,
  verify2faSchema,
  verifyOtpSchema,
} from './auth.validation';

const router = Router();

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: API_STATUS.RATE_LIMITED.message,
    code: API_STATUS.RATE_LIMITED.code,
  },
});

const refreshLimiter = rateLimit({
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

router.use('/bidder/register', bidderSignupRoutes);
router.use('/agent/register', agentSignupRoutes);
router.use('/payments', signupPaymentRoutes);
router.use('/preferences', userPreferencesRoutes);
router.use('/kyc/resubmit', kycResubmitRoutes);

router.get(
  '/register/tutorials',
  validate(listTutorialsQuerySchema, 'query'),
  (req, res, next) => registerTutorialsController.list(req, res, next)
);

router.post(
  '/refresh',
  refreshLimiter,
  validate(refreshTokenSchema),
  (req, res, next) => authController.refresh(req, res, next)
);

router.get('/me', authenticate, (req, res, next) =>
  authController.me(req, res, next)
);

router.patch(
  '/profile',
  authenticate,
  rejectIfBlocked,
  validate(updateProfileSchema),
  (req, res, next) => authController.updateProfile(req, res, next)
);

router.get(
  '/profile/nominee-search',
  authenticate,
  validate(nomineeSearchQuerySchema, 'query'),
  (req, res, next) => authController.searchNominees(req, res, next)
);

router.get(
  '/profile/nominee-change-requests/me',
  authenticate,
  (req, res, next) => nomineeChangeRequestController.getMine(req, res, next)
);

router.post(
  '/profile/nominee-change-requests',
  authenticate,
  rejectIfBlocked,
  validate(createNomineeChangeRequestSchema),
  (req, res, next) => nomineeChangeRequestController.createMine(req, res, next)
);

router.post('/logout', authenticate, (req, res, next) =>
  authController.logout(req, res, next)
);

router.post('/logout-all', authenticate, (req, res, next) =>
  authController.logoutAll(req, res, next)
);

router.get('/security', authenticate, (req, res, next) =>
  authController.securityStatus(req, res, next)
);

router.post(
  '/security',
  authenticate,
  rejectIfBlocked,
  validate(securityConfigureSchema),
  (req, res, next) => authController.securityConfigure(req, res, next)
);

router.post('/security/request-disable-otp', authenticate, otpLimiter, (req, res, next) =>
  authController.requestDisable2faOtp(req, res, next)
);

router.post(
  '/security/unlock',
  authenticate,
  validate(securityUnlockSchema),
  (req, res, next) => authController.securityUnlock(req, res, next)
);

router.post(
  '/:role/request-otp',
  otpLimiter,
  validate(roleParamSchema, 'params'),
  validate(requestOtpSchema),
  (req, res, next) => authController.requestOtp(req, res, next)
);

router.post(
  '/:role/verify-otp',
  otpLimiter,
  validate(roleParamSchema, 'params'),
  validate(verifyOtpSchema),
  (req, res, next) => authController.verifyOtp(req, res, next)
);

router.post(
  '/:role/verify-2fa',
  otpLimiter,
  validate(roleParamSchema, 'params'),
  validate(verify2faSchema),
  (req, res, next) => authController.verify2fa(req, res, next)
);

export default router;
