import { NextFunction, Request, Response } from 'express';
import { sendSuccessWithKey } from '../../common/response';
import { badRequest } from '../../common/errors';
import { mediaService } from '../media/media.service';
import { MEDIA_PURPOSES } from '../media/media.validation';
import { notificationService } from './notification.service';
import {
  CreateNotificationInput,
  ListCampaignsQuery,
  ListInboxQuery,
  UpdateNotificationInput,
} from './notification.validation';

export class NotificationController {
  async listCampaigns(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await notificationService.listCampaigns(
        req.query as unknown as ListCampaignsQuery
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async createCampaign(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await notificationService.create(
        req.user!.sub,
        req.body as CreateNotificationInput
      );
      sendSuccessWithKey(res, data, 'CREATED', 'Notification sent');
    } catch (err) {
      next(err);
    }
  }

  async updateCampaign(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await notificationService.update(
        req.params.id,
        req.body as UpdateNotificationInput
      );
      sendSuccessWithKey(res, data, 'OK', 'Notification updated');
    } catch (err) {
      next(err);
    }
  }

  async deleteCampaign(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await notificationService.remove(req.params.id);
      sendSuccessWithKey(res, data, 'OK', 'Notification deleted');
    } catch (err) {
      next(err);
    }
  }

  async uploadImage(req: Request, res: Response, next: NextFunction) {
    try {
      const file = req.file;
      if (!file) throw badRequest('file is required');

      const data = await mediaService.uploadBuffer({
        purpose: MEDIA_PURPOSES.NOTIFICATION,
        buffer: file.buffer,
        contentType: file.mimetype,
        originalName: file.originalname,
      });

      sendSuccessWithKey(
        res,
        {
          imageUrl: data.publicUrl,
          key: data.key,
          contentType: data.contentType,
          byteSize: data.byteSize,
        },
        'CREATED',
        'Image uploaded'
      );
    } catch (err) {
      next(err);
    }
  }

  async listInbox(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await notificationService.listInbox(
        req.user!.sub,
        req.query as unknown as ListInboxQuery
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async unreadCount(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await notificationService.unreadCount(req.user!.sub);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async markRead(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await notificationService.markRead(
        req.user!.sub,
        req.params.id
      );
      sendSuccessWithKey(res, data, 'OK', 'Notification marked as read');
    } catch (err) {
      next(err);
    }
  }

  async clearAll(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await notificationService.clearAll(req.user!.sub);
      sendSuccessWithKey(res, data, 'OK', 'Notifications cleared');
    } catch (err) {
      next(err);
    }
  }
}

export const notificationController = new NotificationController();
