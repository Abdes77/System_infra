// What a person typed, judged (track TWS8, step S01b; packages/server/src/sites/entries/fields.ts):
// every field wrong in every way there is, and that the entry's own writer takes whatever passes.
import { FORM_ERROR_CODES, FORM_FIELDS, FORM_LIMITS, type FormField, isBlank } from '@erp/site';
import { describe, expect, it } from 'vitest';
import { answersText } from '../../../src/sites/entries/answers.ts';
import { readFields, typedValues } from '../../../src/sites/entries/fields.ts';

const FORM = { message: true };
const GOOD = {
  name: 'Alva Exempel',
  email: 'alva@home.example.test',
  phone: '+46 70 123 45 67',
  message: 'The hall is cold.',
};
const judge = (over: Partial<Record<FormField, string>>, form = FORM) =>
  readFields(form, { ...GOOD, ...over });
/** `field code`, in the order they were found. */
const errorsOf = (over: Partial<Record<FormField, string>>): string[] => {
  const read = judge(over);
  return read.ok ? [] : read.errors.map(({ field, code }) => `${field} ${code}`);
};

const OVERRIDE = '\u202e';
const MARKS = `a${'\u0301'.repeat(9)}`;

describe('typedValues', () => {
  it('takes the fields of this form alone, the first of several, with LF as the end of a line', () => {
    const body = {
      name: ['Alva', 'Second'],
      message: ['one\r\ntwo\rthree\nfour'],
      other: ['x'],
      email: [],
    };
    expect(typedValues(FORM, body)).toEqual({ name: 'Alva', message: 'one\ntwo\nthree\nfour' });
    expect(typedValues({ message: false }, body)).toEqual({ name: 'Alva' });
    expect(typedValues(FORM, Object.create({ name: ['inherited'] }))).toEqual({});
  });
});

describe('readFields', () => {
  it('gives the person and the message, each without the blanks around it', () => {
    expect(
      judge({ name: ' Alva Exempel ', email: ' Alva@Home.example.test ', phone: ' ' }),
    ).toEqual({
      ok: true,
      person: { name: 'Alva Exempel', email: 'Alva@Home.example.test', phone: null },
      answers: [{ label: 'message', kind: 'message', value: GOOD.message }],
    });
    expect(judge({ email: '', message: ' \n ' })).toMatchObject({
      person: { email: null, phone: GOOD.phone },
      answers: [],
    });
  });

  const wrong: [string, Partial<Record<FormField, string>>, string[]][] = [
    [
      'nothing at all',
      { name: '', email: '', phone: '', message: '' },
      ['name required', 'email one_of_two'],
    ],
    ['blanks', { name: ' \t', email: ' ', phone: '\u3000' }, ['name required', 'email one_of_two']],
    ['a name too long', { name: 'x'.repeat(121) }, ['name too_long']],
    ['a name with a line', { name: 'Alva\nBcc: x' }, ['name bad_text']],
    ['a name that turns', { name: `Alva${OVERRIDE}` }, ['name bad_text']],
    ['an e-mail too long', { email: `${'x'.repeat(240)}@home.example.test` }, ['email too_long']],
    ['an e-mail without a domain', { email: 'alva@home' }, ['email bad_email']],
    ['two e-mails', { email: 'a@b.test, c@d.test' }, ['email bad_email']],
    [
      'an e-mail too long in lower case',
      { email: `${'\u0130'.repeat(247)}@b.test` },
      ['email bad_email'],
    ],
    ['an e-mail with a line', { email: 'a@b.test\nx' }, ['email bad_text']],
    ['an e-mail that turns', { email: `a${OVERRIDE}@b.test` }, ['email bad_text']],
    ['a phone too long', { phone: '1'.repeat(41) }, ['phone too_long']],
    ['a phone with words', { phone: 'call 0701234567' }, ['phone bad_phone']],
    ['a phone of two digits', { phone: '12' }, ['phone bad_phone']],
    ['a phone with a line', { phone: '070\n123' }, ['phone bad_text']],
    ['a message too long', { message: 'x'.repeat(5_001) }, ['message too_long']],
    ['a message that turns', { message: `x${OVERRIDE}` }, ['message bad_text']],
    ['a message with a bell', { message: 'x\u0007' }, ['message bad_text']],
    ['a message of piled marks', { message: MARKS }, ['message bad_text']],
    ['half of a pair', { message: '\ud800' }, ['message bad_text']],
    [
      'all four',
      { name: '', email: 'x', phone: 'x', message: 'x\u0000' },
      ['name required', 'email bad_email', 'phone bad_phone', 'message bad_text'],
    ],
  ];
  it.each(wrong)('%s', (_what, over, expected) => {
    expect(errorsOf(over)).toEqual(expected);
  });

  it.each([
    ['nothing', ''],
    ['spaces of every width', ' \t\u00a0\u2003\u3000'],
    ['a next line', '\u0085'],
    ['no width', '\u200b\u200c\u200d\u2060\ufeff'],
    ['a soft hyphen', '\u00ad'],
    ['fillers of Hangul', '\u115f\u1160\u3164\uffa0'],
    ['a blank of Braille', '\u2800'],
    ['variation selectors', '\ufe0f\u{e0100}'],
    ['blanks among them', ' \u200b \u3164 '],
    ['a turn', OVERRIDE],
  ])('counts what nobody would see as not filled: %s', (_what, blank) => {
    expect(isBlank(blank)).toBe(true);
    expect(errorsOf({ name: blank })).toEqual(['name required']);
    expect(errorsOf({ email: blank, phone: blank })).toEqual(['email one_of_two']);
    expect(judge({ email: blank, message: blank })).toEqual({
      ok: true,
      person: { name: GOOD.name, email: null, phone: GOOD.phone },
      answers: [],
    });
    expect(judge({ phone: blank })).toMatchObject({ ok: true, person: { phone: null } });
  });

  it('takes a name that has such characters beside ones that are seen', () => {
    for (const name of ['\u0646\u06cc\u200c\u0645\u0627', 'A\u00adB', '\u00e5']) {
      expect(judge({ name })).toMatchObject({ ok: true, person: { name } });
    }
  });

  it('meets every code of the part, and knows no other', () => {
    const met = new Set(wrong.flatMap(([, , all]) => all.map((one) => one.split(' ')[1])));
    expect([...met].sort()).toEqual([...FORM_ERROR_CODES].sort());
  });

  it('says nothing of a field the form does not have', () => {
    expect(judge({ message: 'x'.repeat(9_000) }, { message: false })).toMatchObject({
      ok: true,
      answers: [],
    });
  });

  it('lets nothing through that the entry would refuse', () => {
    const odd: Partial<Record<FormField, string>>[] = [
      { name: 'x'.repeat(FORM_LIMITS.name) },
      { email: `${'x'.repeat(FORM_LIMITS.email - 7)}@b.test` },
      { phone: `+46 70 123 45 67${' '.repeat(FORM_LIMITS.phone - 16)}` },
      { message: '\u0939'.repeat(FORM_LIMITS.message) },
      { message: '"\\\n\t'.repeat(FORM_LIMITS.message / 4) },
      { message: '\u{1f600}'.repeat(FORM_LIMITS.message / 2) },
      { name: 'Ålva\tÖ', phone: '+49 30/123456' },
    ];
    for (const over of odd) {
      const read = judge(over);
      if (!read.ok) throw new Error(JSON.stringify(read.errors));
      expect(() => answersText(read.person, read.answers)).not.toThrow();
    }
    expect(FORM_FIELDS).toEqual(Object.keys(GOOD));
  });
});
