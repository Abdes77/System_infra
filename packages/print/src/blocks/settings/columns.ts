// Settings of `print.columns`: 2 or 3 columns, each with a relative width of 1 to 10 (design
// part 10, section 4.2). The slots `c1`, `c2` and `c3` hold the blocks of each column.
import { z } from 'zod';
import { labeller, type PrintSettingsDef, parseWith } from './common.ts';

const label = labeller('print.columns');

export const columnsSettings = z.object({
  widths: z
    .array(z.number().min(1).max(10))
    .min(2)
    .max(3)
    .meta(label('widths', 'Column widths (1 to 10 each)')),
});
export type ColumnsSettings = z.output<typeof columnsSettings>;

export const columnsSettingsDef = {
  type: 'print.columns',
  version: 1,
  feature: 'print.templates',
  settings: columnsSettings,
  migrate: parseWith(columnsSettings),
  slots: ['c1', 'c2', 'c3'] as const,
} satisfies PrintSettingsDef<ColumnsSettings>;
