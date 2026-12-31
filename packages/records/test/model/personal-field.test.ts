// What an own field is (TUP2S01): the twelve types, the label, the values, what may be shown.
import {
  FIELD_TYPE_KEYS,
  type FieldDef,
  isPersonalFieldType,
  normalizePersonalValue,
  normalizeValue,
  PERSONAL_FIELD_TYPES,
  PERSONAL_LABEL_MAX,
  PERSONAL_OPTIONS_MAX,
  type PersonalFieldType,
  personalLabel,
  shownPersonalValue,
  toFieldDef,
} from '@erp/records/model';
import { describe, expect, it } from 'vitest';

const ID = '00000000-0000-4000-8000-000000000001';
const OPTIONS = [
  { id: 'o1', label: 'One' },
  { id: 'o2', label: 'Two' },
  { id: 'o3', label: 'Three' },
];
const own = (type: PersonalFieldType, options = OPTIONS) => ({ id: ID, type, options });
const value = (type: PersonalFieldType, input: unknown) => normalizePersonalValue(own(type), input);
const kept = (v: unknown) => ({ ok: true, value: v });
const no = (code: string) => ({ ok: false, code });

function judged(
  type: PersonalFieldType,
  accepted: [input: unknown, stored: unknown][],
  refused: [input: unknown, code: string][],
) {
  for (const [input, stored] of accepted)
    expect([input, value(type, input)]).toEqual([input, kept(stored)]);
  for (const [input, code] of refused)
    expect([input, value(type, input)]).toEqual([input, no(code)]);
}

describe('own field types', () => {
  it('own field 1: the twelve types, and the limits of a label and of options', () => {
    expect(PERSONAL_FIELD_TYPES).toEqual([
      'text',
      'longText',
      'number',
      'money',
      'date',
      'dateTime',
      'boolean',
      'choice',
      'multiChoice',
      'email',
      'phone',
      'url',
    ]);
    for (const type of PERSONAL_FIELD_TYPES) expect(isPersonalFieldType(type)).toBe(true);
    for (const type of ['', 'Text', 'toString', null, undefined, 1, ['text']]) {
      expect(isPersonalFieldType(type)).toBe(false);
    }
    expect([PERSONAL_LABEL_MAX, PERSONAL_OPTIONS_MAX]).toEqual([80, 50]);
  });

  it('own field 2: every other field type is refused, by name and without a value', () => {
    const others = FIELD_TYPE_KEYS.filter(
      (type) => !(PERSONAL_FIELD_TYPES as readonly string[]).includes(type),
    );
    expect(others).toContain('reference');
    for (const type of others) {
      expect(isPersonalFieldType(type)).toBe(false);
      const field = own(type as PersonalFieldType);
      expect(() => toFieldDef(field)).toThrow(TypeError);
      expect(() => normalizePersonalValue(field, 'secret-value')).toThrow(
        new TypeError(`no own field has the type ${type}`),
      );
    }
  });

  it('own field 3: toFieldDef sets id, key and type, and nothing a definition may require', () => {
    for (const type of PERSONAL_FIELD_TYPES) {
      const loose = {
        ...own(type),
        required: true,
        unique: true,
        indexed: true,
        column: 'x',
        targetTypeId: ID,
      };
      const def = toFieldDef(loose);
      const choice = type === 'choice' || type === 'multiChoice';
      expect(Object.keys(def).sort()).toEqual(
        choice ? ['id', 'key', 'options', 'type'] : ['id', 'key', 'type'],
      );
      expect(def).toMatchObject({ id: ID, type });
      expect(def.key).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
      if (choice) expect(def.options).toStrictEqual([{ id: 'o1' }, { id: 'o2' }, { id: 'o3' }]);
    }
  });
});

describe('own field values', () => {
  it('own field 4: text', () => {
    judged(
      'text',
      [
        [' Ann ', 'Ann'],
        ['<b>x</b>', '<b>x</b>'],
        ['a \u{1f600}', 'a \u{1f600}'],
        ['x'.repeat(500), 'x'.repeat(500)],
      ],
      [
        ['x'.repeat(501), 'too_long'],
        ['a\nb', 'invalid_format'],
        [7, 'invalid_type'],
      ],
    );
  });

  it('own field 5: longText', () => {
    judged(
      'longText',
      [
        ['a\nb ', 'a\nb '],
        ['  \n ', null],
      ],
      [
        ['x'.repeat(20001), 'too_long'],
        [['a'], 'invalid_type'],
      ],
    );
  });

  it('own field 6: number', () => {
    judged(
      'number',
      [
        [1.5, 1.5],
        [-0, 0],
      ],
      [
        ['1', 'invalid_type'],
        [Number.NaN, 'invalid_type'],
        [2 ** 53, 'out_of_range'],
      ],
    );
  });

  it('own field 7: money', () => {
    judged(
      'money',
      [
        [
          { amount: 1234, currency: 'EUR' },
          { amount: 1234, currency: 'EUR' },
        ],
      ],
      [
        [{ amount: 1.5, currency: 'EUR' }, 'invalid_format'],
        [{ amount: 1, currency: 'eur' }, 'invalid_format'],
        [{ amount: 1, currency: 'E\u0000R' }, 'invalid_format'],
        [12, 'invalid_type'],
      ],
    );
  });

  it('own field 8: date', () => {
    judged(
      'date',
      [['2028-02-29', '2028-02-29']],
      [
        ['2027-02-29', 'invalid_format'],
        ['0000-01-01', 'invalid_format'],
        ['1.2.2027', 'invalid_format'],
      ],
    );
  });

  it('own field 9: dateTime', () => {
    judged(
      'dateTime',
      [['2027-01-01T10:00+02:00', '2027-01-01T08:00:00.000Z']],
      [
        ['2027-01-01T10:00', 'invalid_format'],
        ['2027-01-01', 'invalid_format'],
      ],
    );
  });

  it('own field 10: boolean', () => {
    judged(
      'boolean',
      [
        [true, true],
        [false, false],
      ],
      [
        ['true', 'invalid_type'],
        [0, 'invalid_type'],
      ],
    );
  });

  it('own field 11: choice', () => {
    judged(
      'choice',
      [['o2', 'o2']],
      [
        ['o9', 'unknown_option'],
        ['Two', 'unknown_option'],
        [['o2'], 'invalid_type'],
      ],
    );
  });

  it('own field 12: multiChoice', () => {
    judged(
      'multiChoice',
      [
        [
          ['o3', 'o1', 'o3'],
          ['o1', 'o3'],
        ],
        [[], null],
      ],
      [
        [['o1', 'o9'], 'unknown_option'],
        ['o1', 'invalid_type'],
      ],
    );
  });

  it('own field 13: email', () => {
    judged(
      'email',
      [[' Ann@Mail.Test ', 'ann@mail.test']],
      [
        ['ann', 'invalid_format'],
        ['a\u0000@mail.test', 'invalid_format'],
        ['a\ud800@mail.test', 'invalid_format'],
      ],
    );
  });

  it('own field 14: phone', () => {
    judged(
      'phone',
      [['+49 (30) 12-34.5', '+493012345']],
      [
        ['12', 'invalid_format'],
        ['call me', 'invalid_format'],
      ],
    );
  });

  it('own field 15: url, http and https only', () => {
    judged(
      'url',
      [
        ['https://example.test/a?b=1', 'https://example.test/a?b=1'],
        ['http://example.test', 'http://example.test'],
      ],
      [['ftp://example.test', 'invalid_format']],
    );
  });

  it('own field 16: url, a script or local address is refused as in an ordinary url field', () => {
    const ordinary: FieldDef = { id: ID, key: 'site', type: 'url' };
    for (const input of [
      'javascript:alert(1)',
      'data:text/html,<script>1</script>',
      'file:///etc/passwd',
      'JaVaScRiPt:alert(1)',
      '  javascript:alert(1)',
      'example.test/a',
    ]) {
      expect([input, value('url', input)]).toEqual([input, no('invalid_format')]);
      expect(value('url', input)).toEqual(normalizeValue(ordinary, input));
    }
  });

  it('own field 17: null, undefined and the empty text are no value in every type', () => {
    for (const type of PERSONAL_FIELD_TYPES) {
      expect(value(type, null)).toEqual(kept(null));
      expect(value(type, undefined)).toEqual(kept(null));
      expect(value(type, '')).toEqual(normalizeValue(toFieldDef(own(type)), ''));
    }
    for (const type of ['text', 'longText', 'date', 'choice', 'email', 'phone', 'url'] as const) {
      expect(value(type, '')).toEqual(kept(null));
    }
  });

  it('own field 18: NUL and half a surrogate pair in text, longText and url', () => {
    for (const bad of ['a\u0000b', 'a\ud83d', '\ude00b', '\u0000']) {
      expect(value('text', bad)).toEqual(no('invalid_format'));
      expect(value('longText', bad)).toEqual(no('invalid_format'));
      expect(value('url', `https://example.test/${bad}`)).toEqual(no('invalid_format'));
    }
    expect(value('url', '\u0000https://example.test')).toEqual(no('invalid_format'));
    expect(value('longText', 'a\u{1f600}')).toEqual(kept('a\u{1f600}'));
  });

  it('own field 19: an option id that cannot be stored is refused too', () => {
    const bad = [{ id: 'o\u0000', label: 'x' }];
    expect(normalizePersonalValue(own('choice', bad), 'o\u0000')).toEqual(no('invalid_format'));
    expect(normalizePersonalValue(own('multiChoice', bad), ['o\u0000'])).toEqual(
      no('invalid_format'),
    );
  });

  it('own field 20: an option of another field is unknown', () => {
    const other = [{ id: 'p1', label: 'Other' }];
    expect(normalizePersonalValue(own('choice', other), 'o1')).toEqual(no('unknown_option'));
    expect(normalizePersonalValue(own('multiChoice', other), ['p1', 'o1'])).toEqual(
      no('unknown_option'),
    );
  });
});

describe('own field shown values', () => {
  it('own field 21: a taken-away option of a choice is not shown', () => {
    const left = own('choice', OPTIONS.slice(1));
    expect(shownPersonalValue(left, 'o1')).toBeNull();
    expect(shownPersonalValue(left, 'o2')).toBe('o2');
  });

  it('own field 22: a taken-away option of a multiChoice is left out, none left is null', () => {
    const left = own('multiChoice', OPTIONS.slice(1));
    expect(shownPersonalValue(left, ['o1', 'o2', 'o3'])).toEqual(['o2', 'o3']);
    expect(shownPersonalValue(left, ['o1'])).toBeNull();
    expect(shownPersonalValue(own('multiChoice', []), ['o1'])).toBeNull();
    // In the order the options have now, not the one they had when the value was stored.
    expect(shownPersonalValue(own('multiChoice'), ['o3', 'o1'])).toEqual(['o1', 'o3']);
    // A stored value that is no list holds no option.
    expect(shownPersonalValue(own('multiChoice'), 'o1')).toBeNull();
  });

  it('own field 23: the value of another type is shown as stored', () => {
    expect(shownPersonalValue(own('text', []), 'o1')).toBe('o1');
    expect(shownPersonalValue(own('boolean', []), false)).toBe(false);
    expect(shownPersonalValue(own('number', []), 0)).toBe(0);
  });
});

describe('own field labels', () => {
  const label = (v: string) => ({ ok: true, value: v });

  it('own field 24: white space around it is taken off', () => {
    expect(personalLabel(' \t My note \n ')).toEqual(label('My note'));
    expect(personalLabel('a \u{1f469}\u200d\u{1f4bb}')).toEqual(
      label('a \u{1f469}\u200d\u{1f4bb}'),
    );
  });

  it('own field 25: nothing to see is required', () => {
    for (const input of [
      null,
      undefined,
      '',
      '   ',
      '\u0000',
      '\u0007\u001b',
      '\u200b\u2060',
      '\ufff9\ufffb',
      '\u3164',
      '\ufe0f',
      '\u2800',
    ]) {
      expect([input, personalLabel(input)]).toEqual([input, no('required')]);
    }
  });

  it('own field 26: 80 code points pass, 81 are too long, an emoji counts as one', () => {
    for (const char of ['x', '\u{1f600}']) {
      expect(personalLabel(` ${char.repeat(80)} `)).toEqual(label(char.repeat(80)));
      expect(personalLabel(char.repeat(81))).toEqual(no('too_long'));
    }
  });

  it('own field 27: line breaks, control characters, unstorable text and other inputs', () => {
    for (const input of [
      'a\nb',
      'a\r\nb',
      'a\tb',
      'a\u0085b',
      'a\u2028b',
      'a\u2029b',
      'a\u007fb',
      'a\u0000',
      'a\ud83d',
      '\udc00',
      7,
      {},
      ['a'],
    ]) {
      expect([input, personalLabel(input)]).toEqual([input, no('invalid_format')]);
    }
  });

  it('own field 28: markup stays the text it is', () => {
    for (const text of ['<b>x</b>', '<img src=x onerror=alert(1)>', '&amp; "q" {{x}}']) {
      expect(personalLabel(text)).toEqual(label(text));
    }
  });
});
