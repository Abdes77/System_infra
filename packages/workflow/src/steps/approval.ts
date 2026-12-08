// `approval`: approvers decide; the run goes on in `approved` or `rejected`. No `next`: branches
// never join again (docs/design/part-08.md 2.18).
import { z } from 'zod';
import { WORKFLOW_LIMITS } from '../limits.ts';
import { defineStepType } from '../registry.ts';
import {
  authorTextSchema,
  idSchema,
  recipientsSchema,
  type StepSchema,
  stepBase,
} from '../shapes.ts';
import { present, recipientFormulas, recipientRefs } from './members.ts';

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

export const approvalStep = defineStepType({
  type: 'approval',
  schema: approvalSchema,
  branches: (step) => present([step.approved, step.rejected]),
  refs: (step) => [
    ...recipientRefs(step.approvers, `steps.${step.id}.approvers`),
    ...recipientRefs(step.escalateTo, `steps.${step.id}.escalateTo`),
  ],
  formulas: (step) => [
    ...recipientFormulas(step.approvers, `steps.${step.id}.approvers`),
    ...recipientFormulas(step.escalateTo, `steps.${step.id}.escalateTo`),
  ],
  templates: (step) => [{ path: `steps.${step.id}.title`, text: step.title, kind: 'author' }],
  feature: 'workflows.approvals',
});
