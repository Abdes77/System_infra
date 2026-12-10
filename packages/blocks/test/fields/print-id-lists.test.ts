// The print and list text of `multiReference` (the labels of its records) and `attachment` (the
// number of files, catalog text), design part 03, 4.1 and T03S02.
import { describe, expect, it } from 'vitest';
import type { PrintContext } from '../../src/contract.ts';
import { filesKey, filesText } from '../../src/fields/format.ts';
import { printValue } from '../../src/fields/printValue.ts';

const texts: Record<string, string> = {
  'field.empty': '—',
  'field.files_one': '{{count}} file',
  'field.files_other': '{{count}} files',
};
const ctx = {
  lang: 'en',
  t: (k: string) => texts[k] ?? k,
  label: (typeId: string, id: string) =>
    typeId === 'type-a'
      ? ({ r1: 'Acme', r2: 'Globex', r3: '' } as Record<string, string>)[id]
      : undefined,
} as unknown as PrintContext;
const many = { id: 'f', key: 'f', type: 'multiReference', targetTypeId: 'type-a' } as const;
const files = { id: 'g', key: 'g', type: 'attachment' } as const;

describe('printValue of a multiReference', () => {
  it('joins the labels in the order of the ids', () => {
    expect(printValue(many, ['r2', 'r1'], ctx)).toBe('Globex, Acme');
  });
  it('shows nothing for an id without a label', () => {
    expect(printValue(many, ['r1', 'gone', 'r3'], ctx)).toBe('Acme');
    expect(printValue(many, ['gone'], ctx)).toBe('—');
  });
  it('shows the empty text for no value', () => {
    expect(printValue(many, [], ctx)).toBe('—');
    expect(printValue(many, null, ctx)).toBe('—');
  });
  it('shows no label without a target type', () => {
    expect(printValue({ ...many, targetTypeId: undefined }, ['r1'], ctx)).toBe('—');
  });
});

describe('printValue of an attachment', () => {
  it('gives the number of files from the catalog', () => {
    expect(printValue(files, ['a', 'b'], ctx)).toBe('2 files');
    expect(printValue(files, ['a'], ctx)).toBe('1 file');
    expect(printValue(files, [], ctx)).toBe('—');
  });
  it('writes the number in the language', () => {
    const ar = { ...ctx, lang: 'ar-EG' } as PrintContext;
    expect(
      printValue(
        files,
        Array.from({ length: 12 }, (_, i) => `f${i}`),
        ar,
      ),
    ).toBe('١٢ files');
  });
  it('picks the catalog key by count', () => {
    expect([filesKey(0), filesKey(1), filesKey(2)]).toEqual([
      'field.files_other',
      'field.files_one',
      'field.files_other',
    ]);
    expect(filesText('{{count}} Dateien', 3, 'de')).toBe('3 Dateien');
  });
});
