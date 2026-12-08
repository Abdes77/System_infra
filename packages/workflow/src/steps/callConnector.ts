// `callConnector`: an operation of a connection with formula or template inputs; `saveAs` names
// the declared outputs for later steps.
import { z } from 'zod';
import { POINTER_MAX, WORKFLOW_LIMITS } from '../limits.ts';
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
