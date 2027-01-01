// `email`: up to 20 address formulas, a subject and a body template, and whether it also sends to an
// address that a lead has from a sender nobody confirmed (`sendToUnconfirmed`): `false` on every new
// step; a step made before the setting has none and goes on sending to them.
import { z } from 'zod';
import { WORKFLOW_LIMITS } from '../limits.ts';
import { defineStepType } from '../registry.ts';
import { formulaSchema, nextMember, type StepSchema, stepBase, templateSchema } from '../shapes.ts';
import { nextOf } from './members.ts';

export const emailSchema: StepSchema<'email'> = z.strictObject({
  ...stepBase,
  ...nextMember,
  type: z.literal('email'),
  to: z.array(formulaSchema).max(WORKFLOW_LIMITS.emailTo),
  sendToUnconfirmed: z.boolean().optional(),
  subject: templateSchema,
  body: templateSchema,
});

export const emailStep = defineStepType({
  type: 'email',
  schema: emailSchema,
  branches: (step) => nextOf(step),
  refs: () => [],
  formulas: (step) =>
    step.to.map((f, i) => ({
      path: `steps.${step.id}.to.${i}`,
      formula: f.formula,
      purpose: 'value',
      expect: 'text',
    })),
  templates: (step) => [
    { path: `steps.${step.id}.subject`, text: step.subject, kind: 'template' },
    { path: `steps.${step.id}.body`, text: step.body, kind: 'template' },
  ],
  feature: 'workflows.core',
});
