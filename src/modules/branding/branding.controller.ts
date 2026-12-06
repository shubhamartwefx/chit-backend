import { NextFunction, Request, Response } from 'express';
import { sendSuccessWithKey } from '../../common/response';
import { brandingService } from './branding.service';
import {
  BrandingScopeParamsInput,
  UpsertBrandingInput,
} from './branding.validation';

export class BrandingController {
  async getByScope(req: Request, res: Response, next: NextFunction) {
    try {
      const { scope } = req.params as unknown as BrandingScopeParamsInput;
      const data = await brandingService.getByScope(scope);
      res.setHeader('Cache-Control', 'public, max-age=60');
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async upsert(req: Request, res: Response, next: NextFunction) {
    try {
      const { scope } = req.params as unknown as BrandingScopeParamsInput;
      const data = await brandingService.upsert(
        scope,
        req.user!.sub,
        req.body as UpsertBrandingInput
      );
      sendSuccessWithKey(res, data, 'OK', 'Branding updated');
    } catch (err) {
      next(err);
    }
  }
}

export const brandingController = new BrandingController();
