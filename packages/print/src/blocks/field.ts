// `print.field`: one field of the printed record, or of a record reached through references;
// a field the person cannot see prints its label and an empty value (design part 10, 2.15).
import { definePrint } from '../walk.ts';
import { fieldNode, recordNeed } from './common.ts';
import { type FieldSettings, fieldSettingsDef } from './settings/field.ts';

export const printField = definePrint<FieldSettings>({
  ...fieldSettingsDef,
  feature: 'print.templates',
  needs: (settings, scope) => {
    const need = recordNeed(scope, [settings.fieldId], settings.via);
    return need ? [need] : [];
  },
  print: (settings, ctx) => fieldNode(ctx, settings, settings.label, settings.showLabel),
});
