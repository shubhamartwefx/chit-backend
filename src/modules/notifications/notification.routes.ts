import { Router } from 'express';
import { USER_ROLES } from '../../config/roles';
import {
  authenticate,
  authorize,
} from '../../middlewares/auth';
import { validate } from '../../middlewares/validate';
import { notificationController } from './notification.controller';
import {
  listInboxQuerySchema,
  notificationIdParamsSchema,
} from './notification.validation';

const router = Router();

router.use(
  authenticate,
  authorize(USER_ROLES.AGENT, USER_ROLES.BIDDER)
);

router.get(
  '/',
  validate(listInboxQuerySchema, 'query'),
  (req, res, next) => notificationController.listInbox(req, res, next)
);

router.get('/unread-count', (req, res, next) =>
  notificationController.unreadCount(req, res, next)
);

router.patch(
  '/:id/read',
  validate(notificationIdParamsSchema, 'params'),
  (req, res, next) => notificationController.markRead(req, res, next)
);

router.post('/clear', (req, res, next) =>
  notificationController.clearAll(req, res, next)
);

export default router;
