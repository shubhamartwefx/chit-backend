import { NextFunction, Request, Response } from 'express';
import { API_MESSAGES } from '../../common/status';
import { sendSuccessWithKey } from '../../common/response';
import { superAdminService } from './super-admin.service';
import {
  AssignBidderAgentInput,
  CreateAgentInput,
  CreateBidderInput,
  CreateBranchStoreInput,
  CreateDemoUserInput,
  CreateStaffInput,
  ListDemoUsersQueryInput,
  ListUsersQueryInput,
  PlatformSearchQueryInput,
  UpdateStaffInput,
  UpdateStaffPermissionsInput,
  UpdateUserProfileInput,
  UserStatusActionInput,
  assignablePermissionsResponse,
} from './super-admin.validation';
import { ListOperatorReportsQueryInput } from '../operator-bidders/operator-bidder.validation';
import { dashboardService } from './dashboard.service';

export class SuperAdminController {
  async createBranchStore(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.createBranchStore(
        req.user!.sub,
        req.body as CreateBranchStoreInput
      );
      sendSuccessWithKey(
        res,
        data,
        'CREATED',
        API_MESSAGES.BRANCH_STORE_CREATED
      );
    } catch (err) {
      next(err);
    }
  }

  async listBranchStores(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.listBranchStores(
        req.query as ListUsersQueryInput
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  /** @deprecated Use createBranchStore */
  async createAdmin(req: Request, res: Response, next: NextFunction) {
    return this.createBranchStore(req, res, next);
  }

  /** @deprecated Use listBranchStores */
  async listAdmins(req: Request, res: Response, next: NextFunction) {
    return this.listBranchStores(req, res, next);
  }

  async createAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.createAgent(
        req.user!.sub,
        req.body as CreateAgentInput
      );
      sendSuccessWithKey(res, data, 'CREATED', API_MESSAGES.AGENT_CREATED);
    } catch (err) {
      next(err);
    }
  }

  async listAgents(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.listAgents(
        req.query as ListUsersQueryInput
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async getAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.getAgentById(req.params.id);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async updateAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.updateAgentProfile(
        req.params.id,
        req.body as UpdateUserProfileInput
      );
      sendSuccessWithKey(res, data, 'OK', 'Agent profile updated');
    } catch (err) {
      next(err);
    }
  }

  async updateBidder(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.updateBidderProfile(
        req.params.id,
        req.body as UpdateUserProfileInput
      );
      sendSuccessWithKey(res, data, 'OK', 'Bidder profile updated');
    } catch (err) {
      next(err);
    }
  }

  async getBranchStore(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.getBranchStoreById(req.params.id);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async updateBranchStore(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.updateBranchStoreProfile(
        req.params.id,
        req.body as UpdateUserProfileInput
      );
      sendSuccessWithKey(res, data, 'OK', 'Branch store profile updated');
    } catch (err) {
      next(err);
    }
  }

  async getAgentSubscriptions(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.getAgentSubscriptions(req.params.id);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async getBidderSubscriptions(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.getBidderSubscriptions(req.params.id);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async getBidder(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.getBidderById(req.params.id);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async listBidderReports(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.listBidderReports(req.params.id);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async listAgentReports(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.listAgentReports(req.params.id);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async listReports(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.listReports(
        req.query as unknown as ListOperatorReportsQueryInput
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async createBidder(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.createBidder(
        req.user!.sub,
        req.body as CreateBidderInput
      );
      sendSuccessWithKey(res, data, 'CREATED', API_MESSAGES.BIDDER_CREATED);
    } catch (err) {
      next(err);
    }
  }

  async listBidders(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.listBidders(
        req.query as ListUsersQueryInput
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async assignBidderToAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as AssignBidderAgentInput;
      const data = await superAdminService.assignBidderToAgent(
        req.params.id,
        body.agentId
      );
      sendSuccessWithKey(res, data, 'OK', 'Bidder assigned to agent');
    } catch (err) {
      next(err);
    }
  }

  async createStaff(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.createStaff(
        req.user!.sub,
        req.body as CreateStaffInput
      );
      sendSuccessWithKey(res, data, 'CREATED', API_MESSAGES.STAFF_CREATED);
    } catch (err) {
      next(err);
    }
  }

  async listStaff(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.listStaff(
        req.query as ListUsersQueryInput
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async updateStaffPermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.updateStaffPermissions(
        req.user!.sub,
        req.params.userId,
        req.body as UpdateStaffPermissionsInput
      );
      sendSuccessWithKey(
        res,
        data,
        'OK',
        API_MESSAGES.STAFF_PERMISSIONS_UPDATED
      );
    } catch (err) {
      next(err);
    }
  }

  async getStaff(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.getStaffById(req.params.userId);
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async updateStaff(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.updateStaff(
        req.user!.sub,
        req.params.userId,
        req.body as UpdateStaffInput
      );
      sendSuccessWithKey(res, data, 'OK', 'Staff updated');
    } catch (err) {
      next(err);
    }
  }

  async deactivateStaff(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.deactivateStaff(
        req.user!.sub,
        req.params.userId
      );
      sendSuccessWithKey(res, data, 'OK', 'Staff deactivated');
    } catch (err) {
      next(err);
    }
  }

  async platformSearch(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.platformSearch(
        req.query as PlatformSearchQueryInput
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async getPermissionsCatalog(_req: Request, res: Response, next: NextFunction) {
    try {
      sendSuccessWithKey(res, assignablePermissionsResponse, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async blockUser(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.blockUser(
        req.user!.sub,
        req.params.userId,
        req.body as UserStatusActionInput
      );
      sendSuccessWithKey(res, data, 'OK', API_MESSAGES.USER_BLOCKED);
    } catch (err) {
      next(err);
    }
  }

  async unblockUser(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.unblockUser(
        req.user!.sub,
        req.params.userId,
        req.body as UserStatusActionInput
      );
      sendSuccessWithKey(res, data, 'OK', API_MESSAGES.USER_UNBLOCKED);
    } catch (err) {
      next(err);
    }
  }

  async listDemoUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.listDemoUsers(
        req.query as ListDemoUsersQueryInput
      );
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async createDemoUser(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.createDemoUser(
        req.user!.sub,
        req.body as CreateDemoUserInput
      );
      sendSuccessWithKey(res, data, 'CREATED', 'Demo user created');
    } catch (err) {
      next(err);
    }
  }

  async dashboard(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await dashboardService.overview();
      sendSuccessWithKey(res, data, 'OK');
    } catch (err) {
      next(err);
    }
  }

  async deleteDemoUser(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await superAdminService.deleteDemoUser(
        req.user!.sub,
        req.params.userId
      );
      sendSuccessWithKey(res, data, 'OK', 'Demo user deleted');
    } catch (err) {
      next(err);
    }
  }
}

export const superAdminController = new SuperAdminController();
