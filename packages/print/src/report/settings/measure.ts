// The single measure of the report blocks that show one value per cell (pivot, chart, compare):
// `{ fn: 'count' | 'sum' | 'avg'; field? }` exactly as block `figure` has it (design part 10, 4.3).
import { z } from 'zod';
import type { labeller } from '../../blocks/settings/common.ts';
import { measureNeedsField, measureShape } from './common.ts';

type Label = ReturnType<typeof labeller>;

export const singleMeasure = (label: Label) =>
  z
    .object(measureShape(label, 'measure'))
    .refine(measureNeedsField, { message: 'sum and avg need a field', path: ['field'] })
    .meta(label('measure', 'Measure'));

export type SingleMeasure = z.output<ReturnType<typeof singleMeasure>>;
