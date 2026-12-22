// Names no sound system would hold (Q40.515): a valid result, never an exception.
import { KEY_PATTERN, type LocalizedText, parseConfigDoc } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { planOptions, wantedField, wantedOptions } from '../../src/intake-setup/fields.ts';
import {
  cleanLabel,
  itemLabel,
  keyMatches,
  labelKey,
  labelText,
  nameKey,
  objectKey,
  wishKeys,
} from '../../src/intake-setup/names.ts';
import { ids, SMALL, SMALL_IDS, wishes } from './support.ts';

const MEMBERS = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'prototype'];
const HOSTILE = [
  '',
  ' ',
  '\u0000\u0001\u001f\u007f\u0085',
  '\ud83d',
  '\udc00\ud800',
  '\u202e\u2066\u200e\u061c\ufeff',
  '\u200d\u200c',
  '\u0301\u0301',
  '=1+1',
  '=HYPERLINK("http://e.se")',
  '$ % &',
  '😀',
  '___',
  '𝒜𝓁𝓅𝒽𝒶',
  'ﷺ'.repeat(200),
  'x'.repeat(10_000),
  '_'.repeat(10_000),
  ' '.repeat(10_000),
  `a${'\u0301'.repeat(10_000)}`,
  '😀'.repeat(5_000),
  ...MEMBERS,
];

/** Whether the configuration format takes the text as the name and the key of a field. */
function stored(name: LocalizedText, key: string): void {
  const id = ids(900)();
  const field = {
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: SMALL_IDS.thing, type: 'text', name, order: 90 },
  };
  const doc = parseConfigDoc({ ...SMALL.doc, objects: [...SMALL.doc.objects, field] });
  expect(doc.objects.find((o) => o.id === id)?.key).toBe(key);
}

describe('hostile: names', () => {
  it('gives every text a label and a key the configuration takes', () => {
    for (const text of HOSTILE) {
      const label = itemLabel(text, text, 1);
      expect(label).not.toBe('');
      expect(label.length).toBeLessThanOrEqual(200);
      expect([...label].length).toBeLessThanOrEqual(200);
      expect(label.isWellFormed()).toBe(true);
      stored(labelText(label, 'sv'), objectKey(label, ids()(), new Set(), 'field'));
    }
  });

  it('compares every text with every other', () => {
    for (const a of HOSTILE) {
      expect(nameKey(a)).not.toBe('');
      expect(nameKey(cleanLabel(a, 20_000))).toBe(nameKey(a));
      expect(labelKey(cleanLabel(a))).toBe(labelKey(a));
      for (const b of HOSTILE) expect(typeof keyMatches(a, b)).toBe('boolean');
    }
  });

  it('leaves no control character and turns no text around', () => {
    expect(cleanLabel('Pay\u0000roll\u001b[31m')).toBe('Pay roll [31m');
    expect(cleanLabel('invoice\u202egpj.exe')).toBe('invoice gpj.exe');
  });

  it('cuts 10,000 characters to 200', () => {
    expect(cleanLabel('x'.repeat(10_000))).toBe('x'.repeat(200));
    expect(nameKey('x'.repeat(10_000))).toHaveLength(10_000);
  });

  it('keeps a formula as the text it is', () => {
    expect(itemLabel('=1+1', 'k', 1)).toBe('=1+1');
    expect(nameKey('=1+1')).toBe('1_1');
    expect(objectKey('=1+1', ids()(), new Set(), 'field')).toBe('x_k_1_1');
  });

  it('names what has no letter, no label and no key', () => {
    expect(objectKey('$ % &', ids()(), new Set(), 'type')).toBe('x_type');
    expect(itemLabel('', '', 7)).toBe('#7');
    expect(nameKey('$ % &')).toBe('=$ % &');
  });

  it('gives 5,000 equal labels 5,000 keys', () => {
    const hex = (n: number, digits: number) => n.toString(16).padStart(digits, '0');
    const kinds: Record<string, (i: number) => string> = {
      'last five digits differ': (i) => `00000000-0000-7000-8000-${hex(i, 12)}`,
      'last five digits equal': (i) => `00000000-0000-7000-8000-${hex(i, 7)}0000a`,
      'last twelve digits equal': (i) => `${hex(i, 8)}-0000-7000-8000-00000000000a`,
    };
    for (const [kind, idOf] of Object.entries(kinds)) {
      for (const label of ['Name', 'Телефон', 'y'.repeat(80)]) {
        const taken = new Set<string>();
        for (let i = 0; i < 5_000; i++) {
          const key = objectKey(label, idOf(i), taken, 'field');
          if (!KEY_PATTERN.test(key) || taken.has(key)) expect.fail(`${kind}: ${key} at ${i}`);
          taken.add(key);
        }
        expect(taken.size).toBe(5_000);
      }
    }
  });

  it('gives 5,000 equal wishes 5,000 item keys', () => {
    const field = { key: 'n', owner: { newType: 't' }, label: 'N', type: 'text' } as const;
    const keys = wishKeys(wishes({ fields: Array.from({ length: 5_000 }, () => field) }));
    expect(new Set(keys.fields).size).toBe(5_000);
  });
});

describe('hostile: options', () => {
  it('makes two options of two empty labels', () => {
    const byKey = wantedOptions([
      { key: 'a1', label: '', order: 1 },
      { key: 'a2', label: ' ', order: 1 },
    ]);
    expect(byKey.map((o) => o.label)).toEqual(['a1', 'a2']);
    const byNumber = wantedOptions([
      { key: '\u0000', label: '', order: 1 },
      { key: '\u0001', label: '\u202e', order: 1 },
    ]);
    expect(byNumber.map((o) => o.label)).toEqual(['#1', '#2']);
  });

  it('keeps an option whose key is a member of every object', () => {
    const wished = MEMBERS.map((key, order) => ({ key, label: key, order }));
    const { optionIds, added } = planOptions(wished, [], ids());
    expect(Object.keys(optionIds)).toEqual(MEMBERS);
    expect(added).toHaveLength(MEMBERS.length);
    for (const [i, key] of MEMBERS.entries()) {
      expect(Object.getOwnPropertyDescriptor(optionIds, key)?.value).toBe(added[i]?.id);
    }
    expect(Object.getPrototypeOf(optionIds)).toBe(Object.prototype);
    expect(Object.keys(JSON.parse(JSON.stringify(optionIds)))).toEqual(MEMBERS);
  });

  it('takes hostile labels and places as options', () => {
    const options = HOSTILE.map((label, i) => ({
      key: `${i}`,
      label,
      order: [Number.NaN, Number.POSITIVE_INFINITY, -1][i % 3] as number,
    }));
    const field = { key: 'f', owner: { newType: 't' }, label: '', type: 'choice' } as const;
    const wanted = wantedField({ ...field, options }, ids()(), undefined);
    expect(wanted.type).toBe('choice');
    const { optionIds, added } = planOptions(wanted.options, [], ids());
    expect(Object.keys(optionIds)).toHaveLength(HOSTILE.length);
    expect(new Set(added.map((a) => labelKey(a.label))).size).toBe(added.length);
    for (const a of added) expect(a.label).not.toBe('');
  });
});
