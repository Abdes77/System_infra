// `print.totals`: labelled values of the printed record, fields or formulas, as key-value rows
// (design part 10, section 4.2).
import type { DocNode } from '../model.ts';
import { definePrint, type PrintNeed } from '../walk.ts';
import { pickText, printedRecord, recordNeed, resolveField } from './common.ts';
import { type TotalsSettings, totalsSettingsDef } from './settings/totals.ts';

export const printTotals = definePrint<TotalsSettings>({
  ...totalsSettingsDef,
  feature: 'print.templates',
  needs: (settings, scope) => {
    const printed = printedRecord(scope);
    if (!printed) return [];
    const fields: string[] = [];
    const formulas: string[] = [];
    for (const r of settings.rows) {
      if (r.fieldId !== undefined && !fields.includes(r.fieldId)) fields.push(r.fieldId);
      if (r.formula !== undefined && !formulas.includes(r.formula)) formulas.push(r.formula);
    }
    const needs: PrintNeed[] = [];
    const record = fields.length > 0 ? recordNeed(scope, fields) : null;
    if (record) needs.push(record);
    for (const formula of formulas) {
      needs.push({ source: 'formula', typeId: printed.typeId, id: printed.id, formula });
    }
    return needs;
  },
  print: (settings, ctx) => {
    const printed = printedRecord(ctx.scope);
    const rows = settings.rows.map((r) => {
      let label: string;
      let value: string;
      if (r.fieldId !== undefined) {
        const { field, value: raw } = resolveField(ctx, { fieldId: r.fieldId });
        label = r.label ? pickText(r.label, ctx.lang) : pickText(field?.name, ctx.lang);
        value = ctx.format(field ?? { type: 'text' }, raw ?? null);
      } else {
        const formula = r.formula ?? '';
        label = r.label ? pickText(r.label, ctx.lang) : formula;
        value = printed ? (ctx.formula(printed.typeId, printed.id, formula)?.text ?? '') : '';
      }
      return r.strong ? { label, value, strong: true } : { label, value };
    });
    const node: DocNode = { kind: 'keyValues', rows, align: settings.align };
    return node;
  },
});
