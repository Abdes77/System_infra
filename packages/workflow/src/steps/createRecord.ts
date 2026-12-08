// `createRecord`: a record of `typeId` with formula values; `saveAs` names it for later steps.
import { z } from 'zod';
import {
  idSchema,
  nextMember,
  type StepSchema,
  stepBase,
  valuesSchema,
  varNameSchema,
} from '../shapes.ts';

export const createRecordSchema: StepSchema<'createRecord'> = z.strictObject({
  ...stepBase,
  ...nextMember,
  type: z.literal('createRecord'),
  typeId: idSchema,
  values: valuesSchema,
  saveAs: varNameSchema.optional(),
});
