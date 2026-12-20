// `print.barcode`: a Code 128 or QR code of a field of the printed record, a formula on it or a
// fixed text (design part 10, section 4.2). The only print block that draws: it imports
// `barcodeSvg` of `@erp/print/svg`, which the settings half never reaches. An empty value or one
// the format cannot encode prints nothing (`null`, a notice of the walk).
import type { DocNode } from '../model.ts';
import { barcodeSvg } from '../svg/index.ts';
import { definePrint, type PrintCtx } from '../walk.ts';
import { printedRecord, recordNeed, resolveField } from './common.ts';
import { type BarcodeSettings, barcodeSettingsDef } from './settings/barcode.ts';

/** The text the code holds, formatted as it would print. */
function barcodeValue(settings: BarcodeSettings, ctx: PrintCtx): string {
  const source = settings.source;
  if ('text' in source) return source.text;
  if ('fieldId' in source) {
    const { field, value } = resolveField(ctx, { fieldId: source.fieldId });
    return ctx.format(field ?? { type: 'text' }, value ?? null);
  }
  const printed = printedRecord(ctx.scope);
  if (!printed) return '';
  return ctx.formula(printed.typeId, printed.id, source.formula)?.text ?? '';
}

/** A length of the svg root such as `25mm`, as a number of millimetres. */
function mmOf(value: string | number | undefined): number {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export const printBarcode = definePrint<BarcodeSettings>({
  ...barcodeSettingsDef,
  feature: 'print.templates',
  needs: (settings, scope) => {
    const source = settings.source;
    if ('text' in source) return [];
    if ('fieldId' in source) {
      const need = recordNeed(scope, [source.fieldId]);
      return need ? [need] : [];
    }
    const printed = printedRecord(scope);
    if (!printed) return [];
    return [{ source: 'formula', typeId: printed.typeId, id: printed.id, formula: source.formula }];
  },
  print: (settings, ctx) => {
    const value = barcodeValue(settings, ctx);
    if (value === '') return null;
    const svg = barcodeSvg({
      format: settings.format,
      value,
      ...(settings.heightMm !== undefined ? { heightMm: settings.heightMm } : {}),
    });
    if (!svg) return null;
    const node: DocNode = {
      kind: 'svg',
      node: svg,
      widthMm: mmOf(svg.attrs.width),
      heightMm: mmOf(svg.attrs.height),
      alt: value,
    };
    if (!settings.showText) return node;
    return { kind: 'stack', children: [node, { kind: 'text', text: value }] };
  },
});
