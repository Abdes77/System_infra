// `notify`: an in-app notification in author text, optionally about a record.
import { z } from 'zod';
import {
  authorTextSchema,
  nextMember,
  recipientsSchema,
  type StepSchema,
  stepBase,
  varNameSchema,
} from '../shapes.ts';

export const notifySchema: StepSchema<'notify'> = z.strictObject({
  ...stepBase,
  ...nextMember,
  type: z.literal('notify'),
  to: recipientsSchema,
  title: authorTextSchema,
  body: authorTextSchema.optional(),
  record: z.union([z.literal('trigger'), z.strictObject({ var: varNameSchema })]).optional(),
});
