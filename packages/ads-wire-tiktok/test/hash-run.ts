import { describe, expect, it } from 'vitest';
import { hashEmail, hashPhone } from '../src/hash.ts';

// The two pairs that TikTok's page prints (doc 1771101303285761, `user` parameters).
const ALICE = '848a771458438fc2ec420560d769fb9b9b86851ee338ec56517baabd79d3bb4f';
const NUMBER = '9f7ec22d72092cd3c0b58726ed9c2d91b92e51a3f29837508fb2948bb22dd2fd';

/** The tests of the hashes; `windowType` is `typeof window` where they are meant to run. */
export function registerHashTests(windowType: string): void {
  it('runs in the environment it is meant for', () => {
    expect(typeof window).toBe(windowType);
  });

  describe('hashEmail', () => {
    it.each(['alice_abc@gmail.com', ' ALICE_abc@gmail.com ', '\tAlice_ABC@GMAIL.com\n'])(
      'gives the hash of the page for "%s"',
      (address) => {
        expect(hashEmail(address)).toBe(ALICE);
      },
    );

    it('hashes letters of every alphabet as UTF-8', () => {
      // printf 'åsa@exämple.se' | sha256sum
      expect(hashEmail('Åsa@Exämple.se')).toBe(
        '503221872232306e995768e1c64b6711347b5b0b09ff2cc7427ad58a53655932',
      );
    });

    it('gives nothing for what is no address', () => {
      const none = ['', '  ', 'alice', '@gmail.com', 'alice@', 'alice@gmail', 'a b@gmail.com'];
      none.push('alice@abc@gmail.com', '+12133734253', `${'a'.repeat(250)}@gmail.com`);
      for (const text of [...none, null]) expect(hashEmail(text), `${text}`).toBeUndefined();
    });
  });

  describe('hashPhone', () => {
    it.each(['+12133734253', '(+1)2133734253', ' +1 (213) 373-4253 ', '001 213 373 4253'])(
      'gives the hash of the page for "%s"',
      (number) => {
        expect(hashPhone(number)).toBe(NUMBER);
      },
    );

    it('leaves out an extension and the 0 before an area code', () => {
      const plain = hashPhone('+46701234567');
      expect(plain).toMatch(/^[0-9a-f]{64}$/);
      expect(hashPhone('+46 (0)70-123 45 67')).toBe(plain);
      expect(hashPhone('+46 70 123 45 67 ext. 12')).toBe(plain);
    });

    it('gives nothing for a number without a country or one that cannot be', () => {
      const none = ['', '070-123 45 67', '2133734253', '12133734253', '+1 213', '+999123456789'];
      none.push('+4670123456789012', 'call me', 'alice@gmail.com', '+', '0'.repeat(10_000));
      for (const text of [...none, null]) expect(hashPhone(text), `${text}`).toBeUndefined();
    });
  });
}
