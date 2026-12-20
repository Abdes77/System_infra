// `print.barcode`: Code 128 and QR codes of a field, a formula or a text; an empty or
// unencodable value prints nothing.
import { describe, expect, it } from 'vitest';
import { printBarcode } from '../../src/blocks/barcode.ts';
import type { BarcodeSettings } from '../../src/blocks/settings/barcode.ts';
import { barcodeSvg } from '../../src/svg/index.ts';
import { buildTree } from '../../src/walk.ts';
import { F, fakeCtx, INV1, INVOICE, printWalk, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printBarcode.settings.safeParse(s).success;
const parse = (s: object): BarcodeSettings => printBarcode.settings.parse(s);
const EPC = 'BCD\n002\n1\nSCT\n\nAcme B.V.\nNL91ABNA0417164300\nEUR123.45';

describe('print.barcode settings', () => {
  it('accepts each format and source, text of 500, heights 5 and 60', () => {
    expect(ok({ format: 'code128', source: { fieldId: F.number } })).toBe(true);
    expect(ok({ format: 'qr', source: { formula: 'epc()' }, showText: true })).toBe(true);
    expect(ok({ format: 'qr', source: { text: 'x'.repeat(500) }, heightMm: 5 })).toBe(true);
    expect(ok({ format: 'code128', source: { text: 'A' }, heightMm: 60 })).toBe(true);
  });

  it('refuses another format, mixed or empty sources, long text, heights 4.9 and 61', () => {
    expect(ok({ format: 'ean13', source: { text: 'A' } })).toBe(false);
    expect(ok({ format: 'qr', source: { text: 'x'.repeat(501) } })).toBe(false);
    expect(ok({ format: 'qr', source: { text: '' } })).toBe(false);
    expect(ok({ format: 'qr', source: { formula: ' ' } })).toBe(false);
    expect(ok({ format: 'qr', source: { formula: 'x'.repeat(4001) } })).toBe(false);
    expect(ok({ format: 'qr', source: { fieldId: 'number' } })).toBe(false);
    expect(ok({ format: 'qr', source: { fieldId: F.number, text: 'A' } })).toBe(false);
    expect(ok({ format: 'qr', source: {} })).toBe(false);
    expect(ok({ format: 'qr', source: { text: 'A' }, heightMm: 4.9 })).toBe(false);
    expect(ok({ format: 'qr', source: { text: 'A' }, heightMm: 61 })).toBe(false);
  });
});

describe('print.barcode needs', () => {
  it('needs the record field, the formula, or nothing for a text', () => {
    expect(
      printBarcode.needs?.(parse({ format: 'qr', source: { fieldId: F.number } }), SCOPE),
    ).toEqual([
      { source: 'records', kind: 'record', typeId: INVOICE, id: INV1, fields: [F.number] },
    ]);
    expect(
      printBarcode.needs?.(parse({ format: 'qr', source: { formula: 'epc()' } }), SCOPE),
    ).toEqual([{ source: 'formula', typeId: INVOICE, id: INV1, formula: 'epc()' }]);
    expect(printBarcode.needs?.(parse({ format: 'qr', source: { text: 'A' } }), SCOPE)).toEqual([]);
    const none = { user: { id: null }, now: SCOPE.now };
    expect(printBarcode.needs?.(parse({ format: 'qr', source: { formula: 'f' } }), none)).toEqual(
      [],
    );
  });
});

describe('print.barcode print', () => {
  for (const format of ['code128', 'qr'] as const) {
    it(`prints a ${format} code of a field as an svg node`, () => {
      const node = printBarcode.print(
        parse({ format, source: { fieldId: F.number } }),
        fakeCtx(),
        {},
      );
      const svg = barcodeSvg({ format, value: 'INV-0042' });
      expect(node).toMatchObject({ kind: 'svg', node: svg, alt: 'INV-0042' });
      expect(node?.kind === 'svg' && node.widthMm > 0 && node.heightMm > 0).toBe(true);
    });

    it(`prints a ${format} code of a formula and of a text`, () => {
      const ctx = fakeCtx({ formulas: { 'epc()': { text: 'PAY-42', value: 'PAY-42' } } });
      const byFormula = printBarcode.print(
        parse({ format, source: { formula: 'epc()' } }),
        ctx,
        {},
      );
      expect(byFormula).toMatchObject({
        kind: 'svg',
        node: barcodeSvg({ format, value: 'PAY-42' }),
      });
      expect(ctx.calls.formulas).toEqual([{ typeId: INVOICE, id: INV1, formula: 'epc()' }]);
      const byText = printBarcode.print(parse({ format, source: { text: 'ABC' } }), fakeCtx(), {});
      expect(byText).toMatchObject({ kind: 'svg', node: barcodeSvg({ format, value: 'ABC' }) });
    });

    it(`gives null for an empty ${format} value`, () => {
      expect(
        printBarcode.print(parse({ format, source: { fieldId: F.secret } }), fakeCtx(), {}),
      ).toBeNull();
      expect(
        printBarcode.print(parse({ format, source: { formula: 'none' } }), fakeCtx(), {}),
      ).toBeNull();
    });
  }

  it('passes the height on: the bar height of Code 128, the side of a QR code', () => {
    const bars = printBarcode.print(
      parse({ format: 'code128', source: { text: 'A1' }, heightMm: 30 }),
      fakeCtx(),
      {},
    );
    expect(bars).toMatchObject({ kind: 'svg', heightMm: 30 });
    const qr = printBarcode.print(
      parse({ format: 'qr', source: { text: EPC }, heightMm: 40 }),
      fakeCtx(),
      {},
    );
    expect(qr).toMatchObject({ kind: 'svg', widthMm: 40, heightMm: 40, alt: EPC });
  });

  it('gives null for a value Code 128 cannot encode', () => {
    const money = parse({ format: 'code128', source: { fieldId: F.total } });
    expect(printBarcode.print(money, fakeCtx(), {})).toBeNull();
    expect(
      printBarcode.print(parse({ format: 'code128', source: { text: EPC } }), fakeCtx(), {}),
    ).toBeNull();
  });

  it('prints the value under the code with showText', () => {
    const node = printBarcode.print(
      parse({ format: 'code128', source: { text: 'A1' }, showText: true }),
      fakeCtx(),
      {},
    );
    expect(node).toMatchObject({
      kind: 'stack',
      children: [
        { kind: 'svg', alt: 'A1' },
        { kind: 'text', text: 'A1' },
      ],
    });
  });

  it('counts an empty value as a notice of the walk', () => {
    const root = {
      id: 'b1',
      type: 'print.barcode',
      v: 1,
      settings: { format: 'qr', source: { fieldId: F.secret } },
    };
    expect(buildTree(root, printWalk(), fakeCtx()).notices).toEqual([
      { nodeId: 'b1', type: 'print.barcode', reason: 'empty' },
    ]);
  });
});
