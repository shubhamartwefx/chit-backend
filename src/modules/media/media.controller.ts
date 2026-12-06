import { NextFunction, Request, Response } from 'express';
import { sendSuccessWithKey } from '../../common/response';
import { badRequest } from '../../common/errors';
import { mediaService } from './media.service';
import {
  MediaPurpose,
  UploadMediaBodyInput,
} from './media.validation';

export class MediaController {
  async upload(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as UploadMediaBodyInput;
      const file = req.file;
      if (!file) {
        throw badRequest('file is required');
      }

      const data = await mediaService.uploadBuffer({
        purpose: body.purpose as MediaPurpose,
        buffer: file.buffer,
        contentType: file.mimetype,
        originalName: file.originalname,
      });

      sendSuccessWithKey(res, data, 'CREATED', 'Media uploaded');
    } catch (err) {
      next(err);
    }
  }
}

export const mediaController = new MediaController();
