// `print.fields`: `field` nodes in 1 to 3 columns, filled row by row (design part 10, 4.2).
import type { DocNode } from '../model.ts';
import { definePrint } from '../walk.ts';
import { fieldNode, recordNeeds } from './common.ts';
import { type FieldsSettings, fieldsSettingsDef } from './settings/fields.ts';

export const printFields = definePrint<FieldsSettings>({
  ...fieldsSettingsDef,
  feature: 'print.templates',
  needs: (settings, scope) => recordNeeds(scope, settings.fields),
  print: (settings, ctx) => {
    const nodes = settings.fields.map((path) => fieldNode(ctx, path));
    if (settings.columns === 1) return { kind: 'stack', children: nodes };
    const columns: DocNode[][] = Array.from({ length: settings.columns }, () => []);
    for (const [i, node] of nodes.entries()) columns[i % settings.columns]?.push(node);
    return {
      kind: 'columns',
      widths: columns.map(() => 1),
      children: columns.map((children): DocNode => ({ kind: 'stack', children })),
    };
  },
});
