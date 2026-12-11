// The single measure of the report blocks that show one value per cell (pivot, chart, compare):
// `{ fn: 'count' | 'sum' | 'avg'; field? }` as block `figure` has it (design part 10, 4.3).
import { z } from 'zod';
import { type labeller, localizedText } from '../../blocks/settings/common.ts';
import { measureNeedsField, measureShape } from './common.ts';

type Label = ReturnType<typeof labeller>;

export const singleMeasure = (label: Label) =>
  z
    .object({
      ...measureShape(label, 'measure'),
      label: localizedText().optional().meta(label('measure.label', 'Heading')),
    })
    .refine(measureNeedsField, { message: 'sum and avg need a field', path: ['field'] })
    .meta(label('measure', 'Measure'));

export type SingleMeasure = z.output<ReturnType<typeof singleMeasure>>;
