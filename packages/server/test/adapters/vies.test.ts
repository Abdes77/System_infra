import { describe, expect, it } from 'vitest';
import {
  VIES_DEFAULT_MAX_BYTES,
  VIES_DEFAULT_TIMEOUT_MS,
  VIES_DEFAULT_URL,
  viesAdapter,
} from '../../src/adapters/vies.js';

const NOW = new Date('2026-12-09T10:20:30.000Z');
const now = () => NOW;
const noFetch: typeof fetch = () => {
  throw new Error('the fixture must not call fetch');
};
const fixture = () => {
  const adapter = viesAdapter({ VIES_SOURCE: 'fixture' }, { now, fetch: noFetch });
  if (!adapter) throw new Error('no adapter');
  return adapter;
};

describe('vies adapter source', () => {
  it('source: the default is vies unless APP_ENV is development or test', () => {
    for (const APP_ENV of [undefined, '', 'staging', 'production']) {
      expect(viesAdapter({ APP_ENV })?.source, String(APP_ENV)).toBe('vies');
    }
    for (const APP_ENV of ['development', 'test', ' Test ']) {
      expect(viesAdapter({ APP_ENV })?.source, APP_ENV).toBe('fixture');
    }
    expect(viesAdapter({ VIES_SOURCE: '  ', APP_ENV: 'test' })?.source).toBe('fixture');
  });

  it('source: VIES_SOURCE chooses the adapter, off gives null', () => {
    expect(viesAdapter({ VIES_SOURCE: 'vies', APP_ENV: 'test' })?.source).toBe('vies');
    expect(viesAdapter({ VIES_SOURCE: 'fixture', APP_ENV: 'production' })?.source).toBe('fixture');
    expect(viesAdapter({ VIES_SOURCE: 'off', APP_ENV: 'production' })).toBeNull();
  });

  it('source: an unknown VIES_SOURCE throws and names the allowed values', () => {
    expect(() => viesAdapter({ VIES_SOURCE: 'soap' })).toThrow(/vies, fixture, off/);
    expect(() => viesAdapter({ VIES_SOURCE: 'VIES' })).toThrow(/vies, fixture, off/);
  });

  it('source: VIES_URL needs https, no user info, http only to loopback', () => {
    const env = (VIES_URL: string) => ({ VIES_SOURCE: 'vies', VIES_URL });
    expect(() => viesAdapter(env('https://user:pw@vies.example/check'))).toThrow(/user info/);
    expect(() => viesAdapter(env('https://user@vies.example/check'))).toThrow(/user info/);
    expect(() => viesAdapter(env('ftp://vies.example/check'))).toThrow(/https/);
    expect(() => viesAdapter(env('http://vies.example/check'))).toThrow(/https/);
    expect(() => viesAdapter(env('http://10.0.0.1/check'))).toThrow(/https/);
    expect(() => viesAdapter(env('not a url'))).toThrow(/VIES_URL/);
    expect(viesAdapter(env('http://127.0.0.1:4010/check'))?.source).toBe('vies');
    expect(viesAdapter(env('http://localhost:4010/check'))?.source).toBe('vies');
    expect(viesAdapter(env('http://[::1]:4010/check'))?.source).toBe('vies');
    expect(viesAdapter(env('https://vies.example/check'))?.source).toBe('vies');
  });

  it('source: the defaults are the Commission URL, 8 seconds and 1 MiB', () => {
    expect(VIES_DEFAULT_URL).toBe(
      'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number',
    );
    expect(VIES_DEFAULT_TIMEOUT_MS).toBe(8_000);
    expect(VIES_DEFAULT_MAX_BYTES).toBe(1024 * 1024);
  });
});

describe('vies adapter fixture', () => {
  it('fixture: an even last digit is valid with a name and request identifier', async () => {
    expect(await fixture().check({ country: 'DE', number: '123456788' })).toEqual({
      status: 'valid',
      name: 'Fixture DE 123456788',
      requestIdentifier: 'FIX-123456788',
      checkedAt: '2026-12-09T10:20:30.000Z',
    });
  });

  it('fixture: an odd last digit or a letter last is invalid', async () => {
    for (const number of ['123456789', 'ATU1234567X', '12345']) {
      expect(await fixture().check({ country: 'DE', number }), number).toEqual({
        status: 'invalid',
        requestIdentifier: `FIX-${number}`,
        checkedAt: '2026-12-09T10:20:30.000Z',
      });
    }
  });

  it('fixture: a number starting with 000 is unavailable', async () => {
    expect(await fixture().check({ country: 'DE', number: '000123456' })).toEqual({
      status: 'unavailable',
      checkedAt: '2026-12-09T10:20:30.000Z',
      detail: 'fixture',
    });
  });

  it('fixture: Greece is sent as EL whether GR or EL is given', async () => {
    for (const country of ['GR', 'EL', ' gr ']) {
      for (const number of ['123456782', 'EL123456782', 'GR123456782']) {
        const answer = await fixture().check({ country, number });
        expect(answer.status, `${country} ${number}`).toBe('valid');
        expect(answer.name, `${country} ${number}`).toBe('Fixture EL 123456782');
      }
    }
  });

  it('fixture: the prefix of the country and spaces are stripped, case is ignored', async () => {
    const answer = await fixture().check({ country: ' de ', number: ' de 123 456 788 ' });
    expect(answer.name).toBe('Fixture DE 123456788');
    expect(answer.requestIdentifier).toBe('FIX-123456788');
    // another country's letters are not a prefix: they stay in the number
    expect((await fixture().check({ country: 'DE', number: 'FR123456788' })).name).toBe(
      'Fixture DE FR123456788',
    );
  });

  it('fixture: a Swedish number (ending in 01) is never valid', async () => {
    const answer = await fixture().check({ country: 'SE', number: 'SE556677889901' });
    expect(answer.status).toBe('invalid');
  });

  it('fixture: a bad country or number is a RangeError, also for the requester', async () => {
    const bad = [
      { country: 'D', number: '123456788' },
      { country: 'DEU', number: '123456788' },
      { country: 'D1', number: '123456788' },
      { country: '', number: '123456788' },
      { country: 'DE', number: '' },
      { country: 'DE', number: 'DE1' },
      { country: 'DE', number: '1' },
      { country: 'DE', number: '123456789012345' },
      { country: 'DE', number: '12345-678' },
      { country: 'DE', number: '12345/678' },
    ];
    for (const q of bad) {
      await expect(fixture().check(q), JSON.stringify(q)).rejects.toBeInstanceOf(RangeError);
    }
    const ok = { country: 'DE', number: '123456788' };
    await expect(
      fixture().check({ ...ok, requester: { country: 'SWE', number: '556677889901' } }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      fixture().check({ ...ok, requester: { country: 'SE', number: '!' } }),
    ).rejects.toBeInstanceOf(RangeError);
    expect(
      (await fixture().check({ ...ok, requester: { country: 'SE', number: 'SE556677889901' } }))
        .status,
    ).toBe('valid');
  });

  it('fixture: never calls the fetch it is given, whatever its environment', async () => {
    const adapter = viesAdapter(
      { APP_ENV: 'test', VIES_URL: 'https://vies.example/check' },
      { fetch: noFetch, now },
    );
    expect(adapter?.source).toBe('fixture');
    await expect(adapter?.check({ country: 'FR', number: '12345678902' })).resolves.toMatchObject({
      status: 'valid',
    });
  });
});
