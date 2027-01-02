// What an entry keeps of a stranger's words (track TWS8, step S01a): the known members alone, each of
// its form and length, together at most what the table takes; an error names the field, never its value.
import { describe, expect, it } from 'vitest';
import {
  answersText,
  ENTRY_MAX,
  type EntryAnswer,
  EntryError,
  type EntryPerson,
} from '../../../src/sites/entries/answers.ts';

const person: EntryPerson = {
  name: 'Anna Example',
  email: 'anna@customer.example.test',
  phone: '070-123 45 67',
};
const MARK = 'Zebra Quartz';

const answersOf = (p: unknown, items: unknown): unknown =>
  JSON.parse(answersText(p as EntryPerson, items as EntryAnswer[]));
const refusal = (p: unknown, items: unknown): EntryError => {
  try {
    answersText(p as EntryPerson, items as EntryAnswer[]);
  } catch (error) {
    if (error instanceof EntryError) return error;
    throw error;
  }
  throw new Error('nothing was refused');
};

describe('answersText', () => {
  it('keeps the person and every kind of answer as given', () => {
    const items: EntryAnswer[] = [
      { label: 'Message', kind: 'message', value: 'Hello,\nour roof leaks. "Soon"? <b>\u202e' },
      { label: 'Street', kind: 'text', value: 'Example Street 1' },
      { label: 'More', kind: 'longText', value: '' },
      { label: 'Roof', kind: 'choice', value: 'Tiles 🏠' },
      { label: 'Urgent', kind: 'yesNo', value: false },
      { label: 'When', kind: 'date', value: '2028-02-29' },
    ];
    expect(answersOf(person, items)).toEqual({ person, items });
    const nobody = { name: 'Anna', email: null, phone: null };
    expect(answersOf(nobody, [])).toEqual({ person: nobody, items: [] });
  });

  it('drops every member it does not know', () => {
    const item = { label: 'Street', kind: 'text', value: 'Example Street 1' };
    expect(answersOf({ ...person, card: MARK }, [{ ...item, html: MARK }])).toEqual({
      person,
      items: [item],
    });
  });

  it('refuses a wrong form or length and names the field alone', () => {
    const long = (n: number) => MARK.padEnd(n, 'a');
    const people: [string, object][] = [
      ['person.name', { name: '' }],
      ['person.name', { name: '   ' }],
      ['person.name', { name: `${MARK}\nBcc` }],
      ['person.name', { name: long(ENTRY_MAX.name + 1) }],
      ['person.name', { name: `${MARK}\0` }],
      ['person.name', { name: `${MARK}\ud800` }],
      ['person.name', { name: null }],
      ['person.email', { email: MARK }],
      ['person.email', { email: '' }],
      ['person.email', { email: `${'a'.repeat(250)}@x.example.test` }],
      ['person.email', { email: undefined }],
      ['person.email', { email: `zebra\udc00@x.example.test` }],
      ['person.phone', { phone: '' }],
      ['person.phone', { phone: long(ENTRY_MAX.phone + 1) }],
      ['person.phone', { phone: 701234567 }],
    ];
    const text = { label: 'Street', kind: 'text', value: MARK };
    const items: [string, object][] = [
      ['answers[1].label', { label: '' }],
      ['answers[1].label', { label: `${MARK}\0` }],
      ['answers[1].label', { label: long(ENTRY_MAX.label + 1) }],
      ['answers[1].kind', { kind: 'password' }],
      ['answers[1].kind', { kind: undefined }],
      ['answers[1].value', { value: long(ENTRY_MAX.text + 1) }],
      ['answers[1].value', { value: `${MARK}\0` }],
      ['answers[1].value', { value: `\udc00${MARK}` }],
      ['answers[1].value', { value: { text: MARK } }],
      ['answers[1].value', { value: true }],
      ['answers[1].value', { kind: 'message', value: long(ENTRY_MAX.longText + 1) }],
      ['answers[1].value', { kind: 'yesNo' }],
      ['answers[1].value', { kind: 'date' }],
      ['answers[1].value', { kind: 'date', value: '2027-02-29' }],
      ['answers[1].value', { kind: 'date', value: ' 2027-02-2' }],
      ['answers[1].value', { kind: 'choice', value: null }],
    ];
    const cases: [string, unknown, unknown][] = [
      ...people.map(([f, over]): [string, unknown, unknown] => [f, { ...person, ...over }, []]),
      ...items.map(([f, over]): [string, unknown, unknown] => [
        f,
        person,
        [text, { ...text, ...over }],
      ]),
      ['person', null, []],
      ['answers', person, MARK],
      ['answers', person, Array.from({ length: ENTRY_MAX.items + 1 }, () => text)],
      ['answers[0]', person, [null]],
    ];
    for (const [field, p, list] of cases) {
      const error = refusal(p, list);
      expect(error.code, field).toBe('invalid');
      expect(error.message).toBe(`site entry: ${field} is not valid`);
      expect(`${error.stack}${JSON.stringify(error)}`).not.toMatch(/zebra/i);
    }
  });

  it('refuses together more than the table takes', () => {
    const item: EntryAnswer = { label: 'More', kind: 'longText', value: 'å'.repeat(10_000) };
    expect(answersText(person, [item, item, item])).toContain('å');
    expect(refusal(person, [item, item, item, item]).message).toBe(
      'site entry: answers is not valid',
    );
  });
});
