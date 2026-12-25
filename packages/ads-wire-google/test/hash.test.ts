// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { hashedEmail, hashedPhone } from '../src/hash.ts';

const JANE = '8c87b489ce35cf2e2f39f80e282cb2e804932a56a213983eeeb428407d43b52d';
const PHONE = 'd5ab8b77e69a81dfc634c3556c620d5d6753df6fc28c73c88c79a9332b705382';

describe('hashedEmail', () => {
  it("gives Google's own example", () => {
    expect(hashedEmail('john.smith@EXAMPLE.COM')).toBe(
      '8e621e3d0368631d263d07a351fa8d34fba0d17c15fbcdec11a5f58008d022a0',
    );
  });

  it('takes white space out everywhere and writes small letters', () => {
    for (const same of [
      'jane@example.com',
      ' Jane@Example.com\n',
      'JANE @ example.\tcom',
      '\u00a0jane@example.com\ufeff',
    ]) {
      expect(hashedEmail(same), JSON.stringify(same)).toBe(JANE);
    }
  });

  it('takes dots and a `+` part out for the two domains of Gmail only', () => {
    const gmail = hashedEmail('janedoe@gmail.com');
    for (const same of [
      'jane.doe@gmail.com',
      'J.a.n.e.Doe+x+y.z@Gmail.com',
      'janedoe+@gmail.com',
    ]) {
      expect(hashedEmail(same), same).toBe(gmail);
    }
    expect(hashedEmail('jane.doe+x@googlemail.com')).toBe(hashedEmail('janedoe@googlemail.com'));
    expect(hashedEmail('janedoe@googlemail.com')).not.toBe(gmail);
    const others = [
      'jane.doe@example.com',
      'janedoe@example.com',
      'janedoe+x@example.com',
      'jane.doe@gmail.com.example.com',
      'janedoe@gmail.com.example.com',
      'jane.doe@mail.gmail.com',
      'janedoe@mail.gmail.com',
    ].map(hashedEmail);
    expect(new Set(others).size).toBe(others.length);
  });

  it.each([
    '',
    ' ',
    '@',
    'not an address',
    'jane.example.com',
    '@example.com',
    'jane@',
    ' @ example.com',
    'jane@example@example.com',
    // Nothing is left of the name.
    '+x@gmail.com',
    '..@googlemail.com',
  ])('cannot read %j', (value) => {
    expect(hashedEmail(value)).toBeNull();
  });
});

describe('hashedPhone', () => {
  it("gives Google's own example", () => {
    const hash = '78724165620b8a76386cab242569ebc85dd2346f3f5ae88dc13bb57e31020b90';
    expect(hashedPhone('+18005550199')).toBe(hash);
    expect(hashedPhone('+1 (800) 555-0199')).toBe(hash);
  });

  it('gives one hash for every way to write a number', () => {
    for (const same of [
      '+12025550123',
      ' +1 202.555.0123 ',
      '+1 (202) 555-0123',
      '+1-202-555-0123',
    ]) {
      expect(hashedPhone(same), same).toBe(PHONE);
    }
  });

  it.each([
    '',
    '+',
    // No country, and none is guessed.
    '202-555-0123',
    '12025550123',
    '0012025550123',
    // Not a number of the country.
    '+1 202 555',
    '+1 202 555 0123 4567',
    '+999 202 555 0123',
    'not a phone',
    // Text with a number in it: nobody can say whose it is.
    'office +12025550123',
  ])('cannot read %j', (value) => {
    expect(hashedPhone(value)).toBeNull();
  });
});
