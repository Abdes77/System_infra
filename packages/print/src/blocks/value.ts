// `print.value`: one formula on the printed record as a `field`; the label falls back to the
// formula's text (design part 10, decision 2.16).
import { definePrint } from '../walk.ts';
import { pickText, printedRecord } from './common.ts';
import { type ValueSettings, valueSettingsDef } from './settings/value.ts';

export const printValue = definePrint<ValueSettings>({
  ...valueSettingsDef,
  feature: 'print.templates',
  needs: (settings, scope) => {
    const printed = printedRecord(scope);
    if (!printed) return [];
    return [
      { source: 'formula', typeId: printed.typeId, id: printed.id, formula: settings.formula },
    ];
  },
  print: (settings, ctx) => {
    const printed = printedRecord(ctx.scope);
    const result = printed ? ctx.formula(printed.typeId, printed.id, settings.formula) : null;
    return {
      kind: 'field',
      label: settings.label ? pickText(settings.label, ctx.lang) : settings.formula,
      value: result?.text ?? '',
    };
  },
});
