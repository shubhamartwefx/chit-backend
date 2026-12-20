import { z } from 'zod';

export const kycUserIdParamsSchema = z.object({
  userId: z.string().regex(/^[a-fA-F0-9]{24}$/, 'Must be a valid MongoDB ObjectId'),
});

export const kycRejectBodySchema = z.object({
  reason: z.string().trim().min(1).max(500).optional(),
});

export const kycPendingListQuerySchema = z.object({
  role: z.enum(['agent', 'bidder']).optional(),
  /** Phone digits and/or Aadhaar (last 4 or full 12) */
  q: z.string().trim().max(32).optional(),
});

export type KycRejectBodyInput = z.infer<typeof kycRejectBodySchema>;
export type KycPendingListQueryInput = z.infer<
  typeof kycPendingListQuerySchema
>;
