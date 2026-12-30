// Personal numbers of Sweden, Denmark, Norway and Finland, and the VAT numbers that can be a
// person's. Every number is made here and looked up nowhere. Sweden: the serial 238, as in the test
// numbers Skatteverket publishes. Denmark and Norway: serials that mean a birth before 1900.
// Finland: 900 to 999, which are given for a time only.
import {
  bulgaria,
  type Country,
  checkVAT,
  croatia,
  czechRepublic,
  denmark,
  finland,
  ireland,
  italy,
  latvia,
  norway,
  portugal,
  spain,
  sweden,
} from 'jsvat';
import { describe, expect, it } from 'vitest';
import { personalNumber, personalVatNumber } from '../../src/profile/personal-number.ts';

const DIGITS = [...'0123456789'];

/** The Luhn digit after nine digits. */
function luhn(nine: string): string {
  const sum = [...nine]
    .map((d, i) => String(Number(d) * (i % 2 === 0 ? 2 : 1)))
    .join('')
    .split('')
    .reduce((total, d) => total + Number(d), 0);
  return String((10 - (sum % 10)) % 10);
}
/** Ten digits: `yymmdd`, a serial and the Luhn digit. */
const se = (yymmdd: string, serial = '238') => yymmdd + serial + luhn(yymmdd + serial);

/** Ten digits without a right check digit on purpose: `ddmmyy`, a serial, any last digit. */
const dk = (ddmmyy: string, last = 1) => `${ddmmyy}-634${last}`;

const mod11 = (digits: string, weights: number[]) =>
  (11 - (weights.reduce((sum, w, i) => sum + w * Number(digits[i]), 0) % 11)) % 11;
/** Eleven digits: `ddmmyy`, the first serial from 500 on that has both check digits, and those. */
function no(ddmmyy: string): string {
  for (let serial = 500; serial < 750; serial++) {
    const nine = ddmmyy + serial;
    const first = mod11(nine, [3, 7, 6, 1, 8, 9, 4, 5, 2]);
    const second = mod11(nine + first, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
    if (first < 10 && second < 10) return `${nine}${first}${second}`;
  }
  throw new Error('no serial');
}

const fi = (ddmmyy: string, sign: string, serial = '917') =>
  ddmmyy + sign + serial + '0123456789ABCDEFHJKLMNPRSTUVWXY'[Number(ddmmyy + serial) % 31];

/** The same text with another last character. */
const wrongEnd = (text: string) => text.slice(0, -1) + (text.endsWith('3') ? '4' : '3');

/** `start` and the one last character with which the VAT number is right. */
function right(country: Country, start: string, ends = DIGITS): string {
  const end = ends.find((e) => checkVAT(start + e, [country]).isValid);
  if (end === undefined) throw new Error(`no right number starts with ${start}`);
  return start + end;
}

describe('personalNumber, Sweden', () => {
  const ten = se('850317');
  it.each([
    ['ten digits', ten],
    ['ten digits with a dash', `${ten.slice(0, 6)}-${ten.slice(6)}`],
    ['a plus (over a hundred years)', `${ten.slice(0, 6)}+${ten.slice(6)}`],
    ['twelve digits', `19${ten}`],
    ['twelve digits with a dash', `18${ten.slice(0, 6)}-${ten.slice(6)}`],
    ['blanks', ` ${ten.slice(0, 6)} - ${ten.slice(6)} `],
    ['a long dash and a no-break space', `${ten.slice(0, 6)}\u2013\u00a0${ten.slice(6)}`],
    ['a soft hyphen', `${ten.slice(0, 6)}\u00ad${ten.slice(6)}`],
    ['a coordination number, day 61', se('850361')],
    ['a coordination number, day 91', se('850391')],
    ['a coordination number of twelve digits', `20${se('050377')}`],
  ])('accepts %s', (_, text) => expect(personalNumber(text, 'SE')).toBe(true));

  it.each([
    ['a wrong check digit', wrongEnd(ten)],
    ['a coordination number with a wrong check digit', wrongEnd(se('850377'))],
    ['month 00', se('850017')],
    ['month 13', se('851317')],
    ['day 00', se('850300')],
    ['day 32', se('850332')],
    ['day 60', se('850360')],
    ['day 92', se('850392')],
    ['nine digits', ten.slice(0, 9)],
    ['eleven digits', `9${ten}`],
    ['a century that is none', `16${ten}`],
    ['a letter', `${ten.slice(0, 9)}A`],
    ['nothing', ''],
  ])('refuses %s', (_, text) => expect(personalNumber(text, 'SE')).toBe(false));

  it('finds every single wrong digit of the serial and the check digit', () => {
    for (let at = 6; at < 10; at++) {
      for (const d of DIGITS) {
        const text = ten.slice(0, at) + d + ten.slice(at + 1);
        expect(personalNumber(text, 'SE')).toBe(text === ten);
      }
    }
  });

  it('refuses the number of a legal entity: third digit 2 to 9, right check digit', () => {
    for (let first = 1; first <= 9; first++) {
      for (let third = 2; third <= 9; third++) {
        const org = se(`${first}6${third}012`, '345');
        expect(checkVAT(`SE${org}01`, [sweden]).isValid).toBe(true);
        for (const text of [org, `${org.slice(0, 6)}-${org.slice(6)}`, `16${org}`]) {
          expect(personalNumber(text, 'SE')).toBe(false);
        }
      }
    }
  });
});

describe('personalNumber, Denmark', () => {
  it('accepts a date and any four digits, whatever modulus 11 says', () => {
    for (let last = 0; last < 10; last++) {
      expect(personalNumber(dk('170385', last), 'DK')).toBe(true);
    }
  });
  it.each([
    ['no dash', dk('170385').replace('-', '')],
    ['a blank', dk('170385').replace('-', ' ')],
    ['29 February of a leap year', dk('290284')],
  ])('accepts %s', (_, text) => expect(personalNumber(text, 'DK')).toBe(true));

  it.each([
    ['30 February', dk('300284')],
    ['29 February of another year', dk('290285')],
    ['31 April', dk('310485')],
    ['day 00', dk('000385')],
    ['month 13', dk('171385')],
    ['month 00', dk('170085')],
    ['nine digits', dk('170385').slice(0, -1)],
    ['eleven digits', `${dk('170385')}2`],
  ])('refuses %s', (_, text) => expect(personalNumber(text, 'DK')).toBe(false));

  it('refuses the number of a legal entity', () => {
    const vat = right(denmark, 'DK1703856');
    expect(personalNumber(vat.slice(2), 'DK')).toBe(false);
  });
});

describe('personalNumber, Norway', () => {
  const born = no('170385');
  it.each([
    ['a birth number', born],
    ['blanks', `${born.slice(0, 6)} ${born.slice(6)}`],
    ['dots', `17.03.85 ${born.slice(6)}`],
    ['a D number', no('570385')],
    ['a D number of day 71', no('710385')],
    ['29 February of a leap year', no('290284')],
  ])('accepts %s', (_, text) => expect(personalNumber(text, 'NO')).toBe(true));

  it.each([
    ['a wrong second check digit', wrongEnd(born)],
    ['a wrong first check digit', born.slice(0, 9) + wrongEnd(born.slice(9, 10)) + born[10]],
    ['a D number with a wrong check digit', wrongEnd(no('570385'))],
    ['30 February', no('300284')],
    ['29 February of another year', no('290285')],
    ['day 40', no('400385')],
    ['day 72', no('720385')],
    ['month 13', no('171385')],
    ['ten digits', born.slice(0, 10)],
    ['twelve digits', `${born}0`],
  ])('refuses %s', (_, text) => expect(personalNumber(text, 'NO')).toBe(false));

  it('refuses the number of a legal entity', () => {
    // Nine digits; the VAT number adds MVA. Not every start has a check digit, this one has.
    const nine = '91703856';
    const org = nine + String(mod11(nine, [3, 2, 7, 6, 5, 4, 3, 2]));
    expect(checkVAT(`NO${org}`, [norway]).isValid).toBe(true);
    expect(personalNumber(org, 'NO')).toBe(false);
    expect(personalNumber(`${org} MVA`, 'NO')).toBe(false);
  });
});

describe('personalNumber, Finland', () => {
  it.each([...'+-YXWVUABCDEF'])('accepts the century sign %s', (sign) => {
    expect(personalNumber(fi('170385', sign), 'FI')).toBe(true);
  });
  it.each([
    ['small letters', fi('170385', 'A').toLowerCase()],
    ['blanks', fi('170385', ' - ')],
    ['a long dash', fi('170385', '\u2013')],
    ['29 February 2000', fi('290200', 'A')],
  ])('accepts %s', (_, text) => expect(personalNumber(text, 'FI')).toBe(true));

  it('has all 31 check characters, and only one is right', () => {
    const seen = new Set<string>();
    for (let serial = 900; serial < 931; serial++) {
      const text = fi('170385', '-', String(serial));
      seen.add(text.slice(-1));
      const rightEnds = [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter((end) =>
        personalNumber(text.slice(0, -1) + end, 'FI'),
      );
      expect(rightEnds).toEqual([text.slice(-1)]);
    }
    expect(seen.size).toBe(31);
  });

  it.each([
    ['a wrong check character', wrongEnd(fi('170385', '-'))],
    ['29 February 1900', fi('290200', '-')],
    ['29 February 1800', fi('290200', '+')],
    ['31 April', fi('310485', '-')],
    ['month 13', fi('171385', '-')],
    ['day 00', fi('000385', '-')],
    ['no century sign', fi('170385', '')],
    ['a letter that is no century sign', fi('170385', 'G')],
    ['two digits in place of three', fi('170385', '-', '91')],
  ])('refuses %s', (_, text) => expect(personalNumber(text, 'FI')).toBe(false));

  it('refuses the number of a legal entity', () => {
    const digits = right(finland, 'FI1703856').slice(2);
    expect(personalNumber(digits, 'FI')).toBe(false);
    expect(personalNumber(`${digits.slice(0, 7)}-${digits.slice(7)}`, 'FI')).toBe(false);
  });
});

describe('personalVatNumber', () => {
  const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  /** A Czech birth number: ten digits that eleven divides, and their pairs together too. */
  const czechBirth = (): string => {
    for (let serial = 0; serial < 10_000; serial++) {
      const vat = `CZ850317${String(serial).padStart(4, '0')}`;
      if (checkVAT(vat, [czechRepublic]).isValid) return vat;
    }
    throw new Error('no serial');
  };

  /** Seven digits, the check letter that is right with `second` after it, and `second`. */
  const irish = (second: string): string => {
    const vat = LETTERS.map((letter) => `IE2345671${letter}${second}`).find(
      (text) => checkVAT(text, [ireland]).isValid,
    );
    if (vat === undefined) throw new Error('no check letter');
    return vat;
  };

  it.each<[string, Country, string]>([
    ['Sweden, personal number', sweden, `SE${se('850317')}01`],
    ['Sweden, coordination number', sweden, `SE${se('850377')}01`],
    ['Spain, digits', spain, right(spain, 'ES12345678', LETTERS)],
    ...[...'KLMXYZ'].map((letter): [string, Country, string] => [
      `Spain, ${letter}`,
      spain,
      right(spain, `ES${letter}1234567`, LETTERS),
    ]),
    ['Czechia, nine digits', czechRepublic, right(czechRepublic, 'CZ45031712')],
    ['Czechia, nine digits from 6', czechRepublic, right(czechRepublic, 'CZ61234567')],
    ['Czechia, ten digits', czechRepublic, czechBirth()],
    // `jsvat` takes three digits more after the number.
    ['Czechia, nine digits and three', czechRepublic, `${right(czechRepublic, 'CZ45031712')}001`],
    ['Czechia, ten digits and three', czechRepublic, `${czechBirth()}001`],
    ['Bulgaria, ten digits', bulgaria, right(bulgaria, 'BG850317634')],
    ...[...'0123'].map((digit): [string, Country, string] => [
      `Latvia, ${digit}`,
      latvia,
      right(latvia, `LV${digit}103851234`),
    ]),
    ...['1', '2', '3', '45'].map((start): [string, Country, string] => [
      `Portugal, ${start}`,
      portugal,
      right(portugal, `PT${start.padEnd(8, '7061')}`),
    ]),
    ['Ireland, second letter A', ireland, irish('A')],
  ])('is true for %s', (_, country, vat) => {
    expect(checkVAT(vat, [country]).isValid).toBe(true);
    expect(personalVatNumber(vat)).toBe(true);
  });

  it.each<[string, Country, string]>([
    ['Sweden, legal entity', sweden, `SE${se('562012', '345')}01`],
    ['Spain, B', spain, right(spain, 'ESB1234567')],
    ['Spain, Q', spain, right(spain, 'ESQ1234567', LETTERS)],
    ['Czechia, eight digits', czechRepublic, right(czechRepublic, 'CZ1234567')],
    ['Czechia, eight digits and three', czechRepublic, `${right(czechRepublic, 'CZ1234567')}001`],
    ['Bulgaria, nine digits', bulgaria, right(bulgaria, 'BG12345678')],
    ['Latvia, 4', latvia, right(latvia, 'LV4123456789')],
    ['Latvia, 9', latvia, right(latvia, 'LV9123456789')],
    ...['44', '46', '5', '6', '7', '8', '9'].map((start): [string, Country, string] => [
      `Portugal, ${start}`,
      portugal,
      right(portugal, `PT${start.padEnd(8, '7061')}`),
    ]),
    ['Ireland, second letter H', ireland, irish('H')],
    ['Ireland, no second letter', ireland, irish('')],
    ['Ireland, old form with an A in second place', ireland, right(ireland, 'IE7A23456', LETTERS)],
    // The form does not tell in these countries.
    ['Croatia', croatia, right(croatia, 'HR1234567890')],
    ['Italy', italy, right(italy, 'IT0123456012')],
    ['Denmark', denmark, right(denmark, 'DK1703856')],
    ['Finland', finland, right(finland, 'FI1703856')],
  ])('is false for %s', (_, country, vat) => {
    expect(checkVAT(vat, [country]).isValid).toBe(true);
    expect(personalVatNumber(vat)).toBe(false);
  });

  it('is false without a prefix, with another ending and for nothing', () => {
    expect(personalVatNumber(se('850317'))).toBe(false);
    expect(personalVatNumber(`SE${se('850317')}02`)).toBe(false);
    expect(personalVatNumber('')).toBe(false);
  });
});

describe('long input', () => {
  it('is false over 40 characters, also when the rest is blanks', () => {
    const ten = se('850317');
    expect(personalNumber(ten.padEnd(40), 'SE')).toBe(true);
    expect(personalNumber(ten.padEnd(41), 'SE')).toBe(false);
    expect(personalVatNumber(`SE${ten}01`.padEnd(40))).toBe(true);
    expect(personalVatNumber(`SE${ten}01`.padEnd(41))).toBe(false);
  });

  it('is false for 200,000 digits, at once', () => {
    const digits = '1'.repeat(200_000);
    const start = process.cpuUsage();
    for (const country of ['SE', 'DK', 'NO', 'FI'] as const) {
      expect(personalNumber(digits, country)).toBe(false);
    }
    for (const prefix of ['SE', 'ES', 'CZ', 'BG', 'LV', 'PT', 'IE']) {
      expect(personalVatNumber(prefix + digits)).toBe(false);
    }
    expect(process.cpuUsage(start).user / 1000).toBeLessThan(200);
  });
});
