import { NextFunction, Request, Response, Router } from 'express';
import { PERMISSIONS, USER_ROLES } from '../../config/roles';
import {
  authenticate,
  authorize,
  authorizePermission,
  rejectIfBlocked,
} from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import { sendSuccess } from '../../common/response';
import { agentController } from './agent.controller';
import {
  createOperatorBidderSchema,
  listOperatorBiddersQuerySchema,
  listOperatorReportsQuerySchema,
  operatorBidderIdParamsSchema,
  updateOperatorBidderSchema,
} from '../operator-bidders/operator-bidder.validation';
import { promotionPdfController } from '../promotion-pdfs/promotion-pdf.controller';
import {
  createPromotionPdfSchema,
  listPromotionPdfsQuerySchema,
  promotionPdfIdParamsSchema,
  updatePromotionPdfSchema,
} from '../promotion-pdfs/promotion-pdf.validation';
import { subscriptionPlanController } from '../subscription-plans/subscription-plan.controller';
import { listSubscriptionPlansQuerySchema } from '../subscription-plans/subscription-plan.validation';
import {
  agentSubscriptionController,
  agentSubscriptionService,
} from '../agent-subscriptions';
import {
  confirmAgentSubscriptionSchema,
  createAgentSubscriptionOrderSchema,
} from '../agent-subscriptions/agent-subscription.validation';
import { invoiceController } from '../invoices/invoice.controller';
import {
  invoiceIdParamsSchema,
  listInvoicesQuerySchema,
} from '../invoices/invoice.validation';
import { tutorialController } from '../tutorials/tutorial.controller';
import {
  listTutorialsQuerySchema,
  tutorialIdParamsSchema,
} from '../tutorials/tutorial.validation';
import { calendarEventController } from '../calendar-events/calendar-event.controller';
import {
  calendarEventIdParamsSchema,
  createCalendarEventSchema,
  listCalendarEventsQuerySchema,
  updateCalendarEventSchema,
} from '../calendar-events/calendar-event.validation';
import { kycReviewController } from '../kyc-review/kyc-review.controller';
import {
  kycRejectBodySchema,
  kycUserIdParamsSchema,
} from '../kyc-review/kyc-review.validation';
import { agentBackupController } from '../agent-backups';
import {
  agentBackupIdParamsSchema,
  createAgentBackupSchema,
  listAgentBackupsQuerySchema,
} from '../agent-backups/agent-backup.validation';

async function requireAgentActivePlan(
  req: Request,
  _res: Response,
  next: NextFunction
) {
  try {
    await agentSubscriptionService.assertHasActivePlan(req.user!.sub);
    next();
  } catch (err) {
    next(err);
  }
}

const router = Router();

router.use(authenticate, authorize(USER_ROLES.AGENT));

router.get('/health', (_req, res) => {
  sendSuccess(res, { module: 'agent', status: 'ready' }, 'Agent module OK');
});

router.get(
  '/bidders',
  authorizePermission(PERMISSIONS.BIDDERS.READ),
  validate(listOperatorBiddersQuerySchema, 'query'),
  (req, res, next) => agentController.listBidders(req, res, next)
);

router.post(
  '/bidders',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.BIDDERS.WRITE),
  validate(createOperatorBidderSchema),
  (req, res, next) => agentController.createBidder(req, res, next)
);

router.patch(
  '/bidders/:id',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.BIDDERS.WRITE),
  validate(operatorBidderIdParamsSchema, 'params'),
  validate(updateOperatorBidderSchema),
  (req, res, next) => agentController.updateBidder(req, res, next)
);

router.get(
  '/bidders/:id/reports',
  authorizePermission(PERMISSIONS.BIDDERS.READ),
  validate(operatorBidderIdParamsSchema, 'params'),
  (req, res, next) => agentController.listBidderReports(req, res, next)
);

router.get(
  '/bidders/:id',
  authorizePermission(PERMISSIONS.BIDDERS.READ),
  validate(operatorBidderIdParamsSchema, 'params'),
  (req, res, next) => agentController.getBidder(req, res, next)
);

router.get(
  '/kyc/pending',
  authorizePermission(PERMISSIONS.BIDDERS.READ),
  (req, res, next) => kycReviewController.listPendingAgent(req, res, next)
);

router.get(
  '/bidders/:userId/kyc/documents',
  authorizePermission(PERMISSIONS.BIDDERS.READ),
  validate(kycUserIdParamsSchema, 'params'),
  (req, res, next) => kycReviewController.getDocumentsAgent(req, res, next)
);

router.post(
  '/bidders/:userId/kyc/approve',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.BIDDERS.WRITE),
  validate(kycUserIdParamsSchema, 'params'),
  (req, res, next) => kycReviewController.approveAgent(req, res, next)
);

router.post(
  '/bidders/:userId/kyc/reject',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.BIDDERS.WRITE),
  validate(kycUserIdParamsSchema, 'params'),
  validate(kycRejectBodySchema),
  (req, res, next) => kycReviewController.rejectAgent(req, res, next)
);

router.get(
  '/reports',
  authorizePermission(PERMISSIONS.REPORTS.READ),
  validate(listOperatorReportsQuerySchema, 'query'),
  (req, res, next) => agentController.listReports(req, res, next)
);

router.get(
  '/reports-against-me',
  authorizePermission(PERMISSIONS.REPORTS.READ),
  (req, res, next) => agentController.listReportsAgainstMe(req, res, next)
);

router.get(
  '/subscription-plans',
  authorizePermission(PERMISSIONS.CHITS.READ),
  validate(listSubscriptionPlansQuerySchema, 'query'),
  (req, res, next) => subscriptionPlanController.list(req, res, next)
);

router.get('/subscriptions', (req, res, next) =>
  agentSubscriptionController.listHistory(req, res, next)
);

router.get('/subscriptions/current', (req, res, next) =>
  agentSubscriptionController.getCurrent(req, res, next)
);

router.post(
  '/subscriptions/create-order',
  rejectIfBlocked,
  validate(createAgentSubscriptionOrderSchema),
  (req, res, next) => agentSubscriptionController.createOrder(req, res, next)
);

router.post(
  '/subscriptions/confirm',
  rejectIfBlocked,
  validate(confirmAgentSubscriptionSchema),
  (req, res, next) => agentSubscriptionController.confirm(req, res, next)
);

router.get(
  '/invoices',
  validate(listInvoicesQuerySchema, 'query'),
  (req, res, next) => invoiceController.listMine(req, res, next)
);

router.get(
  '/invoices/:id',
  validate(invoiceIdParamsSchema, 'params'),
  (req, res, next) => invoiceController.getMine(req, res, next)
);

router.get(
  '/pdfs',
  authorizePermission(PERMISSIONS.CHITS.READ),
  validate(listPromotionPdfsQuerySchema, 'query'),
  (req, res, next) => promotionPdfController.list(req, res, next)
);

router.post(
  '/pdfs',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.CHITS.WRITE),
  validate(createPromotionPdfSchema),
  (req, res, next) => promotionPdfController.create(req, res, next)
);

router.get(
  '/pdfs/:id',
  authorizePermission(PERMISSIONS.CHITS.READ),
  validate(promotionPdfIdParamsSchema, 'params'),
  (req, res, next) => promotionPdfController.getById(req, res, next)
);

router.patch(
  '/pdfs/:id',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.CHITS.WRITE),
  validate(promotionPdfIdParamsSchema, 'params'),
  validate(updatePromotionPdfSchema),
  (req, res, next) => promotionPdfController.update(req, res, next)
);

router.delete(
  '/pdfs/:id',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.CHITS.WRITE),
  validate(promotionPdfIdParamsSchema, 'params'),
  (req, res, next) => promotionPdfController.remove(req, res, next)
);

router.get(
  '/tutorials',
  authorizePermission(PERMISSIONS.CHITS.READ),
  requireAgentActivePlan,
  validate(listTutorialsQuerySchema, 'query'),
  (req, res, next) => tutorialController.list(req, res, next)
);

router.get(
  '/tutorials/:id',
  authorizePermission(PERMISSIONS.CHITS.READ),
  requireAgentActivePlan,
  validate(tutorialIdParamsSchema, 'params'),
  (req, res, next) => tutorialController.getById(req, res, next)
);

router.get(
  '/calendar-events',
  authorizePermission(PERMISSIONS.CHITS.READ),
  validate(listCalendarEventsQuerySchema, 'query'),
  (req, res, next) => calendarEventController.list(req, res, next)
);

router.post(
  '/calendar-events',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.CHITS.WRITE),
  validate(createCalendarEventSchema),
  (req, res, next) => calendarEventController.create(req, res, next)
);

router.get(
  '/calendar-events/:id',
  authorizePermission(PERMISSIONS.CHITS.READ),
  validate(calendarEventIdParamsSchema, 'params'),
  (req, res, next) => calendarEventController.getById(req, res, next)
);

router.patch(
  '/calendar-events/:id',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.CHITS.WRITE),
  validate(calendarEventIdParamsSchema, 'params'),
  validate(updateCalendarEventSchema),
  (req, res, next) => calendarEventController.update(req, res, next)
);

router.delete(
  '/calendar-events/:id',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.CHITS.WRITE),
  validate(calendarEventIdParamsSchema, 'params'),
  (req, res, next) => calendarEventController.remove(req, res, next)
);

router.get(
  '/backups',
  authorizePermission(PERMISSIONS.CHITS.READ),
  validate(listAgentBackupsQuerySchema, 'query'),
  (req, res, next) => agentBackupController.list(req, res, next)
);

router.post(
  '/backups',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.CHITS.WRITE),
  validate(createAgentBackupSchema),
  (req, res, next) => agentBackupController.create(req, res, next)
);

router.get(
  '/backups/:id',
  authorizePermission(PERMISSIONS.CHITS.READ),
  validate(agentBackupIdParamsSchema, 'params'),
  (req, res, next) => agentBackupController.getById(req, res, next)
);

router.get(
  '/backups/:id/download.zip',
  authorizePermission(PERMISSIONS.CHITS.READ),
  validate(agentBackupIdParamsSchema, 'params'),
  (req, res, next) => agentBackupController.downloadZip(req, res, next)
);

router.get(
  '/backups/:id/download.pdf',
  authorizePermission(PERMISSIONS.CHITS.READ),
  validate(agentBackupIdParamsSchema, 'params'),
  (req, res, next) => agentBackupController.downloadPdf(req, res, next)
);

router.post(
  '/backups/:id/restore',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.CHITS.WRITE),
  validate(agentBackupIdParamsSchema, 'params'),
  (req, res, next) => agentBackupController.restore(req, res, next)
);

router.delete(
  '/backups/:id',
  rejectIfBlocked,
  authorizePermission(PERMISSIONS.CHITS.WRITE),
  validate(agentBackupIdParamsSchema, 'params'),
  (req, res, next) => agentBackupController.remove(req, res, next)
);

export default router;
