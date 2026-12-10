// The runner of `condition` (docs/design/part-08.md 4.5 "Step runners"): `when` is evaluated as a
// condition (a yes/no) as the run's principal; `true` takes the branch `then`, `false` and an
// empty result take `else`. The branch taken is the step's output.
import type { Step } from '@erp/workflow';
import { defineStepRunner } from './registry.ts';

type ConditionStep = Extract<Step, { type: 'condition' }>;

defineStepRunner('condition', async (ctx) => {
  const step = ctx.step as ConditionStep;
  const value = await ctx.evaluate(step.when.formula, 'condition', 'boolean');
  const branch = value === true ? 'then' : 'else';
  return { kind: 'done', branch, output: { branch } };
});
