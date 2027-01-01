// By what an entry's person is found again (track TWS8, step S01a): one number written in several ways
// has one key, another number another one, no country is guessed, and the keys of two tenants differ
// and hang on no secret of the process.
import { newId } from '@erp/db/id';
import { describe, expect, it, vi } from 'vitest';
import { personKeys, phoneForms } from '../../../src/sites/entries/keys.ts';

describe('phoneForms', () => {
  it('a number with its country code: one key and one form to write, however it is typed', () => {
    const typed: [string, string[]][] = [
      ['+46 70 123 45 67', []],
      ['0046701234567', []],
      ['0046 (70) 123-4567', []],
      [' +46.70.123.45.67 ', []],
      ['(+46) 70 123 45 67', []],
      ['(0046) 70-123 45 67', []],
      // The record store keeps the zero in brackets.
      ['+46 (0)70 123 45 67', ['+460701234567']],
    ];
    for (const [text, more] of typed) {
      expect(phoneForms(text), text).toEqual({
        key: '+46701234567',
        write: '+46701234567',
        search: ['+46701234567', '0046701234567', ...more],
      });
    }
  });

  it('a number without one: the digits as a record keeps them, and another key', () => {
    const kept = { key: '0701234567', write: '0701234567', search: ['0701234567'] };
    for (const text of ['070-123 45 67', '0701234567', '(070) 123.45.67']) {
      expect(phoneForms(text), text).toEqual(kept);
    }
    // A country code that is none: as typed.
    expect(phoneForms('+999 123 456')).toEqual({
      key: '+999123456',
      write: '+999123456',
      search: ['+999123456'],
    });
  });

  it('a number read back from a record has the key it had as typed', () => {
    for (const text of [
      '(0046) 70 123 45 67',
      '(+46) 70 123 45 67',
      '+46 (0)70 123 45 67',
      '0046 070-123 45 67',
      '+44 (0)20 7946 0958',
      '+39 (0)6 1234 5678',
      '+1 (212) 555-0100',
      '070-123 45 67',
      '+999 123 456',
    ]) {
      const forms = phoneForms(text);
      expect(forms, text).not.toBeNull();
      for (const kept of [forms?.write ?? '', ...(forms?.search ?? [])]) {
        expect(phoneForms(kept)?.key, `${text}, kept as ${kept}`).toBe(forms?.key);
      }
    }
  });

  it('what is no number has none', () => {
    for (const text of ['call me', '', '  ', '12', '+46 70 123 45 67 Anna', '1-800-FLOWERS', '+']) {
      expect(phoneForms(text), text).toBeNull();
    }
  });
});

describe('personKeys', () => {
  const tenant = newId();
  const of = (email: string | null, phone: string | null, tenantId = tenant) =>
    personKeys(tenantId, { email, phone });

  it('are one for the e-mail and one for the phone, each 64 hex characters', () => {
    const keys = of('Anna@Customer.example.test', '+46 70 123 45 67');
    expect(keys).toHaveLength(2);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(keys).size).toBe(2);
    expect(of(' anna@customer.example.test ', '0046701234567')).toEqual(keys);
    expect(of('anna@customer.example.test', null)).toEqual([keys[0]]);
    expect(of(null, '0046701234567')).toEqual([keys[1]]);
    expect(of(null, '0701234567')).not.toEqual([keys[1]]);
    expect(of(null, null)).toEqual([]);
    expect(of(null, 'call me')).toEqual([]);
  });

  it('differ between tenants, and never hold the value', () => {
    const [mine, theirs] = [of('anna@customer.example.test', '+46701234567'), newId()];
    const other = of('anna@customer.example.test', '+46701234567', theirs);
    expect(other.some((key) => mine.includes(key))).toBe(false);
    expect(of('anna@customer.example.test', '+46701234567', tenant.toUpperCase())).toEqual(mine);
  });

  it('hang on no secret: every process makes the same ones, today and later', () => {
    // SHA-256 of `["site-entry-person",<tenant>,"email"|"phone",<value>]`, made with sha256sum.
    // Stored rows hold such keys: a change of these two would lose every one of them.
    const kept = [
      'a1bf8188759c578362a89d8f3908fff61f8208ff89eae8a9e103164d56b63598',
      '9f5bfe9636b7e42f9e8202ab274fae35e56571e2f515c565947cf2006bb3da5d',
    ];
    const processes: [string, Record<string, string | undefined>][] = [
      ['the website server', { SITES_SIGNING_KEY: 'k'.repeat(40), AUTH_SECRET: undefined }],
      ['it, with a new key', { SITES_SIGNING_KEY: 'n'.repeat(40), AUTH_SECRET: undefined }],
      ['the client app', { SITES_SIGNING_KEY: undefined, AUTH_SECRET: 'a'.repeat(40) }],
      ['one with neither', { SITES_SIGNING_KEY: undefined, AUTH_SECRET: undefined }],
    ];
    try {
      // Outside a local environment, where nothing stands in for a secret that is missing.
      vi.stubEnv('APP_ENV', 'production');
      for (const [which, env] of processes) {
        for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
        const keys = of(
          'anna@customer.example.test',
          '+46 70 123 45 67',
          '01890000-0000-7000-8000-00000000000a',
        );
        expect(keys, which).toEqual(kept);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
