// `callConnector`: an operation of a connection with formula or template inputs; `saveAs` names
// the declared outputs for later steps.
import { z } from 'zod';
import { POINTER_MAX, WORKFLOW_LIMITS } from '../limits.ts';
import { defineStepType } from '../registry.ts';
import {
  connectorInputSchema,
  idSchema,
  nextMember,
  POINTER_PATTERN,
  type StepSchema,
  stepBase,
  valueTypeSchema,
  varNameSchema,
} from '../shapes.ts';
import type { Formula, Template } from '../types.ts';
import { nextOf } from './members.ts';

const outputSchema = z.strictObject({
  name: varNameSchema,
  pointer: z.string().max(POINTER_MAX).regex(POINTER_PATTERN),
  type: valueTypeSchema,
});

export const callConnectorSchema: StepSchema<'callConnector'> = z.strictObject({
  ...stepBase,
  ...nextMember,
  type: z.literal('callConnector'),
  connectionId: idSchema,
  operation: varNameSchema,
  input: connectorInputSchema,
  outputs: z
    .array(outputSchema)
    .max(WORKFLOW_LIMITS.outputs)
    .refine((l) => new Set(l.map((o) => o.name)).size === l.length, {
      message: 'An output name appears twice.',
    })
    .optional(),
  saveAs: varNameSchema.optional(),
});

/** An input member is a formula (`{ formula }`; no language tag is `formula`) or a template. */
const isFormula = (v: Formula | Template): v is Formula =>
  Object.hasOwn(v, 'formula') && typeof v.formula === 'string' && Object.keys(v).length === 1;

export const callConnectorStep = defineStepType({
  type: 'callConnector',
  schema: callConnectorSchema,
  branches: (step) => nextOf(step),
  refs: (step) => [
    { kind: 'connection', id: step.connectionId, path: `steps.${step.id}.connectionId` },
  ],
  formulas: (step) =>
    Object.entries(step.input).flatMap(([key, v]) =>
      isFormula(v)
        ? [{ path: `steps.${step.id}.input.${key}`, formula: v.formula, purpose: 'value' as const }]
        : [],
    ),
  templates: (step) =>
    Object.entries(step.input).flatMap(([key, v]) =>
      isFormula(v)
        ? []
        : [{ path: `steps.${step.id}.input.${key}`, text: v, kind: 'template' as const }],
    ),
  // Every call has a `status`; outputs a connector fixes for itself are added by T08C.
  declares: (step) =>
    step.saveAs === undefined
      ? null
      : {
          name: step.saveAs,
          kind: 'outputs',
          outputs: [
            { name: 'status', type: 'number' },
            ...(step.outputs ?? []).map((o) => ({ name: o.name, type: o.type })),
          ],
          from: step.id,
        },
  feature: 'workflows.connectors',
});
