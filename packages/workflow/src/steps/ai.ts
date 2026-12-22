// `ai`: a step that turns text into a value (design part 13, 2.33). The instruction is a template;
// the answer is a text (at most `maxChars`), one of the listed options, or a number, and is saved
// as `<saveAs>.answer` for the steps below.
import { z } from 'zod';
import { AI_STEP_LIMITS } from '../limits.ts';
import { defineStepType } from '../registry.ts';
import {
  nextMember,
  type StepSchema,
  stepBase,
  templateSchema,
  uniqueList,
  varNameSchema,
} from '../shapes.ts';
import { nextOf } from './members.ts';

/** The three kinds of answer; strict, so a `number` with `options` is refused. */
export const aiStepOutputSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('text'),
    maxChars: z.number().int().min(1).max(AI_STEP_LIMITS.maxChars).optional(),
  }),
  z.strictObject({
    kind: z.literal('choice'),
    options: uniqueList(
      z
        .string()
        .min(1)
        .refine((o) => [...o].length <= AI_STEP_LIMITS.optionChars, {
          message: `At most ${AI_STEP_LIMITS.optionChars} characters.`,
        }),
      AI_STEP_LIMITS.options,
    ).refine((l) => l.length >= 1, { message: 'At least one option.' }),
  }),
  z.strictObject({ kind: z.literal('number') }),
]);

export const aiSchema: StepSchema<'ai'> = z.strictObject({
  ...stepBase,
  ...nextMember,
  type: z.literal('ai'),
  instruction: templateSchema,
  output: aiStepOutputSchema,
  saveAs: varNameSchema,
});

export const aiStep = defineStepType({
  type: 'ai',
  schema: aiSchema,
  branches: (step) => nextOf(step),
  refs: () => [],
  formulas: () => [],
  templates: (step) => [
    { path: `steps.${step.id}.instruction`, text: step.instruction, kind: 'template' },
  ],
  declares: (step) => ({
    name: step.saveAs,
    kind: 'outputs',
    outputs: [{ name: 'answer', type: step.output.kind === 'number' ? 'number' : 'text' }],
    from: step.id,
  }),
  feature: 'workflows.ai',
});
