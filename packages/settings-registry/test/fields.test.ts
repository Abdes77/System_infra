// Ported from the owner's repository (THIRD_PARTY.md): packages/settings/src/fields.test.ts,
// adapted to catalog label keys, zod issue codes instead of English messages, `f.choice` for
// select and multi-select, and the new `money`, `duration` and `time` builders.
import { describe, expect, it } from 'vitest';
import {
  type AnyField,
  blankValue,
  describeField,
  type FieldDescription,
  f,
  problemsOf,
} from '../src/fields.ts';
import { walkField } from '../src/index.ts';
import { SettingDeclarationError } from '../src/names.ts';

function parse(field: AnyField, value: unknown) {
  const result = field.schema.safeParse(value);
  return result.success
    ? { ok: true as const, value: result.data }
    : { ok: false as const, problems: problemsOf(result.error) };
}

/** Issue codes, with the token of a custom issue: `custom:duplicate`. */
function codes(field: AnyField, value: unknown): string[] {
  const result = field.schema.safeParse(value);
  if (result.success) return [];
  return result.error.issues.map((issue) =>
    issue.code === 'custom' ? `custom:${issue.message}` : issue.code,
  );
}

const opt = (value: string) => ({ value, labelKey: `test:option.${value}` });

describe('text', () => {
  it('trims, and enforces length and single line', () => {
    const field = f.text({ minLength: 1, maxLength: 5 });
    expect(parse(field, '  abc  ')).toEqual({ ok: true, value: 'abc' });
    expect(codes(field, '   ')).toEqual(['too_small']);
    expect(codes(field, 'abcdef')).toEqual(['too_big']);
    expect(codes(field, 'a\nb')).toEqual(['custom:single_line']);
    expect(parse(f.text({ multiline: true }), 'a\nb').ok).toBe(true);
    expect(parse(field, 5).ok).toBe(false);
    expect(parse(field, null).ok).toBe(false);
  });

  it('refuses the NUL character, which a jsonb column cannot hold', () => {
    expect(codes(f.text(), 'a\u0000b')).toEqual(['custom:unsavable_character']);
    const tags = f.list(f.text({ minLength: 1, maxLength: 120 }), { unique: true });
    expect(codes(tags, ['ok', '\u0000'])).toHaveLength(1);
  });

  it('refuses half a surrogate pair, which a jsonb column cannot hold either (TSETS09, F-29)', () => {
    for (const value of ['a\ud800', '\udc00b', 'x\udbffy', '\udc00\ud800']) {
      expect(codes(f.text(), value), JSON.stringify(value)).toEqual(['custom:unsavable_character']);
    }
    expect(codes(f.text({ multiline: true }), 'line\n\udfff')).toEqual([
      'custom:unsavable_character',
    ]);
    // A whole pair is one character and is kept.
    expect(parse(f.text(), 'ok \ud83d\ude00')).toEqual({ ok: true, value: 'ok \ud83d\ude00' });
  });

  it("treats the empty string as 'not set' when the field allows it, whatever the format", () => {
    expect(parse(f.text({ format: 'email' }), '')).toEqual({ ok: true, value: '' });
    expect(parse(f.text({ format: 'email', minLength: 1 }), '').ok).toBe(false);
  });

  it.each([
    ['email', 'Office@Example.com', 'office@example.com'],
    ['color', '#1D4ED8', '#1d4ed8'],
    ['slug', 'roof_age', 'roof_age'],
    ['domain', 'Example.COM', 'example.com'],
    ['url', 'https://example.com/a?b=1', 'https://example.com/a?b=1'],
  ] as const)('accepts and tidies a %s: %s', (format, input, expected) => {
    expect(parse(f.text({ format, minLength: 1 }), input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['email', 'office@'],
    ['email', 'a b@example.com'],
    ['color', 'blue'],
    ['color', '#12345'],
    ['slug', 'Roof Age'],
    ['slug', '1st'],
    ['domain', 'https://example.com'],
    ['domain', 'localhost'],
    ['url', 'javascript:alert(1)'],
    ['url', 'example.com'],
  ] as const)('refuses a bad %s: %s', (format, input) => {
    expect(codes(f.text({ format, minLength: 1 }), input)).toEqual(['invalid_format']);
  });

  it('tidying is idempotent', () => {
    for (const [format, input] of [
      ['email', '  Office@Example.com '],
      ['domain', 'Example.COM'],
      ['color', '#ABCDEF'],
    ] as const) {
      const field = f.text({ format });
      const once = field.schema.parse(input);
      expect(field.schema.parse(once)).toBe(once);
    }
  });

  it('refuses a dropped format and bad limits when declared', () => {
    expect(() => f.text({ format: 'phone' as never })).toThrow(SettingDeclarationError);
    expect(() => f.text({ minLength: 5, maxLength: 4 })).toThrow(SettingDeclarationError);
    expect(() => f.text({ minLength: -1 })).toThrow(SettingDeclarationError);
  });
});

describe('numbers', () => {
  it('enforces range and whole numbers', () => {
    const whole = f.number({ min: 0, max: 100, integer: true, unitKey: 'test:unit.points' });
    expect(parse(whole, 50).ok).toBe(true);
    expect(codes(whole, 50.5)).toEqual(['invalid_type']);
    expect(codes(whole, -1)).toEqual(['too_small']);
    expect(codes(whole, 101)).toEqual(['too_big']);
    expect(parse(whole, '50').ok).toBe(false);
    expect(parse(whole, Number.NaN).ok).toBe(false);
    expect(parse(whole, Number.POSITIVE_INFINITY).ok).toBe(false);
    expect(parse(f.number({ min: 0, max: 1 }), 0.25).ok).toBe(true);
  });

  it('refuses bad limits and a unit that is not a catalog key', () => {
    expect(() => f.number({ min: 2, max: 1 })).toThrow(SettingDeclarationError);
    expect(() => f.number({ min: 0, max: Number.POSITIVE_INFINITY })).toThrow();
    expect(() => f.number({ min: 0, max: 1, unitKey: 'points' })).toThrow(SettingDeclarationError);
  });
});

describe('choice', () => {
  it('accepts only its options and keeps their label keys', () => {
    const field = f.choice([opt('never'), opt('ranges'), opt('exact')]);
    expect(field.description.options).toEqual([
      { value: 'never', labelKey: 'test:option.never' },
      { value: 'ranges', labelKey: 'test:option.ranges' },
      { value: 'exact', labelKey: 'test:option.exact' },
    ]);
    expect(parse(field, 'ranges').ok).toBe(true);
    expect(codes(field, 'sometimes')).toEqual(['invalid_value']);
    expect(() => f.choice([])).toThrow(SettingDeclarationError);
    expect(() => f.choice([opt('a'), opt('a')])).toThrow(SettingDeclarationError);
    expect(() => f.choice([{ value: 'a', labelKey: 'A' }])).toThrow(SettingDeclarationError);
    expect(() => f.choice([opt('a')], { minItems: 1 })).toThrow(SettingDeclarationError);
  });

  it('stores a multiple choice in option order, without duplicates, within its limits', () => {
    const field = f.choice([opt('name'), opt('phone'), opt('email')], {
      multiple: true,
      minItems: 1,
      maxItems: 2,
    });
    expect(parse(field, ['phone', 'name'])).toEqual({ ok: true, value: ['name', 'phone'] });
    expect(codes(field, ['name', 'name'])).toContain('custom:duplicate');
    expect(codes(field, [])).toContain('too_small');
    expect(codes(field, ['name', 'phone', 'email'])).toContain('too_big');
    expect(parse(field, ['fax']).ok).toBe(false);
    expect(parse(field, 'name').ok).toBe(false);
  });
});

describe('list, object, nullable', () => {
  it('enforces list limits and uniqueness', () => {
    const domains = f.list(f.text({ format: 'domain', minLength: 1 }), {
      itemLabelKey: 'test:domain.one',
      maxItems: 2,
      unique: true,
    });
    expect(parse(domains, ['a.com', 'b.com']).ok).toBe(true);
    expect(codes(domains, ['a.com', 'A.com'])).toEqual(['custom:duplicate']);
    expect(codes(domains, ['a.com', 'b.com', 'c.com'])).toEqual(['too_big']);
    expect(parse(domains, ['localhost']).ok).toBe(false);

    const people = f.list(
      f.object({ name: { labelKey: 'test:name', field: f.text({ minLength: 1 }) } }),
      { minItems: 1, unique: 'name' },
    );
    expect(codes(people, [])).toEqual(['too_small']);
    const duplicate = parse(people, [{ name: 'Ana' }, { name: 'ana' }]);
    expect(duplicate.ok).toBe(false);
    expect(!duplicate.ok && duplicate.problems[0]?.path).toEqual([1, 'name']);
    expect(() => f.list(f.text(), { unique: 'name' })).toThrow(SettingDeclarationError);
    expect(() => f.list(f.text(), { minItems: 3, maxItems: 2 })).toThrow(SettingDeclarationError);
  });

  it('objects are strict and run their cross-property check', () => {
    const field = f.object(
      {
        hot: { labelKey: 'test:hot', field: f.number({ min: 0, max: 100, integer: true }) },
        warm: { labelKey: 'test:warm', field: f.number({ min: 0, max: 100, integer: true }) },
      },
      {
        check: (value) => (value.hot > value.warm ? [] : [{ path: ['hot'], code: 'hot_above' }]),
      },
    );
    expect(parse(field, { hot: 70, warm: 40 }).ok).toBe(true);
    expect(parse(field, { hot: 30, warm: 40 })).toEqual({
      ok: false,
      problems: [{ path: ['hot'], code: 'custom' }],
    });
    expect(codes(field, { hot: 30, warm: 40 })).toEqual(['custom:hot_above']);
    expect(parse(field, { hot: 70 }).ok).toBe(false);
    expect(codes(field, { hot: 70, warm: 40, cold: 1 })).toEqual(['unrecognized_keys']);
    expect(parse(field, null).ok).toBe(false);
    expect(parse(field, [70, 40]).ok).toBe(false);
  });

  it('refuses an own __proto__ or constructor member of a parsed value and pollutes nothing (TSETS09)', () => {
    const item = f.object({ a: { labelKey: 'test:a', field: f.number({ min: 0, max: 9 }) } });
    const list = f.list(item, { maxItems: 3 });
    const before = Object.keys(Object.prototype).length;
    for (const text of [
      '{"a":1,"__proto__":{"polluted":true}}',
      '{"a":1,"constructor":{"prototype":{"polluted":true}}}',
      '{"__proto__":{"a":1}}',
    ]) {
      // JSON.parse makes `__proto__` an own member, as a request body does.
      expect(codes(item, JSON.parse(text)), text).toContain('unrecognized_keys');
      expect(codes(list, [JSON.parse(text)]), text).toContain('unrecognized_keys');
    }
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(Object.keys(Object.prototype).length).toBe(before);
  });

  it('refuses bad property names and label keys', () => {
    const field = f.boolean();
    expect(() => f.object({})).toThrow(SettingDeclarationError);
    expect(() => f.object({ __proto__x: { labelKey: 'test:x', field } })).toThrow(
      SettingDeclarationError,
    );
    expect(() => f.object({ a: { labelKey: 'Label', field } })).toThrow(SettingDeclarationError);
    expect(() => f.object({ a: { labelKey: 'test:a', helpKey: 'help', field } })).toThrow(
      SettingDeclarationError,
    );
  });

  it('nullable accepts null and the inner value, not undefined', () => {
    const field = f.nullable(f.number({ min: 1, max: 9, integer: true }), 'test:noLimit');
    expect(parse(field, null)).toEqual({ ok: true, value: null });
    expect(parse(field, 5).ok).toBe(true);
    expect(parse(field, 10).ok).toBe(false);
    expect(parse(field, undefined).ok).toBe(false);
    expect(field.description.nullLabelKey).toBe('test:noLimit');
    expect(() => f.nullable(f.boolean(), 'No limit')).toThrow(SettingDeclarationError);
    expect(() => f.nullable(field, 'test:none')).toThrow(SettingDeclarationError);
  });
});

describe('money', () => {
  it('takes whole minor units and a known currency', () => {
    const field = f.money();
    expect(parse(field, { amount: 1250, currency: 'EUR' })).toEqual({
      ok: true,
      value: { amount: 1250, currency: 'EUR' },
    });
    expect(parse(field, { amount: -5, currency: 'JPY' }).ok).toBe(true);
    expect(codes(field, { amount: 12.5, currency: 'EUR' })).toEqual(['invalid_type']);
    expect(parse(field, { amount: Number.MAX_SAFE_INTEGER + 1, currency: 'EUR' }).ok).toBe(false);
    expect(codes(field, { amount: 1, currency: 'XYZ' })).toEqual(['custom:currency']);
    expect(parse(field, { amount: 1, currency: 'eur' }).ok).toBe(false);
    expect(codes(field, { amount: 1, currency: 'EUR', note: 'x' })).toEqual(['unrecognized_keys']);
    expect(parse(field, { amount: '1', currency: 'EUR' }).ok).toBe(false);
    expect(parse(field, 1250).ok).toBe(false);
  });

  it('keeps to its currencies and limits', () => {
    const field = f.money({ currencies: ['EUR', 'USD'], min: 0, max: 10_000 });
    expect(parse(field, { amount: 10_000, currency: 'USD' }).ok).toBe(true);
    expect(codes(field, { amount: 1, currency: 'GBP' })).toEqual(['custom:currency']);
    expect(codes(field, { amount: -1, currency: 'EUR' })).toEqual(['too_small']);
    expect(codes(field, { amount: 10_001, currency: 'EUR' })).toEqual(['too_big']);
    expect(field.description).toEqual({
      kind: 'money',
      currencies: ['EUR', 'USD'],
      min: 0,
      max: 10_000,
    });
  });

  it('refuses unknown currencies and bad limits when declared', () => {
    expect(() => f.money({ currencies: ['XYZ'] })).toThrow(SettingDeclarationError);
    expect(() => f.money({ currencies: [] })).toThrow(SettingDeclarationError);
    expect(() => f.money({ currencies: ['EUR', 'EUR'] })).toThrow(SettingDeclarationError);
    expect(() => f.money({ min: 1.5 })).toThrow(SettingDeclarationError);
    expect(() => f.money({ min: 10, max: 1 })).toThrow(SettingDeclarationError);
  });
});

describe('duration', () => {
  it('takes whole seconds within its limits', () => {
    const field = f.duration({ min: 60, max: 3600 });
    expect(parse(field, 60)).toEqual({ ok: true, value: 60 });
    expect(parse(field, 3600).ok).toBe(true);
    expect(codes(field, 59)).toEqual(['too_small']);
    expect(codes(field, 3601)).toEqual(['too_big']);
    expect(codes(field, 90.5)).toEqual(['invalid_type']);
    expect(parse(field, '90').ok).toBe(false);
    expect(field.description).toEqual({ kind: 'duration', unit: 'second', min: 60, max: 3600 });
  });

  it('refuses negative and inverted limits', () => {
    expect(() => f.duration({ min: -1, max: 5 })).toThrow(SettingDeclarationError);
    expect(() => f.duration({ min: 6, max: 5 })).toThrow(SettingDeclarationError);
    expect(() => f.duration({ min: 0, max: 1.5 })).toThrow(SettingDeclarationError);
  });
});

describe('time', () => {
  it.each(['00:00', '08:30', '23:59'])('accepts %s', (value) => {
    expect(parse(f.time(), value)).toEqual({ ok: true, value });
  });

  it.each(['24:00', '8:30', '08:60', '08:30:00', '08:30Z', ' 08:30', '', 830])(
    'refuses %s',
    (value) => {
      expect(parse(f.time(), value).ok).toBe(false);
    },
  );
});

describe('descriptions', () => {
  const nested = f.list(
    f.object({
      name: { labelKey: 'test:name', helpKey: 'test:nameHelp', field: f.text() },
      limit: {
        labelKey: 'test:limit',
        field: f.nullable(f.number({ min: 0, max: 5, integer: true }), 'test:none'),
      },
      price: { labelKey: 'test:price', field: f.money({ currencies: ['EUR'] }) },
      wait: { labelKey: 'test:wait', field: f.duration({ min: 0, max: 60 }) },
      at: { labelKey: 'test:at', field: f.time() },
      days: {
        labelKey: 'test:days',
        field: f.choice([opt('mon'), opt('tue')], { multiple: true }),
      },
      on: { labelKey: 'test:on', field: f.boolean() },
    }),
    { itemLabelKey: 'test:row' },
  );

  it('are JSON only, so a form can be drawn from them', () => {
    const description: FieldDescription = nested.description;
    expect(JSON.parse(JSON.stringify(description))).toEqual(description);
    expect(nested.kind).toBe('list');
    expect(description.kind === 'list' && description.item.kind).toBe('object');
  });

  it('walks nested fields', () => {
    const seen: string[] = [];
    walkField(nested, (inner, path) => seen.push(`${path.join('.')}:${inner.kind}`));
    expect(seen).toEqual([
      ':list',
      '[]:object',
      '[].name:text',
      '[].limit:nullable',
      '[].limit:number',
      '[].price:money',
      '[].wait:duration',
      '[].at:time',
      '[].days:choice',
      '[].on:boolean',
    ]);
  });

  it('says what a field accepts', () => {
    expect(describeField(f.boolean())).toBe('yes / no');
    expect(describeField(f.number({ min: 0, max: 100, integer: true }))).toBe(
      'whole number, 0 to 100',
    );
    expect(describeField(f.number({ min: 0, max: 1, unitKey: 'test:unit.share' }))).toBe(
      'number, 0 to 1 (unit `test:unit.share`)',
    );
    expect(describeField(f.choice([opt('a'), opt('b')]))).toBe('one of: `a`, `b`');
    expect(describeField(f.choice([opt('a'), opt('b')], { multiple: true }))).toBe(
      'any of: `a`, `b`',
    );
    expect(describeField(f.nullable(f.text({ format: 'domain' }), 'test:none'))).toBe(
      'domain name, or empty',
    );
    expect(describeField(f.text())).toBe('text, up to 200 characters');
    expect(describeField(f.text({ multiline: true }))).toBe(
      'text (several lines), up to 2000 characters',
    );
    expect(describeField(f.money({ currencies: ['EUR', 'USD'], min: 0 }))).toBe(
      'money in minor units, at least 0 (EUR, USD)',
    );
    expect(describeField(f.money())).toBe('money in minor units, any (any ISO 4217 currency)');
    expect(describeField(f.duration({ min: 0, max: 60 }))).toBe(
      'duration in whole seconds, 0 to 60',
    );
    expect(describeField(f.time())).toBe('time of day (HH:MM, 24-hour)');
    expect(describeField(f.list(f.boolean(), { maxItems: 3 }))).toBe('list (up to 3) of: yes / no');
    expect(describeField(f.object({ a: { labelKey: 'test:a', field: f.boolean() } }))).toBe(
      '{ a: yes / no }',
    );
  });
});

describe('blankValue', () => {
  it('has the shape of the field, for every kind', () => {
    expect(blankValue(f.boolean())).toBe(false);
    expect(blankValue(f.text())).toBe('');
    expect(blankValue(f.number({ min: 5, max: 9, integer: true }))).toBe(5);
    expect(blankValue(f.number({ min: -9, max: -5, integer: true }))).toBe(-5);
    expect(blankValue(f.number({ min: -5, max: 5, integer: true }))).toBe(0);
    expect(blankValue(f.choice([opt('b'), opt('a')]))).toBe('b');
    expect(blankValue(f.choice([opt('a'), opt('b')], { multiple: true }))).toEqual([]);
    expect(blankValue(f.nullable(f.text(), 'test:none'))).toBeNull();
    expect(blankValue(f.duration({ min: 60, max: 120 }))).toBe(60);
    expect(blankValue(f.time())).toBe('00:00');
    expect(blankValue(f.money({ currencies: ['USD'], min: 100 }))).toEqual({
      amount: 100,
      currency: 'USD',
    });
    const row = f.object({
      name: { labelKey: 'test:name', field: f.text({ minLength: 1 }) },
      days: {
        labelKey: 'test:days',
        field: f.choice([opt('mon'), opt('tue')], { multiple: true }),
      },
      limit: {
        labelKey: 'test:limit',
        field: f.nullable(f.number({ min: 1, max: 5, integer: true }), 'test:none'),
      },
      on: { labelKey: 'test:on', field: f.boolean() },
    });
    expect(blankValue(row)).toEqual({ name: '', days: [], limit: null, on: false });
    expect(blankValue(f.list(row))).toEqual([]);
    // The shape is right even where the content is not valid yet.
    const parsed = row.schema.safeParse(blankValue(row));
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path)).toEqual([['name']]);
  });
});
