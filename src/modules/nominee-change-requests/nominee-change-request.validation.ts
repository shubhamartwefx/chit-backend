import { z } from 'zod';
import { NOMINEE_CHANGE_REQUEST_STATUSES } from './nominee-change-request.model';

const objectId = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/, 'Must be a valid MongoDB ObjectId');

export const nomineeChangeRequestIdParamsSchema = z.object({
  id: objectId,
});

export const createNomineeChangeRequestSchema = z.object({
  currentNomineeUserId: objectId,
  requestedNomineeUserId: objectId,
  reason: z.string().trim().min(5).max(500),
});

export const rejectNomineeChangeRequestSchema = z.object({
  reviewNote: z.string().trim().min(5).max(500),
});

export const listNomineeChangeRequestsQuerySchema = z.object({
  status: z
    .enum([
      NOMINEE_CHANGE_REQUEST_STATUSES.PENDING,
      NOMINEE_CHANGE_REQUEST_STATUSES.APPROVED,
      NOMINEE_CHANGE_REQUEST_STATUSES.REJECTED,
    ])
    .optional(),
  role: z.enum(['agent', 'bidder']).optional(),
  q: z.string().trim().max(64).optional(),
});

export type CreateNomineeChangeRequestInput = z.infer<
  typeof createNomineeChangeRequestSchema
>;
export type RejectNomineeChangeRequestInput = z.infer<
  typeof rejectNomineeChangeRequestSchema
>;
export type ListNomineeChangeRequestsQuery = z.infer<
  typeof listNomineeChangeRequestsQuerySchema
>;
