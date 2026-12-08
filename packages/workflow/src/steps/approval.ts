// `approval`: approvers decide; the run goes on in `approved` or `rejected`. No `next`: branches
// never join again (docs/design/part-08.md 2.18).
import { z } from 'zod';
import { WORKFLOW_LIMITS } from '../limits.ts';
import {
  authorTextSchema,
  idSchema,
  recipientsSchema,
  type StepSchema,
  stepBase,
} from '../shapes.ts';

export const approvalSchema: StepSchema<'approval'> = z.strictObject({
  ...stepBase,
  type: z.literal('approval'),
  approvers: recipientsSchema,
  mode: z.enum(['any', 'all']),
  title: authorTextSchema,
  dueHours: z.number().int().min(1).max(WORKFLOW_LIMITS.dueHoursMax).optional(),
  escalateTo: recipientsSchema.optional(),
  approved: idSchema.optional(),
  rejected: idSchema.optional(),
});
