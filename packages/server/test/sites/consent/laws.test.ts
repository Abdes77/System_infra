// Where the law asks (Q45.313): only the United States are free, whatever is asked for; and each
// line names its law, its official address and the day it was read, or why it was not.
import { describe, expect, it } from 'vitest';
import { ASKS, asksIn, NOT_ASKED } from '../../../src/sites/consent/laws.ts';

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const EU = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE';
const OUTERMOST = 'GF GP MF MQ RE YT';
const NEIGHBOURS = 'CH GB IS LI NO';

describe('asksIn', () => {
  it('asks in every country but the United States', () => {
    const codes = LETTERS.flatMap((a) => LETTERS.map((b) => a + b));
    expect(codes).toHaveLength(676);
    expect(codes.filter((code) => !asksIn(code))).toEqual(['US']);
  });

  it.each([
    null,
    '',
    'us',
    'Us',
    'XX',
    'USA',
    ' US',
    'US ',
    'US\n',
    'US,US',
    'ＵＳ',
    '__proto__',
    'constructor',
    'toString',
    'hasOwnProperty',
  ])('asks for %j', (country) => {
    expect(asksIn(country)).toBe(true);
  });
});

describe('the lists', () => {
  it('free one country, and name the others the law is known for', () => {
    expect(Object.keys(NOT_ASKED)).toEqual(['US']);
    expect(EU.split(' ')).toHaveLength(27);
    expect(Object.keys(ASKS).sort()).toEqual(`${EU} ${OUTERMOST} ${NEIGHBOURS}`.split(' ').sort());
  });

  it('have no country in common', () => {
    expect(Object.keys(ASKS).filter((code) => Object.hasOwn(NOT_ASKED, code))).toEqual([]);
  });

  it('cannot be changed', () => {
    for (const list of [ASKS, NOT_ASKED]) {
      expect(Object.isFrozen(list)).toBe(true);
      expect(Object.values(list).every((line) => Object.isFrozen(line))).toBe(true);
      expect(Reflect.set(list, 'SE', list.US)).toBe(false);
    }
    expect(asksIn('SE')).toBe(true);
  });

  it.each([...Object.entries(ASKS), ...Object.entries(NOT_ASKED)])(
    '%s names its law and source',
    (_code, line) => {
      expect(line.law.length).toBeGreaterThan(30);
      expect(new URL(line.source).protocol).toBe('https:');
      if (line.read === null) expect(line.note).toMatch(/gave no text/);
      else expect(new Date(line.read).toISOString().slice(0, 10)).toBe(line.read);
    },
  );

  it('free nobody by a law that was not read', () => {
    for (const line of Object.values(NOT_ASKED)) expect(line.read).not.toBeNull();
  });
});
