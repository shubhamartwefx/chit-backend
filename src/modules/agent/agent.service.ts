import { operatorBidderService } from '../operator-bidders/operator-bidder.service';
import {
  CreateOperatorBidderInput,
  ListOperatorBiddersQueryInput,
  ListOperatorReportsQueryInput,
  UpdateOperatorBidderInput,
} from '../operator-bidders/operator-bidder.validation';
import { USER_ROLES } from '../../config/roles';
import { agentSubscriptionService } from '../agent-subscriptions';
import { agentReportService } from '../agent-reports';
import type { ListAgentReportsQueryInput } from '../agent-reports';
import type { JwtPayload } from '../../types/express';

export class AgentService {
  private async requireActivePlan(agentId: string) {
    await agentSubscriptionService.assertHasActivePlan(agentId);
  }

  async listBidders(agentId: string, query: ListOperatorBiddersQueryInput) {
    await this.requireActivePlan(agentId);
    return operatorBidderService.list(agentId, USER_ROLES.AGENT, query);
  }

  async createBidder(agentId: string, input: CreateOperatorBidderInput) {
    await this.requireActivePlan(agentId);
    return operatorBidderService.create(agentId, input);
  }

  async updateBidder(
    agentId: string,
    bidderId: string,
    input: UpdateOperatorBidderInput
  ) {
    await this.requireActivePlan(agentId);
    return operatorBidderService.updateBidder(
      agentId,
      USER_ROLES.AGENT,
      bidderId,
      input
    );
  }

  async getBidder(agentId: string, bidderId: string) {
    await this.requireActivePlan(agentId);
    return operatorBidderService.getById(agentId, USER_ROLES.AGENT, bidderId);
  }

  async listBidderReports(agentId: string, bidderId: string) {
    await this.requireActivePlan(agentId);
    return operatorBidderService.listBidderReports(
      agentId,
      USER_ROLES.AGENT,
      bidderId
    );
  }

  async listReports(agentId: string, query: ListOperatorReportsQueryInput) {
    await this.requireActivePlan(agentId);
    return operatorBidderService.listOperatorReports(
      agentId,
      USER_ROLES.AGENT,
      query
    );
  }

  async listReportsAgainstMe(
    actor: JwtPayload,
    query: ListAgentReportsQueryInput
  ) {
    return agentReportService.listReportsAgainstAgent(actor, query);
  }
}

export const agentService = new AgentService();
