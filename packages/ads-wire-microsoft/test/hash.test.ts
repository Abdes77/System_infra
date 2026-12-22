// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashedEmail, hashedPhone, type PersonalValues, valueCutter } from '../src/hash.ts';

/** Another implementation than the one under test. */
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const base64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

describe('hashedEmail', () => {
  it('gives the hashes of the research document', () => {
    const known = '34676050e9f7df74df4a12b307961e78fcf21437b6609c7df12d277491807eea';
    expect(hashedEmail('Jo.Example+news@Example.com')).toBe(known);
    expect(hashedEmail('joexample@example.com')).toBe(known);
  });

  it.each([
    [' \t Jo@Example.com\r\n', 'jo@example.com'],
    ['\u00a0jo@example.com\ufeff', 'jo@example.com'],
    ['J.O.H.N@mail.shop.example.com', 'john@mail.shop.example.com'],
    ['jo+a+b@example.com', 'jo@example.com'],
    ['jo+a.b\u00e9@example.com', 'jo@example.com'],
    ['..jo..@example.com', 'jo@example.com'],
    ['jo@ex+ample.com', 'jo@ex+ample.com'],
    ['J\u00d6RG@example.com', 'j\u00f6rg@example.com'],
  ])('hashes %j as %j', (text, prepared) => {
    expect(hashedEmail(text)).toBe(sha256(prepared));
  });

  it.each([
    '',
    ' ',
    '@',
    'jo.example.com',
    'jo@',
    '@example.com',
    'jo@@example.com',
    'jo@shop@example.com',
    'jo smith@example.com',
    'jo@exam\tple.com',
    'jo+a b@example.com',
    '+news@example.com',
    '...@example.com',
    '.+news@example.com',
  ])('reads no address in %j', (text) => {
    expect(hashedEmail(text)).toBeNull();
  });
});

describe('hashedPhone', () => {
  it('gives the hash of the research document, with the plus sign', () => {
    const known = '409483139e442a5779f262ef73d3872fde883e902c78497cd9eb874cd308651b';
    expect(known).toBe(sha256('+12025550142'));
    for (const text of [
      '+12025550142',
      ' +1 (202) 555-0142 ',
      '+1.202.555.0142',
      '+1-202-555-0142',
    ]) {
      expect(hashedPhone(text)).toBe(known);
    }
  });

  it.each([
    '',
    '2025550142',
    '(202) 555-0142',
    '0012025550142',
    '+1202555',
    '+999123456789',
    'none',
  ])('reads no number in %j', (text) => {
    expect(hashedPhone(text)).toBeNull();
  });

  it('leaves an extension out of the number', () => {
    expect(hashedPhone('+1 202 555 0142 ext. 12')).toBe(sha256('+12025550142'));
  });
});

describe('valueCutter', () => {
  const EMAIL = ' Jo.Example+news@Example.com ';
  const PHONE = '+1 (202) 555-0142';
  const cutter = valueCutter([
    { email: null, phone: null },
    { email: EMAIL, phone: PHONE },
  ]);
  const cut = (text: string) => cutter(text, 1000);

  it.each([
    ['as given', EMAIL],
    ['trimmed', EMAIL.trim()],
    ['in lower case', EMAIL.trim().toLowerCase()],
    ['in capitals', EMAIL.trim().toUpperCase()],
    ['prepared', 'joexample@example.com'],
    ['URL-encoded', encodeURIComponent(EMAIL.trim())],
    ['URL-encoded with its spaces', encodeURIComponent(EMAIL)],
    ['in base64', base64(EMAIL.trim())],
    ['in base64 as given', base64(EMAIL)],
    ['as a hash', sha256('joexample@example.com')],
    ['as a hash in capitals', sha256('joexample@example.com').toUpperCase()],
    ['a phone as given', PHONE],
    ['a phone in E.164', '+12025550142'],
    ['a phone without its country code', '2025550142'],
    ['a phone URL-encoded', encodeURIComponent('+12025550142')],
    ['a phone in base64', base64(PHONE)],
    ['a phone as a hash', sha256('+12025550142')],
  ])('cuts out a value %s', (_name, value) => {
    expect(cut(`The value "${value}" is wrong: ${value}`)).toBe('The value "" is wrong: ');
  });

  it('leaves other texts as they are', () => {
    for (const text of [
      '',
      'The e-mail is wrong.',
      'someone@example.com',
      '\u0130 5604 \ud83d\ude00',
    ]) {
      expect(cut(text)).toBe(text);
    }
  });

  it('cuts the beginning of a value off a text that was cut at its end', () => {
    const start = 'x'.repeat(989);
    expect(cut(`${start} jo.example`)).toBe(start);
    // Below the limit nothing was cut, so nothing is missing.
    expect(cut('The name jo.example')).toBe('The name jo.example');
  });

  it('goes on where the rest closes up to the value again', () => {
    expect(cut('jo.example+news@jo.example+news@example.comexample.com')).toBe('');
  });

  it('cuts a short value out only where it stands alone', () => {
    const short = valueCutter([{ email: 'no', phone: '12' }]);
    expect(short('No. 12 is not known: no', 1000)).toBe('.  is not known: ');
    expect(short('Note 512', 1000)).toBe('Note 512');
  });

  it('finds a value that lost its control characters on the way', () => {
    const value: PersonalValues = { email: 'jo\t@example.com', phone: null };
    expect(valueCutter([value])('Wrong: jo@example.com', 1000)).toBe('Wrong: ');
  });

  it('never throws, for half a pair and for signs of a pattern too', () => {
    const values = ['\ud800@example.com', 'a.*(b[@example.com', '\\$&', ' ', ''];
    const strange = valueCutter(values.map((email) => ({ email, phone: email })));
    expect(strange('Wrong: a.*(b[@example.com', 1000)).toBe('Wrong: ');
    expect(strange('Wrong: axx(b[@example.com', 1000)).toBe('Wrong: axx(b[@example.com');
  });
});

it('the longest beginning at the end of a cut text goes, not a shorter one', () => {
  const cut = valueCutter([{ email: 'aba.abab@example.com', phone: null }]);
  expect(cut('No: aba.aba', 11)).toBe('No: ');
  expect(cut('No: aba.x', 9)).toBe('No: aba.x');
});
