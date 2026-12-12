// `print.columns`: 2 or 3 columns of blocks, from the slots `c1`, `c2` and `c3`; with two widths
// the slot `c3` does not print (design part 10, section 4.2).
import type { DocNode } from '../model.ts';
import { definePrint } from '../walk.ts';
import { type ColumnsSettings, columnsSettingsDef } from './settings/columns.ts';

export const printColumns = definePrint<ColumnsSettings>({
  ...columnsSettingsDef,
  feature: 'print.templates',
  print: (settings, _ctx, children) => ({
    kind: 'columns',
    widths: [...settings.widths],
    children: settings.widths.map(
      (_w, i): DocNode => ({ kind: 'stack', children: children[`c${i + 1}`] ?? [] }),
    ),
  }),
});
