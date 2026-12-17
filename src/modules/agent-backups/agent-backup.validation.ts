import { z } from 'zod';

const objectIdSchema = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/, 'Must be a valid MongoDB ObjectId');

const MAX_RANGE_DAYS = 366;

function assertMaxTwelveMonths(from: Date, to: Date): boolean {
  if (to.getTime() < from.getTime()) return false;
  const days = (to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000);
  if (days > MAX_RANGE_DAYS) return false;
  const cursor = new Date(from);
  cursor.setMonth(cursor.getMonth() + 12);
  return cursor >= to;
}

export const createAgentBackupSchema = z
  .object({
    chitId: objectIdSchema,
    from: z.coerce.date(),
    to: z.coerce.date(),
  })
  .superRefine((data, ctx) => {
    if (data.to.getTime() < data.from.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'to must be on or after from',
        path: ['to'],
      });
      return;
    }
    if (!assertMaxTwelveMonths(data.from, data.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Backup range cannot exceed 12 months',
        path: ['to'],
      });
    }
  });

export type CreateAgentBackupInput = z.infer<typeof createAgentBackupSchema>;

export const listAgentBackupsQuerySchema = z.object({
  chitId: objectIdSchema.optional(),
});

export type ListAgentBackupsQueryInput = z.infer<
  typeof listAgentBackupsQuerySchema
>;

export const agentBackupIdParamsSchema = z.object({
  id: objectIdSchema,
});

export type AgentBackupIdParamsInput = z.infer<typeof agentBackupIdParamsSchema>;
