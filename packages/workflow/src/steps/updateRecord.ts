// `updateRecord`: the trigger record, a record saved by a step above, or one found by a formula.
import { z } from 'zod';
import { defineStepType } from '../registry.ts';
import {
  formulaSchema,
  idSchema,
  nextMember,
  type StepSchema,
  stepBase,
  valuesSchema,
  varNameSchema,
} from '../shapes.ts';
import { triggerTypeOf } from '../trigger.ts';
import type { ExpectType, Step, StepCtx, WorkflowRef } from '../types.ts';
import { nextOf } from './members.ts';

export const updateRecordSchema: StepSchema<'updateRecord'> = z.strictObject({
  ...stepBase,
  ...nextMember,
  type: z.literal('updateRecord'),
  target: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('trigger') }),
    z.strictObject({ kind: z.literal('var'), name: varNameSchema }),
    z.strictObject({ kind: z.literal('formula'), typeId: idSchema, id: formulaSchema }),
  ]),
  values: valuesSchema,
});

type UpdateRecordStep = Extract<Step, { type: 'updateRecord' }>;

/**
 * The record type the step updates, when known: the trigger record type; for a variable, the
 * record a createRecord above saved under that name (an entry with `from`; never `old`); the
 * formula target's `typeId`.
 */
const targetTypeOf = (step: UpdateRecordStep, ctx: StepCtx | undefined): string | undefined => {
  const target = step.target;
  if (target.kind === 'formula') return target.typeId;
  if (!ctx) return undefined;
  if (target.kind === 'trigger') return triggerTypeOf(ctx.trigger);
  const entry = ctx.scope.find((e) => e.kind === 'record' && e.name === target.name && 'from' in e);
  return entry?.kind === 'record' ? entry.typeId : undefined;
};

export const updateRecordStep = defineStepType({
  type: 'updateRecord',
  schema: updateRecordSchema,
  branches: (step) => nextOf(step),
  refs: (step, ctx) => {
    const typeId = targetTypeOf(step, ctx);
    const refs: WorkflowRef[] = [];
    if (step.target.kind === 'formula') {
      refs.push({
        kind: 'record_type',
        id: step.target.typeId,
        path: `steps.${step.id}.target.typeId`,
      });
    }
    for (const field of Object.keys(step.values)) {
      const path = `steps.${step.id}.values.${field}`;
      refs.push(
        typeId === undefined
          ? { kind: 'field', id: field, path }
          : { kind: 'field', id: field, typeId, path },
      );
    }
    return refs;
  },
  formulas: (step, ctx) => {
    const typeId = targetTypeOf(step, ctx);
    const formulas: {
      path: string;
      formula: string;
      purpose: 'condition' | 'value';
      expect?: ExpectType;
    }[] = [];
    if (step.target.kind === 'formula') {
      formulas.push({
        path: `steps.${step.id}.target.id`,
        formula: step.target.id.formula,
        purpose: 'value',
        expect: { record: step.target.typeId },
      });
    }
    for (const [field, f] of Object.entries(step.values)) {
      const path = `steps.${step.id}.values.${field}`;
      formulas.push(
        typeId === undefined
          ? { path, formula: f.formula, purpose: 'value' }
          : { path, formula: f.formula, purpose: 'value', expect: { field, typeId } },
      );
    }
    return formulas;
  },
  templates: () => [],
  feature: 'workflows.core',
});
