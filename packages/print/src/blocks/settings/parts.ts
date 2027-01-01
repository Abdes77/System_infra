// Pieces of the settings of the inner print blocks alone. They stand apart from ./common.ts, which
// comes with the first load for the settings of the report blocks and of the two roots.
import { z } from 'zod';
import { type labeller, uuid } from './common.ts';

export const alignSchema = z.enum(['start', 'center', 'end']);

/** A reference to a field of the printed record, or of a record reached through references. */
export const fieldPath = (label: ReturnType<typeof labeller>, prefix = '') =>
  ({
    fieldId: uuid().meta(label(`${prefix}fieldId`, 'Field', { 'x-widget': 'field' })),
    via: z
      .array(uuid())
      .max(2)
      .optional()
      .meta(label(`${prefix}via`, 'Through references (at most 2)', { 'x-widget': 'field' })),
  }) as const;
