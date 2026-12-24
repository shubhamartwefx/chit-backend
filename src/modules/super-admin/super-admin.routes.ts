import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { API_STATUS } from '../../common/status';
import { PERMISSIONS, USER_ROLES } from '../../config/roles';
import {
  authenticate,
  authorize,
  authorizeIf,
  authorizePermission,
} from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import {
  canCreateBranchStoreUser,
  canCreateSuperAdminStaff,
  canListPlatformUsers,
  canRevealSensitiveData,
} from '../../config/rbac';
import { superAdminController } from './super-admin.controller';
import {
  assignBidderAgentSchema,
  createAgentSchema,
  createBidderSchema,
  createBranchStoreSchema,
  createDemoUserSchema,
  createStaffSchema,
  listDemoUsersQuerySchema,
  listUsersQuerySchema,
  resourceIdParamsSchema,
  platformSearchQuerySchema,
  updateStaffPermissionsSchema,
  updateStaffSchema,
  updateUserProfileSchema,
  userIdParamsSchema,
  userStatusActionSchema,
  byCityQuerySchema,
} from './super-admin.validation';
import { chitController } from '../chits/chit.controller';
import { chitIdParamsSchema } from '../chits/chit.validation';
import { subscriptionPlanController } from '../subscription-plans/subscription-plan.controller';
import {
  bulkUpsertSubscriptionPlansSchema,
  createSubscriptionPlanSchema,
  listSubscriptionPlansQuerySchema,
  subscriptionPlanIdParamsSchema,
  updateSubscriptionPlanSchema,
} from '../subscription-plans/subscription-plan.validation';
import { tutorialController } from '../tutorials/tutorial.controller';
import {
  createTutorialSchema,
  listTutorialsQuerySchema,
  tutorialIdParamsSchema,
  updateTutorialSchema,
} from '../tutorials/tutorial.validation';
import { listOperatorReportsQuerySchema } from '../operator-bidders/operator-bidder.validation';
import { sensitiveDataController } from '../sensitive-data/sensitive-data.controller';
import { revealSensitiveFieldSchema } from '../sensitive-data/sensitive-data.validation';
import { kycReviewController } from '../kyc-review/kyc-review.controller';
import {
  kycPendingListQuerySchema,
  kycRejectBodySchema,
} from '../kyc-review/kyc-review.validation';
import { nomineeChangeRequestController } from '../nominee-change-requests/nominee-change-request.controller';
import {
  listNomineeChangeRequestsQuerySchema,
  nomineeChangeRequestIdParamsSchema,
  rejectNomineeChangeRequestSchema,
} from '../nominee-change-requests/nominee-change-request.validation';
import { transactionController } from '../transactions/transaction.controller';
import { listTransactionsQuerySchema } from '../transactions/transaction.validation';
import { reportsController } from '../reports/reports.controller';
import { mediaController } from '../media/media.controller';
import {
  requireUploadedFile,
  uploadSingleImage,
} from '../media/media.middleware';
import { uploadMediaBodySchema } from '../media/media.validation';
import { brandingController } from '../branding/branding.controller';
import {
  brandingScopeParamsSchema,
  upsertBrandingSchema,
} from '../branding/branding.validation';
import { notificationController } from '../notifications/notification.controller';
import {
  createNotificationSchema,
  listCampaignsQuerySchema,
  notificationIdParamsSchema,
  updateNotificationSchema,
} from '../notifications/notification.validation';

const router = Router();

const REVEAL_WINDOW_MS = 15 * 60 * 1000;
const REVEAL_MAX_PER_WINDOW = 30;

/** Keyed per staff member (route runs after authenticate) to cap bulk harvesting. */
const revealLimiter = rateLimit({
  windowMs: REVEAL_WINDOW_MS,
  max: REVEAL_MAX_PER_WINDOW,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.sub ?? req.ip ?? 'unknown',
  message: {
    success: false,
    message: API_STATUS.RATE_LIMITED.message,
    code: API_STATUS.RATE_LIMITED.code,
  },
});

router.use(authenticate, authorize(USER_ROLES.SUPER_ADMIN));

router.get(
  '/dashboard',
  authorizeIf(canListPlatformUsers),
  (req, res, next) => superAdminController.dashboard(req, res, next)
);

router.get('/permissions', (req, res, next) =>
  superAdminController.getPermissionsCatalog(req, res, next)
);

router.get(
  '/search',
  authorizeIf(canListPlatformUsers),
  validate(platformSearchQuerySchema, 'query'),
  (req, res, next) => superAdminController.platformSearch(req, res, next)
);

router.post(
  '/branch-stores',
  authorizeIf(canCreateBranchStoreUser),
  validate(createBranchStoreSchema),
  (req, res, next) => superAdminController.createBranchStore(req, res, next)
);

router.get(
  '/branch-stores',
  authorizeIf(canListPlatformUsers),
  validate(listUsersQuerySchema, 'query'),
  (req, res, next) => superAdminController.listBranchStores(req, res, next)
);

router.get(
  '/branch-stores/:id',
  authorizeIf(canListPlatformUsers),
  validate(resourceIdParamsSchema, 'params'),
  (req, res, next) => superAdminController.getBranchStore(req, res, next)
);

router.patch(
  '/branch-stores/:id',
  authorizeIf(canCreateBranchStoreUser),
  validate(resourceIdParamsSchema, 'params'),
  validate(updateUserProfileSchema),
  (req, res, next) => superAdminController.updateBranchStore(req, res, next)
);

router.post(
  '/agents',
  authorizeIf(canCreateBranchStoreUser),
  validate(createAgentSchema),
  (req, res, next) => superAdminController.createAgent(req, res, next)
);

router.get(
  '/agents',
  authorizeIf(canListPlatformUsers),
  validate(listUsersQuerySchema, 'query'),
  (req, res, next) => superAdminController.listAgents(req, res, next)
);

router.get(
  '/agents/:id',
  authorizeIf(canListPlatformUsers),
  validate(resourceIdParamsSchema, 'params'),
  (req, res, next) => superAdminController.getAgent(req, res, next)
);

router.patch(
  '/agents/:id',
  authorizeIf(canCreateBranchStoreUser),
  validate(resourceIdParamsSchema, 'params'),
  validate(updateUserProfileSchema),
  (req, res, next) => superAdminController.updateAgent(req, res, next)
);

router.get(
  '/agents/:id/subscriptions',
  authorizeIf(canListPlatformUsers),
  validate(resourceIdParamsSchema, 'params'),
  (req, res, next) => superAdminController.getAgentSubscriptions(req, res, next)
);

router.get(
  '/agents/:id/reports',
  authorizeIf(canListPlatformUsers),
  validate(resourceIdParamsSchema, 'params'),
  (req, res, next) => superAdminController.listAgentReports(req, res, next)
);

router.post(
  '/bidders',
  authorizeIf(canCreateBranchStoreUser),
  validate(createBidderSchema),
  (req, res, next) => superAdminController.createBidder(req, res, next)
);

router.get(
  '/bidders',
  authorizeIf(canListPlatformUsers),
  validate(listUsersQuerySchema, 'query'),
  (req, res, next) => superAdminController.listBidders(req, res, next)
);

router.get(
  '/bidders/:id/reports',
  authorizeIf(canListPlatformUsers),
  validate(resourceIdParamsSchema, 'params'),
  (req, res, next) => superAdminController.listBidderReports(req, res, next)
);

router.patch(
  '/bidders/:id/assign-agent',
  authorizeIf(canCreateBranchStoreUser),
  validate(resourceIdParamsSchema, 'params'),
  validate(assignBidderAgentSchema),
  (req, res, next) => superAdminController.assignBidderToAgent(req, res, next)
);

router.get(
  '/bidders/:id',
  authorizeIf(canListPlatformUsers),
  validate(resourceIdParamsSchema, 'params'),
  (req, res, next) => superAdminController.getBidder(req, res, next)
);

router.patch(
  '/bidders/:id',
  authorizeIf(canCreateBranchStoreUser),
  validate(resourceIdParamsSchema, 'params'),
  validate(updateUserProfileSchema),
  (req, res, next) => superAdminController.updateBidder(req, res, next)
);

router.get(
  '/bidders/:id/subscriptions',
  authorizeIf(canListPlatformUsers),
  validate(resourceIdParamsSchema, 'params'),
  (req, res, next) =>
    superAdminController.getBidderSubscriptions(req, res, next)
);

router.get(
  '/reports',
  authorizeIf(canListPlatformUsers),
  validate(listOperatorReportsQuerySchema, 'query'),
  (req, res, next) => superAdminController.listReports(req, res, next)
);

router.post(
  '/staff',
  authorizeIf(canCreateSuperAdminStaff),
  validate(createStaffSchema),
  (req, res, next) => superAdminController.createStaff(req, res, next)
);

router.get(
  '/staff',
  authorizeIf((perms) =>
    canListPlatformUsers(perms) &&
    (canCreateSuperAdminStaff(perms) ||
      perms.includes(PERMISSIONS.PLATFORM.SUPER_ADMIN_MANAGER))
  ),
  validate(listUsersQuerySchema, 'query'),
  (req, res, next) => superAdminController.listStaff(req, res, next)
);

router.patch(
  '/staff/:userId/permissions',
  authorizeIf(canCreateSuperAdminStaff),
  validate(userIdParamsSchema, 'params'),
  validate(updateStaffPermissionsSchema),
  (req, res, next) => superAdminController.updateStaffPermissions(req, res, next)
);

router.get(
  '/staff/:userId',
  authorizeIf(canCreateSuperAdminStaff),
  validate(userIdParamsSchema, 'params'),
  (req, res, next) => superAdminController.getStaff(req, res, next)
);

router.patch(
  '/staff/:userId',
  authorizeIf(canCreateSuperAdminStaff),
  validate(userIdParamsSchema, 'params'),
  validate(updateStaffSchema),
  (req, res, next) => superAdminController.updateStaff(req, res, next)
);

router.post(
  '/staff/:userId/deactivate',
  authorizeIf(canCreateSuperAdminStaff),
  validate(userIdParamsSchema, 'params'),
  (req, res, next) => superAdminController.deactivateStaff(req, res, next)
);

/** @deprecated aliases — keep for backward compatibility */
router.post(
  '/admins',
  authorizeIf(canCreateBranchStoreUser),
  validate(createBranchStoreSchema),
  (req, res, next) => superAdminController.createAdmin(req, res, next)
);

router.get(
  '/admins',
  authorizeIf(canListPlatformUsers),
  validate(listUsersQuerySchema, 'query'),
  (req, res, next) => superAdminController.listAdmins(req, res, next)
);

router.post(
  '/users/:userId/reveal',
  authorizeIf(
    canRevealSensitiveData,
    'You do not have permission to reveal this data'
  ),
  revealLimiter,
  validate(userIdParamsSchema, 'params'),
  validate(revealSensitiveFieldSchema),
  (req, res, next) => sensitiveDataController.reveal(req, res, next)
);

router.post(
  '/users/:userId/block',
  authorizeIf(canCreateBranchStoreUser),
  validate(userIdParamsSchema, 'params'),
  validate(userStatusActionSchema),
  (req, res, next) => superAdminController.blockUser(req, res, next)
);

router.post(
  '/users/:userId/unblock',
  authorizeIf(canCreateBranchStoreUser),
  validate(userIdParamsSchema, 'params'),
  validate(userStatusActionSchema),
  (req, res, next) => superAdminController.unblockUser(req, res, next)
);

router.get(
  '/demo-users',
  authorizeIf(canListPlatformUsers),
  validate(listDemoUsersQuerySchema, 'query'),
  (req, res, next) => superAdminController.listDemoUsers(req, res, next)
);

router.post(
  '/demo-users',
  authorizeIf(canCreateBranchStoreUser),
  validate(createDemoUserSchema),
  (req, res, next) => superAdminController.createDemoUser(req, res, next)
);

router.delete(
  '/demo-users/:userId',
  authorizeIf(canCreateBranchStoreUser),
  validate(userIdParamsSchema, 'params'),
  (req, res, next) => superAdminController.deleteDemoUser(req, res, next)
);

router.get(
  '/kyc/pending',
  authorizeIf(canListPlatformUsers),
  validate(kycPendingListQuerySchema, 'query'),
  (req, res, next) =>
    kycReviewController.listPendingSuperAdmin(req, res, next)
);

router.get(
  '/kyc/rejected',
  authorizeIf(canListPlatformUsers),
  validate(kycPendingListQuerySchema, 'query'),
  (req, res, next) =>
    kycReviewController.listRejectedSuperAdmin(req, res, next)
);

router.get(
  '/users/:userId/kyc/documents',
  authorizeIf(canListPlatformUsers),
  validate(userIdParamsSchema, 'params'),
  (req, res, next) =>
    kycReviewController.getDocumentsSuperAdmin(req, res, next)
);

router.post(
  '/users/:userId/kyc/approve',
  authorizeIf(canCreateBranchStoreUser),
  validate(userIdParamsSchema, 'params'),
  (req, res, next) => kycReviewController.approveSuperAdmin(req, res, next)
);

router.post(
  '/users/:userId/kyc/reject',
  authorizeIf(canCreateBranchStoreUser),
  validate(userIdParamsSchema, 'params'),
  validate(kycRejectBodySchema),
  (req, res, next) => kycReviewController.rejectSuperAdmin(req, res, next)
);

router.get(
  '/nominee-change-requests',
  authorizeIf(canListPlatformUsers),
  validate(listNomineeChangeRequestsQuerySchema, 'query'),
  (req, res, next) => nomineeChangeRequestController.list(req, res, next)
);

router.post(
  '/nominee-change-requests/:id/approve',
  authorizeIf(canCreateBranchStoreUser),
  validate(nomineeChangeRequestIdParamsSchema, 'params'),
  (req, res, next) => nomineeChangeRequestController.approve(req, res, next)
);

router.post(
  '/nominee-change-requests/:id/reject',
  authorizeIf(canCreateBranchStoreUser),
  validate(nomineeChangeRequestIdParamsSchema, 'params'),
  validate(rejectNomineeChangeRequestSchema),
  (req, res, next) => nomineeChangeRequestController.reject(req, res, next)
);

router.get(
  '/subscription-plans',
  authorizeIf(canListPlatformUsers),
  validate(listSubscriptionPlansQuerySchema, 'query'),
  (req, res, next) => subscriptionPlanController.list(req, res, next)
);

router.post(
  '/subscription-plans',
  authorizeIf(canCreateBranchStoreUser),
  validate(createSubscriptionPlanSchema),
  (req, res, next) => subscriptionPlanController.create(req, res, next)
);

router.put(
  '/subscription-plans',
  authorizeIf(canCreateBranchStoreUser),
  validate(bulkUpsertSubscriptionPlansSchema),
  (req, res, next) => subscriptionPlanController.bulkUpsert(req, res, next)
);

router.patch(
  '/subscription-plans/:id',
  authorizeIf(canCreateBranchStoreUser),
  validate(subscriptionPlanIdParamsSchema, 'params'),
  validate(updateSubscriptionPlanSchema),
  (req, res, next) => subscriptionPlanController.update(req, res, next)
);

router.delete(
  '/subscription-plans/:id',
  authorizeIf(canCreateBranchStoreUser),
  validate(subscriptionPlanIdParamsSchema, 'params'),
  (req, res, next) => subscriptionPlanController.remove(req, res, next)
);

router.get(
  '/tutorials',
  authorizeIf(canListPlatformUsers),
  validate(listTutorialsQuerySchema, 'query'),
  (req, res, next) => tutorialController.list(req, res, next)
);

router.post(
  '/tutorials',
  authorizeIf(canCreateBranchStoreUser),
  validate(createTutorialSchema),
  (req, res, next) => tutorialController.create(req, res, next)
);

router.get(
  '/tutorials/:id',
  authorizeIf(canListPlatformUsers),
  validate(tutorialIdParamsSchema, 'params'),
  (req, res, next) => tutorialController.getById(req, res, next)
);

router.patch(
  '/tutorials/:id',
  authorizeIf(canCreateBranchStoreUser),
  validate(tutorialIdParamsSchema, 'params'),
  validate(updateTutorialSchema),
  (req, res, next) => tutorialController.update(req, res, next)
);

router.delete(
  '/tutorials/:id',
  authorizeIf(canCreateBranchStoreUser),
  validate(tutorialIdParamsSchema, 'params'),
  (req, res, next) => tutorialController.remove(req, res, next)
);

router.post(
  '/media/upload',
  authorizeIf(canCreateBranchStoreUser),
  uploadSingleImage,
  requireUploadedFile,
  validate(uploadMediaBodySchema),
  (req, res, next) => mediaController.upload(req, res, next)
);

router.get(
  '/notifications',
  authorizePermission(PERMISSIONS.NOTIFICATIONS.READ),
  validate(listCampaignsQuerySchema, 'query'),
  (req, res, next) => notificationController.listCampaigns(req, res, next)
);

router.post(
  '/notifications',
  authorizePermission(PERMISSIONS.NOTIFICATIONS.WRITE),
  validate(createNotificationSchema),
  (req, res, next) => notificationController.createCampaign(req, res, next)
);

router.post(
  '/notifications/upload-image',
  authorizePermission(PERMISSIONS.NOTIFICATIONS.WRITE),
  uploadSingleImage,
  requireUploadedFile,
  (req, res, next) => notificationController.uploadImage(req, res, next)
);

router.patch(
  '/notifications/:id',
  authorizePermission(PERMISSIONS.NOTIFICATIONS.WRITE),
  validate(notificationIdParamsSchema, 'params'),
  validate(updateNotificationSchema),
  (req, res, next) => notificationController.updateCampaign(req, res, next)
);

router.delete(
  '/notifications/:id',
  authorizePermission(PERMISSIONS.NOTIFICATIONS.WRITE),
  validate(notificationIdParamsSchema, 'params'),
  (req, res, next) => notificationController.deleteCampaign(req, res, next)
);

router.get(
  '/branding/:scope',
  authorizeIf(canListPlatformUsers),
  validate(brandingScopeParamsSchema, 'params'),
  (req, res, next) => brandingController.getByScope(req, res, next)
);

router.put(
  '/branding/:scope',
  authorizeIf(canCreateBranchStoreUser),
  validate(brandingScopeParamsSchema, 'params'),
  validate(upsertBrandingSchema),
  (req, res, next) => brandingController.upsert(req, res, next)
);

router.get(
  '/transactions',
  authorizeIf(canListPlatformUsers),
  validate(listTransactionsQuerySchema, 'query'),
  (req, res, next) => transactionController.list(req, res, next)
);

router.get(
  '/analytics/by-city',
  authorizeIf(canListPlatformUsers),
  validate(byCityQuerySchema, 'query'),
  (req, res, next) => reportsController.byCity(req, res, next)
);

router.post(
  '/chits/:id/block',
  authorizeIf(canCreateBranchStoreUser),
  validate(chitIdParamsSchema, 'params'),
  validate(userStatusActionSchema),
  (req, res, next) => chitController.block(req, res, next)
);

router.post(
  '/chits/:id/unblock',
  authorizeIf(canCreateBranchStoreUser),
  validate(chitIdParamsSchema, 'params'),
  validate(userStatusActionSchema),
  (req, res, next) => chitController.unblock(req, res, next)
);

export default router;
