// `updateRecord`: the trigger record, a record saved by a step above, or one found by a formula.
import { z } from 'zod';
import {
  formulaSchema,
  idSchema,
  nextMember,
  type StepSchema,
  stepBase,
  valuesSchema,
  varNameSchema,
} from '../shapes.ts';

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
