import { z } from 'zod';
import { BIDDER_REPORT_REASONS, CHIT_STATUS, CHIT_TYPES } from './chit.model';

const objectIdSchema = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/, 'Must be a valid MongoDB ObjectId');

const chitTypeSchema = z.enum([
  CHIT_TYPES.AGENT_CHIT,
  CHIT_TYPES.AUCTION_CHIT,
  CHIT_TYPES.CUSTOM_CHIT,
]);

const MAX_TICKETS_PER_BIDDER = 5;

const memberInputSchema = z.object({
  bidderId: objectIdSchema,
  numberOfTickets: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_TICKETS_PER_BIDDER)
    .default(1),
});

export const createChitSchema = z
  .object({
    type: chitTypeSchema,
    amountInLakhs: z.coerce.number().positive().max(1000),
    govtBettingAmount: z.coerce.number().min(0),
    monthlyInstallment: z.coerce.number().min(0),
    maxBidders: z.coerce.number().int().min(1).max(500),
    totalMonths: z.coerce.number().int().min(1).max(240),
    govtBettingUnits: z.coerce.number().int().min(0).max(100),
    startDate: z.coerce.date(),
    collectionDayOfMonth: z.coerce.number().int().min(1).max(28).optional(),
    collectionTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'collectionTime must be HH:mm (24h)')
      .optional(),
    /** Super-admin: assign to an agent operator (XOR with branchStoreId). */
    agentId: objectIdSchema.optional(),
    /** Super-admin: assign to a branch operator (XOR with agentId). */
    branchStoreId: objectIdSchema.optional(),
    members: z.array(memberInputSchema).max(500).optional(),
    completedMonths: z.coerce.number().int().min(0).optional(),
    status: z
      .enum([CHIT_STATUS.ACTIVE, CHIT_STATUS.COMPLETED, CHIT_STATUS.CANCELLED])
      .optional(),
  })
  .refine(
    (data) => !(data.agentId && data.branchStoreId),
    {
      message: 'Provide either agentId or branchStoreId, not both',
      path: ['agentId'],
    }
  );

export type CreateChitInput = z.infer<typeof createChitSchema>;

export const addChitMemberSchema = z.object({
  bidderId: objectIdSchema,
  numberOfTickets: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_TICKETS_PER_BIDDER)
    .default(1),
});

export type AddChitMemberInput = z.infer<typeof addChitMemberSchema>;

export const joinChitSchema = z.object({
  numberOfTickets: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_TICKETS_PER_BIDDER)
    .default(1),
});

export type JoinChitInput = z.infer<typeof joinChitSchema>;

export const updateChitMemberSchema = z.object({
  numberOfTickets: z.coerce.number().int().min(1).max(MAX_TICKETS_PER_BIDDER),
});

export type UpdateChitMemberInput = z.infer<typeof updateChitMemberSchema>;

export const transferChitMemberSchema = z
  .object({
    toBidderId: objectIdSchema,
    numberOfTickets: z.coerce.number().int().min(1).max(MAX_TICKETS_PER_BIDDER),
  })
  .strict();

export type TransferChitMemberInput = z.infer<typeof transferChitMemberSchema>;

export const reportChitMemberSchema = z.object({
  reason: z.enum([
    BIDDER_REPORT_REASONS.NOT_PAYING_PROPERLY,
    BIDDER_REPORT_REASONS.AMOUNT_TAKE_AND_RUNAWAY,
    BIDDER_REPORT_REASONS.NOT_RESPONDING,
    BIDDER_REPORT_REASONS.CHECK_BONES_TWICE,
  ]),
  note: z.string().trim().max(500).optional(),
});

export type ReportChitMemberInput = z.infer<typeof reportChitMemberSchema>;

export const updateChitMemberReportSchema = reportChitMemberSchema;

export type UpdateChitMemberReportInput = z.infer<
  typeof updateChitMemberReportSchema
>;

export { MAX_TICKETS_PER_BIDDER };

export const chitMemberParamsSchema = z.object({
  id: objectIdSchema,
  bidderId: objectIdSchema,
});

export type ChitMemberParams = z.infer<typeof chitMemberParamsSchema>;

export const chitMemberReportParamsSchema = z.object({
  id: objectIdSchema,
  bidderId: objectIdSchema,
  reportId: z.string().min(1).max(80),
});

export type ChitMemberReportParams = z.infer<
  typeof chitMemberReportParamsSchema
>;

export const updateChitSchema = z
  .object({
    type: chitTypeSchema.optional(),
    amountInLakhs: z.coerce.number().positive().max(1000).optional(),
    govtBettingAmount: z.coerce.number().min(0).optional(),
    monthlyInstallment: z.coerce.number().min(0).optional(),
    maxBidders: z.coerce.number().int().min(1).max(500).optional(),
    totalMonths: z.coerce.number().int().min(1).max(240).optional(),
    govtBettingUnits: z.coerce.number().int().min(0).max(100).optional(),
    startDate: z.coerce.date().optional(),
    collectionDayOfMonth: z.coerce
      .number()
      .int()
      .min(1)
      .max(28)
      .nullable()
      .optional(),
    collectionTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'collectionTime must be HH:mm (24h)')
      .nullable()
      .optional(),
    members: z.array(memberInputSchema).max(500).optional(),
    completedMonths: z.coerce.number().int().min(0).optional(),
    status: z
      .enum([CHIT_STATUS.ACTIVE, CHIT_STATUS.COMPLETED, CHIT_STATUS.CANCELLED])
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field is required',
  });

export type UpdateChitInput = z.infer<typeof updateChitSchema>;

export const listChitsQuerySchema = z.object({
  q: z.string().max(80).optional(),
  amountInLakhs: z.coerce.number().positive().optional(),
  type: chitTypeSchema.optional(),
  isBlocked: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  status: z
    .enum([
      CHIT_STATUS.ACTIVE,
      CHIT_STATUS.COMPLETED,
      CHIT_STATUS.CANCELLED,
      CHIT_STATUS.DELETED,
    ])
    .optional(),
  agentId: objectIdSchema.optional(),
  branchStoreId: objectIdSchema.optional(),
  includeDeleted: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListChitsQueryInput = z.infer<typeof listChitsQuerySchema>;

export const chitIdParamsSchema = z.object({
  id: objectIdSchema,
});

export type ChitIdParams = z.infer<typeof chitIdParamsSchema>;

export const summaryQuerySchema = z.object({
  agentId: objectIdSchema.optional(),
  branchStoreId: objectIdSchema.optional(),
  includeDeleted: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export type SummaryQueryInput = z.infer<typeof summaryQuerySchema>;
