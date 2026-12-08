// `condition`: a `when` formula and the `then` and `else` branches. No `next`: branches never
// join again (docs/design/part-08.md 2.18).
import { z } from 'zod';
import { defineStepType } from '../registry.ts';
import { formulaSchema, idSchema, type StepSchema, stepBase } from '../shapes.ts';
import { present } from './members.ts';

export const conditionSchema: StepSchema<'condition'> = z.strictObject({
  ...stepBase,
  type: z.literal('condition'),
  when: formulaSchema,
  // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
  then: idSchema.optional(),
  else: idSchema.optional(),
});

export const conditionStep = defineStepType({
  type: 'condition',
  schema: conditionSchema,
  branches: (step) => present([step.then, step.else]),
  refs: () => [],
  formulas: (step) => [
    {
      path: `steps.${step.id}.when`,
      formula: step.when.formula,
      purpose: 'condition',
      expect: 'boolean',
    },
  ],
  templates: () => [],
  feature: 'workflows.core',
});
