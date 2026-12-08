// `condition`: a `when` formula and the `then` and `else` branches. No `next`: branches never
// join again (docs/design/part-08.md 2.18).
import { z } from 'zod';
import { formulaSchema, idSchema, type StepSchema, stepBase } from '../shapes.ts';

export const conditionSchema: StepSchema<'condition'> = z.strictObject({
  ...stepBase,
  type: z.literal('condition'),
  when: formulaSchema,
  // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
  then: idSchema.optional(),
  else: idSchema.optional(),
});
