// `email`: up to 20 address formulas, a subject and a body template.
import { z } from 'zod';
import { WORKFLOW_LIMITS } from '../limits.ts';
import { formulaSchema, nextMember, type StepSchema, stepBase, templateSchema } from '../shapes.ts';

export const emailSchema: StepSchema<'email'> = z.strictObject({
  ...stepBase,
  ...nextMember,
  type: z.literal('email'),
  to: z.array(formulaSchema).max(WORKFLOW_LIMITS.emailTo),
  subject: templateSchema,
  body: templateSchema,
});
