// `wait`: a number of hours or until a date formula; exactly one of the two.
import { z } from 'zod';
import { WORKFLOW_LIMITS } from '../limits.ts';
import { defineStepType } from '../registry.ts';
import { formulaSchema, nextMember, type StepSchema, stepBase } from '../shapes.ts';
import { nextOf } from './members.ts';

export const waitSchema: StepSchema<'wait'> = z
  .strictObject({
    ...stepBase,
    ...nextMember,
    type: z.literal('wait'),
    hours: z.number().int().min(1).max(WORKFLOW_LIMITS.waitHoursMax).optional(),
    until: formulaSchema.optional(),
  })
  .refine((s) => (s.hours === undefined) !== (s.until === undefined), {
    message: 'Exactly one of hours and until.',
  });

export const waitStep = defineStepType({
  type: 'wait',
  schema: waitSchema,
  branches: (step) => nextOf(step),
  refs: () => [],
  formulas: (step) =>
    step.until === undefined
      ? []
      : [
          {
            path: `steps.${step.id}.until`,
            formula: step.until.formula,
            purpose: 'value',
            expect: 'date_or_datetime',
          },
        ],
  templates: () => [],
  feature: 'workflows.core',
});
