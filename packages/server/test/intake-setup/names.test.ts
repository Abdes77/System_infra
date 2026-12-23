// How a set-up cleans, compares and keys the names of an old system. `slug` and `freeKey` are
// compared with the builder's own functions, so the two cannot drift apart.
import { KEY_PATTERN } from '@erp/config';
import { describe, expect, it } from 'vitest';
import * as builder from '../../../builder/src/schema-editor/model.ts';
import {
  cleanLabel,
  freeKey,
  itemLabel,
  keyMatches,
  labelKey,
  labelText,
  nameKey,
  objectKey,
  slug,
  wishKeys,
} from '../../src/intake-setup/names.ts';
import { ids, wishes } from './support.ts';

const ID = '0190f5b0-0000-7000-8000-0123456789ab';

describe('names: slug and freeKey', () => {
  const SLUGS: [string, string][] = [
    ['Employees', 'employees'],
    ['Café (cm)', 'cafe_cm'],
    ['Årsomsättning', 'arsomsattning'],
    ['ÅÄÖ é', 'aao_e'],
    ['2nd phone', 'k_2nd_phone'],
    ['1234567890123456789012345678901234567890', 'k_1234567890123456789012345678'],
    ['a'.repeat(60), 'a'.repeat(30)],
    [`${'b'.repeat(29)} tail`, 'b'.repeat(29)],
    ['Телефон', ''],
    ['Телефон (SMS)', 'sms'],
    ['電話1', 'k_1'],
    ['  __E-mail__  ', 'e_mail'],
    ['ﬁrst № ²', 'first_no_2'],
    ['$', ''],
    ['', ''],
    ['Straße Ø', 'stra_e'],
  ];

  it('gives the key of a label, as the builder does', () => {
    for (const [label, key] of SLUGS) {
      expect(slug(label), label).toBe(key);
      expect(builder.slug(label), label).toBe(key);
    }
  });

  it('cuts at another length as the builder does', () => {
    for (const [label] of SLUGS) {
      for (const max of [1, 5, 40]) expect(slug(label, max)).toBe(builder.slug(label, max));
    }
  });

  it('gives a free key, and the end of the id when it is taken, as the builder does', () => {
    const long = `x_${'c'.repeat(50)}`;
    const cases: [string, string[], string][] = [
      ['x_a', [], 'x_a'],
      ['x_a', ['x_a'], 'x_a_789ab'],
      ['x_a', ['x_a', 'x_a_789ab'], 'x_a_789ab'],
      [long, [], long.slice(0, 34)],
      [long, [long.slice(0, 34)], `${long.slice(0, 29)}_789ab`],
    ];
    for (const [base, taken, key] of cases) {
      expect(freeKey(base, ID, new Set(taken))).toBe(key);
      expect(builder.freeKey(base, ID, new Set(taken))).toBe(key);
    }
  });
});

describe('names: labels', () => {
  it('makes one clean line of a label', () => {
    expect(cleanLabel('  First\t\r\n name\u00a0 ')).toBe('First name');
    expect(cleanLabel('a\u0000b\u007fc\u0085d')).toBe('a b c d');
    expect(cleanLabel('\ufeffName\u202e\u2066x\u200f')).toBe('Name x');
    expect(cleanLabel('a\ud800b\udc00')).toBe('a b');
    expect(cleanLabel('Cafe\u0301')).toBe('Café');
  });

  it('keeps joiners, pairs and formulas', () => {
    for (const text of ['👩\u200d💻 Team', 'می\u200cخواهم', '𠮷野家', '=1+1']) {
      expect(cleanLabel(text)).toBe(text);
    }
  });

  it('cuts by length and splits no pair', () => {
    expect(cleanLabel('a'.repeat(201))).toHaveLength(200);
    expect(cleanLabel('😀'.repeat(200))).toBe('😀'.repeat(100));
    expect(cleanLabel(`${'a'.repeat(199)}😀`)).toBe('a'.repeat(199));
    expect(cleanLabel('ab cd', 3)).toBe('ab');
    // U+0958 becomes two characters in NFC: the cut comes after it.
    expect(cleanLabel('\u0958'.repeat(200))).toHaveLength(200);
  });

  it('is the same when it is cleaned twice', () => {
    for (const text of ['  a  b ', `${'a'.repeat(199)} b`, '\u0958'.repeat(150), 'x\u2028y']) {
      expect(cleanLabel(cleanLabel(text))).toBe(cleanLabel(text));
    }
  });

  it('calls an item by its label, else its key, else its number', () => {
    expect(itemLabel(' Name ', 'k', 3)).toBe('Name');
    expect(itemLabel(' \u0000', ' cf_12 ', 3)).toBe('cf_12');
    expect(itemLabel('', '\u202e', 3)).toBe('#3');
  });

  it('gives a label under en and the language of the workspace', () => {
    expect(labelText('Namn', 'sv')).toEqual({ en: 'Namn', sv: 'Namn' });
    expect(labelText('Nome', 'pt-BR')).toEqual({ en: 'Nome', 'pt-BR': 'Nome' });
    expect(labelText('Name', 'en')).toEqual({ en: 'Name' });
    for (const bad of ['', 'Swedish', '__proto__', 'sv_SE']) {
      expect(labelText('Name', bad)).toEqual({ en: 'Name' });
    }
  });
});

describe('names: comparing', () => {
  it('tells different names apart in every script', () => {
    const pairs = [
      ['Телефон 2', 'Адрес 2'],
      ['Телефон (SMS)', 'Адрес (SMS)'],
      ['電話1', '住所1'],
      ['ハス', 'バス'],
      ['$', '%'],
      // Written with a variation selector, a mark, as old systems store emoji.
      ['\u260e\ufe0f', '\u2709\ufe0f'],
      ['#\ufe0f\u20e3', '*\ufe0f\u20e3'],
      ['ハ\u309bス', 'ハ\u309cス'],
      ['и', 'й'],
      [`${'a'.repeat(250)}b`, `${'a'.repeat(250)}c`],
    ] as const;
    for (const [a, b] of pairs) expect(nameKey(a), `${a} / ${b}`).not.toBe(nameKey(b));
  });

  it('finds equal names despite accents of Latin letters, case and signs', () => {
    const pairs = [
      ['Företag', 'foretag'],
      ['E-mail', 'E mail'],
      ['Телефон', 'телефон'],
      ['İstanbul', 'istanbul'],
      ['バス', 'ﾊﾞｽ'],
      ['й', 'и\u0306'],
      ['\u03aa\u0301', '\u0390'],
      ['  Name: ', 'name'],
      ['\u260e\ufe0f Телефон', 'Телефон'],
      ['\u260e\ufe0f', '\u260e'],
    ] as const;
    for (const [a, b] of pairs) expect(nameKey(a), `${a} / ${b}`).toBe(nameKey(b));
  });

  it('keeps no sign at the ends and compares a name of signs as it is', () => {
    expect(nameKey('(Phone) - 2!')).toBe('phone_2');
    expect(nameKey(' $ ')).toBe('=$');
    expect(nameKey('')).toBe('=');
    expect(nameKey('\u0301')).toBe('=\u0301');
  });

  it('matches a key only with a label of which the key lost nothing', () => {
    expect(keyMatches('Phone 2', 'x_phone_2')).toBe(true);
    expect(keyMatches('Företag', 'foretag')).toBe(true);
    expect(keyMatches('Телефон (SMS)', 'x_sms')).toBe(false);
    expect(keyMatches('Straße', slug('Straße'))).toBe(false);
    expect(keyMatches('a'.repeat(60), `x_${slug('a'.repeat(60))}`)).toBe(false);
    expect(keyMatches('$', 'x_')).toBe(false);
    expect(keyMatches('', '')).toBe(false);
  });

  it('keeps the signs of an option', () => {
    expect(labelKey('C')).not.toBe(labelKey('C++'));
    expect(labelKey(' In  Progress ')).toBe(labelKey('in progress'));
    expect(labelKey('é')).not.toBe(labelKey('e'));
  });
});

describe('names: keys', () => {
  it('makes the key of a new object, with a fallback for a label without a Latin letter', () => {
    expect(objectKey('Förnamn', ID, new Set(), 'field')).toBe('x_fornamn');
    expect(objectKey('Телефон', ID, new Set(), 'field')).toBe('x_field');
    expect(objectKey('Телефон', ID, new Set(), 'type')).toBe('x_type');
    expect(objectKey('Name', ID, new Set(['x_name']), 'field')).toBe('x_name_789ab');
  });

  it('goes on to twelve digits, then to a counter, and stays a valid key', () => {
    const long = 'd'.repeat(60);
    for (const label of ['Name', long, '2nd', '']) {
      const taken = new Set<string>();
      for (let i = 0; i < 6; i++) {
        const key = objectKey(label, ID, taken, 'type');
        expect(key).toMatch(KEY_PATTERN);
        expect(taken.has(key)).toBe(false);
        taken.add(key);
      }
      expect([...taken][2]).toMatch(/_0123456789ab$/);
      expect([...taken][3]).toMatch(/_3$/);
    }
    const upper = objectKey('Name', ID.toUpperCase(), new Set(['x_name']), 'field');
    expect(upper).toMatch(KEY_PATTERN);
  });

  it('names every wish once', () => {
    const typeId = ids()();
    const type = { label: 'T', pluralLabel: 'Ts' };
    const field = (key: string, owner: { typeId: string } | { newType: string }) =>
      ({ key, owner, label: 'F', type: 'text' }) as const;
    const keys = wishKeys(
      wishes({
        types: ['a', 'a', 'a~2', 'a'].map((key) => ({ key, ...type })),
        fields: [
          field('n', { typeId }),
          field('n', { newType: 'a' }),
          field('n', { typeId }),
          field('b:c', { newType: 'a' }),
          field('c', { newType: 'a:b' }),
        ],
        options: [{ key: 'o', typeId, fieldId: typeId, options: [] }],
      }),
    );
    expect(keys).toEqual({
      types: ['type:a', 'type:a~2', 'type:a~2~2', 'type:a~3'],
      fields: [
        `field:${typeId}:n`,
        'field:new:a:n',
        `field:${typeId}:n~2`,
        'field:new:a:b:c',
        'field:new:a:b:c~2',
      ],
      options: ['options:o'],
    });
  });
});
