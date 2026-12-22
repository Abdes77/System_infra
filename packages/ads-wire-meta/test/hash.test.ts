// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashEmail, hashPhone, holdsPhone, withoutContacts } from '../src/hash.ts';

const JOHN = '62a14e44f765419d10fea99367361a727c12365e2520f32218d505ed9aa0f62f';
const US = 'e323ec626319ca94ee8bff2e4c87cf613be6ea19919ed1364124e16807ab3176';

describe('hashEmail', () => {
  it.each([
    'john_smith@gmail.com',
    'John_Smith@gmail.com',
    ' \t JOHN_SMITH@GMAIL.COM\n',
    '\u00A0john_smith@gmail.com\u200B',
  ])('results-hash: the example of Meta comes out of %j', (email) => {
    expect(hashEmail(email)).toBe(JOHN);
  });

  it('results-hash: letters beyond Latin are hashed in lower case as UTF-8', () => {
    const want = createHash('sha256').update('άννα@παράδειγμα.gr', 'utf8').digest('hex');
    expect(hashEmail(' ΆΝΝΑ@Παράδειγμα.GR ')).toBe(want);
  });

  it.each([null, '', '   ', 'none', '@', 'ana@', 'a@b.com, c@d.com', 'Ana <ana@example.com>'])(
    'results-hash: %j is no address and gets no hash',
    (email) => {
      expect(hashEmail(email)).toBeNull();
    },
  );
});

describe('hashPhone', () => {
  it.each([
    '+16505551212',
    ' +1 (650) 555-1212 ',
    '\u202A+1 650.555.1212\u202C',
    '+001 650 555 1212',
    '\uFF0B\uFF11 650 555 1212',
    '+\u0661 \u0666\u0665\u0660 \u0665\u0665\u0665 \u0661\u0662\u0661\u0662',
    '+\u06F1 \u06F6\u06F5\u06F0 555 1212',
  ])('results-hash: the example of Meta comes out of %j', (phone) => {
    expect(hashPhone(phone)).toBe(US);
  });

  it.each([null, '', '+', '16505551212', '(650) 555-1212', '0016505551212', '+123456', '+1 none'])(
    'results-hash: %j has no country code or is no number and gets no hash',
    (phone) => {
      expect(hashPhone(phone)).toBeNull();
    },
  );

  it('results-hash: digits of a further script give no hash of the ones that are left', () => {
    // Without the country code +91 in Devanagari the rest would read as a number of Iran.
    expect(hashPhone('+\u096F\u0967 98765 43210')).toBeNull();
    expect(hashPhone('+91 98765 4321\u0966')).toBeNull();
  });

  it('results-hash: two numbers in one field are none', () => {
    expect(hashPhone('+1 650 555 1212 / +1 650 555 1213')).toBeNull();
  });
});

describe('holdsPhone', () => {
  it.each([
    ['won:16505551212', '+1 (650) 555-1212'],
    ['won:1-650-555-1212:7', '+1 (650) 555-1212'],
    ['won:650.555.1212', '+1 (650) 555-1212'],
    ['won:02079460018', '+44 20 7946 0018'],
    ['won:20555014', '+47 20 55 50 14'],
    ['a6505551212b', '(650) 555-1212'],
    ['16505551212', '+\u0661 650 555 1212'],
    ['x6834123x', '+683 4123'],
    ['won:12025550143', '+1 202 555 0143 ext. 9'],
    ['won:2025550143', '+1 202 555 0143, +1 202 555 0199'],
    ['won:12025550199', '+1 202 555 0143 +1 202 555 0199'],
  ])('results-plain: %s holds the number %s', (text, phone) => {
    expect(holdsPhone(text, phone)).toBe(true);
  });

  it.each([
    ['won:16505551213', '+1 (650) 555-1212'],
    ['won:7', '+7'],
    ['won:1234', '1234'],
    ['won:16505551212', null],
    ['won:16505551212', ''],
    ['9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', '+1 650 555 1212'],
  ])('results-plain: %s does not hold %s', (text, phone) => {
    expect(holdsPhone(text, phone)).toBe(false);
  });
});

describe('withoutContacts', () => {
  it.each([
    ['Bad value ana@example.com.', 'Bad value [hidden]'],
    ['em "Ana.B+x@Example.com" is plain', 'em "[hidden]" is plain'],
    ['em ana%40example.com', 'em [hidden]'],
    ['ph 12025550143 is plain', 'ph [hidden] is plain'],
    ['ph +1 (202) 555-0143!', 'ph [hidden]!'],
    ['ph +49 (030) - 12 34 56 is plain', 'ph [hidden] is plain'],
    ['ph \u0661\u0662\u0660\u0662\u0665\u0665\u0665', 'ph [hidden]'],
    ['ph %2B1%20202%20555%200143', 'ph %2B[hidden]'],
  ])('results-plain: %s', (text, want) => {
    expect(withoutContacts(text)).toBe(want);
  });

  it('results-plain: text without either stays as it is', () => {
    const text = 'data[12].user_data: param 3 of 250 must be one of {1, 2}, code 100/33';
    expect(withoutContacts(text)).toBe(text);
  });
});
