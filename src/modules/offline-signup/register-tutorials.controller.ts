import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../common/response';
import { tutorialService } from '../tutorials/tutorial.service';
import { ListTutorialsQueryInput } from '../tutorials/tutorial.validation';

const SIGNUP_TUTORIAL_CATEGORIES = new Set([
  'signup-aadhaar-pdf',
  'signup-aadhaar-xml',
]);

export class RegisterTutorialsController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const query = req.query as unknown as ListTutorialsQueryInput;
      const category = query.category?.trim() || '';
      if (!SIGNUP_TUTORIAL_CATEGORIES.has(category)) {
        sendSuccess(
          res,
          { items: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } },
          'Signup tutorials'
        );
        return;
      }

      const data = await tutorialService.list({
        ...query,
        category,
        page: query.page ?? 1,
        limit: query.limit ?? 20,
      });
      sendSuccess(res, data, 'Signup tutorials');
    } catch (err) {
      next(err);
    }
  }
}

export const registerTutorialsController = new RegisterTutorialsController();
