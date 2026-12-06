import { Router } from 'express';
import { validate } from '../../middlewares/validate';
import { brandingController } from './branding.controller';
import { brandingScopeParamsSchema } from './branding.validation';

/** Public consumer read — no auth (login/splash screens). */
const router = Router();

router.get(
  '/:scope',
  validate(brandingScopeParamsSchema, 'params'),
  (req, res, next) => brandingController.getByScope(req, res, next)
);

export default router;
