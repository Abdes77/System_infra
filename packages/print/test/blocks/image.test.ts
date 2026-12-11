// `print.image`: the logo or an attachment field's image; refused data prints an empty image.
import { describe, expect, it } from 'vitest';
import { printImage } from '../../src/blocks/image.ts';
import type { ImageData } from '../../src/model.ts';
import { F, fakeCtx, INV1, INVOICE, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printImage.settings.safeParse(s).success;
const PNG: ImageData = { mime: 'image/png', base64: 'iVBORw0KGgo=' };
const logo = { kind: 'logo' } as const;
const fieldSource = (index: number) => ({ kind: 'field', fieldId: F.logo, index });

describe('print.image settings', () => {
  it('accepts the logo or a field image 0 to 9, sizes 5 to 200 mm, and an alignment', () => {
    expect(ok({ source: logo })).toBe(true);
    expect(ok({ source: fieldSource(0) })).toBe(true);
    expect(ok({ source: fieldSource(9), widthMm: 5, heightMm: 200, align: 'center' })).toBe(true);
    expect(ok({ source: logo, widthMm: 200, heightMm: 5 })).toBe(true);
  });

  it('refuses index -1, 10 or 1.5, sizes 4.9 and 201, other sources', () => {
    expect(ok({ source: fieldSource(-1) })).toBe(false);
    expect(ok({ source: fieldSource(10) })).toBe(false);
    expect(ok({ source: fieldSource(1.5) })).toBe(false);
    expect(ok({ source: logo, widthMm: 4.9 })).toBe(false);
    expect(ok({ source: logo, widthMm: 201 })).toBe(false);
    expect(ok({ source: logo, heightMm: 4.9 })).toBe(false);
    expect(ok({ source: logo, heightMm: 201 })).toBe(false);
    expect(ok({ source: { kind: 'url', url: 'https://x.test/a.png' } })).toBe(false);
    expect(ok({ source: { kind: 'logo', url: 'https://x.test/a.png' } })).toBe(false);
    expect(ok({ source: { kind: 'field', fieldId: F.logo } })).toBe(false);
    expect(ok({ source: logo, align: 'left' })).toBe(false);
    expect(ok({})).toBe(false);
  });
});

describe('print.image', () => {
  it('needs the logo, or the field image of the printed record', () => {
    const lg = printImage.settings.parse({ source: logo });
    expect(printImage.needs?.(lg, SCOPE)).toEqual([{ source: 'image', ref: { kind: 'logo' } }]);
    const fd = printImage.settings.parse({ source: fieldSource(2) });
    expect(printImage.needs?.(fd, SCOPE)).toEqual([
      {
        source: 'image',
        ref: { kind: 'field', typeId: INVOICE, id: INV1, fieldId: F.logo, index: 2 },
      },
    ]);
    expect(printImage.needs?.(fd, { user: { id: null }, now: SCOPE.now })).toEqual([]);
  });

  it('prints the logo with its data, sizes and the catalog alt text', () => {
    const s = printImage.settings.parse({ source: logo, widthMm: 40, align: 'end' });
    const ctx = fakeCtx({ images: { logo: PNG }, catalog: { 'print:logo': 'Logo' } });
    expect(printImage.print(s, ctx, {})).toEqual({
      kind: 'image',
      data: PNG,
      alt: 'Logo',
      widthMm: 40,
      align: 'end',
    });
    expect(ctx.calls.images).toEqual([{ kind: 'logo' }]);
  });

  it('prints a refused field image with null data and the field name as alt', () => {
    const s = printImage.settings.parse({ source: { kind: 'field', fieldId: F.number, index: 0 } });
    const ctx = fakeCtx();
    expect(printImage.print(s, ctx, {})).toEqual({ kind: 'image', data: null, alt: 'Number' });
    expect(ctx.calls.images).toEqual([
      { kind: 'field', typeId: INVOICE, id: INV1, fieldId: F.number, index: 0 },
    ]);
  });

  it('prints a field image with data, and nothing without a printed record', () => {
    const s = printImage.settings.parse({ source: fieldSource(1), heightMm: 30 });
    expect(printImage.print(s, fakeCtx({ images: { [`${F.logo}:1`]: PNG } }), {})).toEqual({
      kind: 'image',
      data: PNG,
      alt: '',
      heightMm: 30,
    });
    const none = fakeCtx({ scope: { user: { id: null }, now: SCOPE.now } });
    expect(printImage.print(s, none, {})).toBeNull();
  });
});
