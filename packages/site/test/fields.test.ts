// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  actionField,
  addressField,
  emailField,
  fieldsOf,
  imageField,
  keyField,
  markdownField,
  phoneField,
  plainField,
  textField,
  timeField,
} from '../src/index.ts';
import { KEPT, REFUSED } from './text-cases.ts';

const messages = (schema: z.ZodType, value: unknown) => {
  const r = schema.safeParse(value);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe('the builders', () => {
  const STRINGS: [string, z.ZodType, string[], string[]][] = [
    ['plain', plainField(5), ['', '12345'], ['123456']],
    ['address', addressField(), ['', 'about', 'x'.repeat(2000)], ['x'.repeat(2001)]],
    ['time', timeField(), ['00:00', '24:00'], ['', '24:01', '7:00']],
    [
      'email',
      emailField(),
      ['a@example.com', `${'a'.repeat(242)}@example.com`],
      ['', 'a', 'a@b', `${'a'.repeat(243)}@example.com`],
    ],
    ['phone', phoneField(), ['112', `+${'1'.repeat(30)}`], ['', '11', `+${'1'.repeat(31)}`, 'x']],
    ['key', keyField(), ['a', 'A'.repeat(64)], ['', 'A'.repeat(65), 'a.b', '__proto__']],
  ];

  it.each(STRINGS)('%sField: its edges, wrong types and characters', (_name, schema, good, bad) => {
    for (const v of good) expect([v, messages(schema, v)]).toEqual([v, []]);
    for (const v of bad) expect([v, messages(schema, v)]).not.toEqual([v, []]);
    for (const v of [undefined, null, 1, true, [], {}, { sv: 'x' }]) {
      expect(messages(schema, v)).toHaveLength(1);
    }
    for (const [, c] of REFUSED) expect(messages(schema, c)).toEqual(['bad_text']);
  });

  it.each([
    ['text', textField(5)],
    ['markdown', markdownField(5)],
  ] as const)('%sField: its edges, wrong types, keys and characters', (_name, schema) => {
    expect(messages(schema, { sv: '12345', en: '' })).toEqual([]);
    expect(messages(schema, { sv: '12345', en: '123456' })).toEqual(['text_too_long']);
    for (const v of [undefined, null, 1, true, 'x', [], ['x'], new Map(), new Date(0)]) {
      expect(messages(schema, v)).toEqual(['bad_value']);
    }
    for (const v of [undefined, null, 1, [], {}]) {
      expect(messages(schema, { sv: v })).toEqual(['bad_value']);
    }
    expect(messages(schema, JSON.parse('{"__proto__":"x"}'))).toEqual(['bad_language']);
    expect(messages(schema, { constructor: 'x' })).toEqual(['bad_language']);
    for (const [, c] of REFUSED) expect(messages(schema, { sv: c })).toEqual(['bad_text']);
    for (const [, c] of KEPT) expect(messages(schema, { sv: c })).toEqual([]);
  });

  it('markdownField: 5,000 characters and 200 `[` in one language', () => {
    const schema = markdownField(5000);
    expect(messages(schema, { sv: 'x'.repeat(5000) })).toEqual([]);
    expect(messages(schema, { sv: 'x'.repeat(5001) })).toEqual(['text_too_long']);
    expect(messages(schema, { sv: 'a['.repeat(200), en: '['.repeat(200) })).toEqual([]);
    expect(messages(schema, { sv: '['.repeat(201) })).toEqual(['too_many']);
    expect(() => markdownField(5001)).toThrow(RangeError);
  });

  it('refuses a maximum that is none', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => textField(bad)).toThrow(RangeError);
      expect(() => plainField(bad)).toThrow(RangeError);
      expect(() => markdownField(bad)).toThrow(RangeError);
    }
  });

  it('imageField: strict, whole sizes from 1 to 10,000', () => {
    const image = { image: 'p1', alt: { sv: 'x' }, width: 1, height: 10_000 };
    expect(messages(imageField(), image)).toEqual([]);
    const bad = [
      { ...image, extra: 1 },
      JSON.parse('{"image":"p1","alt":{},"width":1,"height":1,"__proto__":{}}'),
      { ...image, image: 'a/b' },
      { ...image, image: '' },
      { ...image, alt: { sv: 'x'.repeat(301) } },
      { ...image, alt: 'x' },
      { image: 'p1', width: 1, height: 1 },
      ...[0, 10_001, 1.5, '1', null, Number.NaN].flatMap((n) => [
        { ...image, width: n },
        { ...image, height: n },
      ]),
    ];
    for (const v of bad) expect(messages(imageField(), v)).not.toEqual([]);
    expect(messages(imageField(), { ...image, alt: { sv: 'x'.repeat(300) } })).toEqual([]);
  });

  it('actionField: strict, a label of 60', () => {
    const action = { label: { sv: 'x'.repeat(60) }, to: 'home' };
    expect(messages(actionField(), action)).toEqual([]);
    for (const v of [
      { ...action, extra: 1 },
      { ...action, label: { sv: 'x'.repeat(61) } },
      { ...action, to: null },
      { to: 'home' },
    ]) {
      expect(messages(actionField(), v)).not.toEqual([]);
    }
  });
});

describe('fieldsOf', () => {
  const schema = z.strictObject({
    title: textField(120),
    intro: textField(300).nullable(),
    body: markdownField(5000).optional(),
    items: z.array(
      z.strictObject({
        title: textField(80),
        who: plainField(50),
        to: z.union([actionField(), addressField(), z.null()]),
        hours: z.array(z.array(timeField())),
      }),
    ),
    pick: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('mail'), email: emailField() }),
      z.strictObject({ kind: z.literal('call'), phone: phoneField() }),
    ]),
    picture: imageField().nullable().optional(),
    id: keyField(),
    size: z.enum(['s', 'l']),
    count: z.number().int().min(1),
    on: z.boolean(),
  });
  const content = {
    title: { sv: 'T' },
    intro: null,
    items: [
      {
        title: { sv: 'A' },
        who: 'a',
        to: { label: { sv: 'L' }, to: 'home' },
        hours: [['08:00', '09:00'], ['10:00']],
      },
      { title: { sv: 'B' }, who: 'b', to: 'about', hours: [] },
      { title: { sv: 'C' }, who: 'c', to: null, hours: [] },
    ],
    pick: { kind: 'call', phone: '112' },
    picture: { image: 'p1', alt: { sv: 'P' }, width: 10, height: 20 },
    id: 'x1',
    size: 's',
    count: 1,
    on: true,
  };

  it('finds every field with its path, value and longest length', () => {
    expect(schema.safeParse(content).success).toBe(true);
    const found = fieldsOf(schema, content);
    expect(found.map((f) => [f.path, f.kind, f.max])).toEqual([
      ['title', 'text', 120],
      ['items.0.title', 'text', 80],
      ['items.0.who', 'plain', 50],
      ['items.0.to.label', 'text', 60],
      ['items.0.to.to', 'address', 2000],
      ['items.0.hours.0.0', 'time', 5],
      ['items.0.hours.0.1', 'time', 5],
      ['items.0.hours.1.0', 'time', 5],
      ['items.1.title', 'text', 80],
      ['items.1.who', 'plain', 50],
      ['items.1.to', 'address', 2000],
      ['items.2.title', 'text', 80],
      ['items.2.who', 'plain', 50],
      ['pick.phone', 'phone', 31],
      ['picture.image', 'image', 64],
      ['picture.alt', 'text', 300],
      ['id', 'key', 64],
    ]);
    for (const f of found) {
      const value = f.path.split('.').reduce((node: unknown, k) => (node as never)[k], content);
      expect(f.value).toBe(value);
    }
  });

  it('finds optional and nullable fields when they are filled', () => {
    const more = { ...content, intro: { sv: 'I' }, body: { sv: '**B**' } };
    expect(
      fieldsOf(schema, more)
        .slice(1, 3)
        .map((f) => [f.path, f.kind]),
    ).toEqual([
      ['intro', 'text'],
      ['body', 'markdown'],
    ]);
  });

  it('keeps a refined field a field', () => {
    const refined = z.strictObject({ a: plainField(9).refine((v) => v !== 'no') });
    expect(fieldsOf(refined, { a: 'x' })).toEqual([
      { kind: 'plain', path: 'a', value: 'x', max: 9 },
    ]);
  });

  it('takes the first option of a union that fits', () => {
    const either = z.strictObject({ v: z.union([timeField(), plainField(9), keyField()]) });
    expect(fieldsOf(either, { v: '08:00' })[0]?.kind).toBe('time');
    expect(fieldsOf(either, { v: 'later' })[0]?.kind).toBe('plain');
  });

  it('leaves out what does not fit, and reads own members only', () => {
    for (const v of [undefined, null, 1, 'x', [], {}, { items: 'x', pick: 1, picture: [] }]) {
      expect(fieldsOf(schema, v)).toEqual([]);
    }
    expect(fieldsOf(schema, Object.create({ title: { sv: 'T' } }))).toEqual([]);
  });

  const wrong: [string, z.ZodType, RegExp][] = [
    ['a bare string', z.strictObject({ a: z.string() }), /^a: a string without a builder/],
    ['a string alone', z.string(), /^the content: a string without/],
    ['a string with a format', z.strictObject({ a: z.email() }), /^a: a string without/],
    [
      'one in an empty list',
      z.strictObject({ a: z.array(z.string()) }),
      /^a\.\*: a string without/,
    ],
    ['an optional one', z.strictObject({ a: z.string().optional() }), /^a: a string without/],
    ['a nullable one', z.strictObject({ a: z.string().nullable() }), /^a: a string without/],
    ['one in a later option', z.union([z.null(), z.string()]), /^the content: a string without/],
    [
      'a loose object',
      z.strictObject({ a: z.looseObject({}) }),
      /^a: an object of a part is strict/,
    ],
    ['an object that drops members', z.object({}), /^the content: an object of a part is strict/],
    ['unknown', z.strictObject({ a: z.unknown() }), /^a: .* type "unknown"/],
    ['a record', z.strictObject({ a: z.record(z.string(), z.number()) }), /^a: .* type "record"/],
    ['a transform', plainField(5).transform((v) => v), /type "pipe"/],
  ];
  it.each(wrong)('throws on %s, whatever the content is', (_name, bad, message) => {
    for (const v of [null, {}, { a: [] }]) expect(() => fieldsOf(bad, v)).toThrow(message);
  });
});
