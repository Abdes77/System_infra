// `notify`: an in-app notification in author text, optionally about a record.
import { z } from 'zod';
import { defineStepType } from '../registry.ts';
import {
  authorTextSchema,
  nextMember,
  recipientsSchema,
  type StepSchema,
  stepBase,
  varNameSchema,
} from '../shapes.ts';
import { nextOf, recipientFormulas, recipientRefs } from './members.ts';

export const notifySchema: StepSchema<'notify'> = z.strictObject({
  ...stepBase,
  ...nextMember,
  type: z.literal('notify'),
  to: recipientsSchema,
  title: authorTextSchema,
  body: authorTextSchema.optional(),
  record: z.union([z.literal('trigger'), z.strictObject({ var: varNameSchema })]).optional(),
});

export const notifyStep = defineStepType({
  type: 'notify',
  schema: notifySchema,
  branches: (step) => nextOf(step),
  refs: (step) => recipientRefs(step.to, `steps.${step.id}.to`),
  formulas: (step) => recipientFormulas(step.to, `steps.${step.id}.to`),
  templates: (step) => [
    { path: `steps.${step.id}.title`, text: step.title, kind: 'author' },
    ...(step.body === undefined
      ? []
      : [{ path: `steps.${step.id}.body`, text: step.body, kind: 'author' as const }]),
  ],
  feature: 'workflows.core',
});
