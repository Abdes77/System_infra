// `print.text`: a text in the reader's language whose segments `{= <formula> }` are the
// formula's text on the printed record, empty when the formula gives nothing (design part 10,
// decision 2.16).
import type { DocNode } from '../model.ts';
import { definePrint, type PrintNeed } from '../walk.ts';
import { pickText, printedRecord } from './common.ts';
import { textFormulas, textSegments } from './settings/segments.ts';
import { type TextSettings, textSettingsDef } from './settings/text.ts';

export const printText = definePrint<TextSettings>({
  ...textSettingsDef,
  feature: 'print.templates',
  // The needs know no language: the formulas of every language are asked for, once each.
  needs: (settings, scope) => {
    const printed = printedRecord(scope);
    if (!printed) return [];
    const formulas = new Set(Object.values(settings.text).flatMap(textFormulas));
    return [...formulas].map(
      (formula): PrintNeed => ({
        source: 'formula',
        typeId: printed.typeId,
        id: printed.id,
        formula,
      }),
    );
  },
  print: (settings, ctx) => {
    const printed = printedRecord(ctx.scope);
    const text = textSegments(pickText(settings.text, ctx.lang))
      .map((s) => {
        if ('text' in s) return s.text;
        if (!printed) return '';
        return ctx.formula(printed.typeId, printed.id, s.formula)?.text ?? '';
      })
      .join('');
    const node: DocNode = { kind: 'text', text };
    if (settings.style !== undefined) node.style = settings.style;
    if (settings.align !== undefined) node.align = settings.align;
    if (settings.bold !== undefined) node.bold = settings.bold;
    return node;
  },
});
