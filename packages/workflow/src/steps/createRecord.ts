// `createRecord`: a record of `typeId` with formula values; `saveAs` names it for later steps.
import { z } from 'zod';
import { defineStepType } from '../registry.ts';
import {
  idSchema,
  nextMember,
  type StepSchema,
  stepBase,
  valuesSchema,
  varNameSchema,
} from '../shapes.ts';
import type { WorkflowRef } from '../types.ts';
import { nextOf } from './members.ts';

export const createRecordSchema: StepSchema<'createRecord'> = z.strictObject({
  ...stepBase,
  ...nextMember,
  type: z.literal('createRecord'),
  typeId: idSchema,
  values: valuesSchema,
  saveAs: varNameSchema.optional(),
});

export const createRecordStep = defineStepType({
  type: 'createRecord',
  schema: createRecordSchema,
  branches: (step) => nextOf(step),
  refs: (step) => [
    { kind: 'record_type', id: step.typeId, path: `steps.${step.id}.typeId` },
    ...Object.keys(step.values).map(
      (field): WorkflowRef => ({
        kind: 'field',
        id: field,
        typeId: step.typeId,
        path: `steps.${step.id}.values.${field}`,
      }),
    ),
  ],
  formulas: (step) =>
    Object.entries(step.values).map(([field, f]) => ({
      path: `steps.${step.id}.values.${field}`,
      formula: f.formula,
      purpose: 'value',
      expect: { field, typeId: step.typeId },
    })),
  templates: () => [],
  declares: (step) =>
    step.saveAs === undefined
      ? null
      : { name: step.saveAs, kind: 'record', typeId: step.typeId, from: step.id },
  feature: 'workflows.core',
});
