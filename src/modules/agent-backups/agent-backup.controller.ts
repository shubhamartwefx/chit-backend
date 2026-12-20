import { NextFunction, Request, Response } from 'express';
import { sendSuccessWithKey } from '../../common/response';
import { agentBackupService } from './agent-backup.service';
import {
  CreateAgentBackupInput,
  ListAgentBackupsQueryInput,
} from './agent-backup.validation';

export class AgentBackupController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await agentBackupService.list(
        req.user!,
        req.query as unknown as ListAgentBackupsQueryInput
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await agentBackupService.create(
        req.user!,
        req.body as CreateAgentBackupInput
      );
      sendSuccessWithKey(res, data, 'CREATED', 'Backup created');
    } catch (err) {
      next(err);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await agentBackupService.getById(req.user!, req.params.id);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async downloadZip(req: Request, res: Response, next: NextFunction) {
    try {
      const { buffer, fileName } = await agentBackupService.getZip(
        req.user!,
        req.params.id
      );
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${fileName}"`
      );
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  }

  async downloadPdf(req: Request, res: Response, next: NextFunction) {
    try {
      const { buffer, fileName } = await agentBackupService.getPdf(
        req.user!,
        req.params.id
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${fileName}"`
      );
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  }

  async restore(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await agentBackupService.restore(req.user!, req.params.id);
      sendSuccessWithKey(res, data, 'OK', 'Backup restored');
    } catch (err) {
      next(err);
    }
  }

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await agentBackupService.remove(req.user!, req.params.id);
      sendSuccessWithKey(res, data, 'OK', 'Backup deleted');
    } catch (err) {
      next(err);
    }
  }
}

export const agentBackupController = new AgentBackupController();
