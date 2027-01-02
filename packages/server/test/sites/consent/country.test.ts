// Where a request's country comes from (Q45.314): one header the deployment names, never one a
// visitor or a customer's proxy could have written; everything uncertain is null, which asks.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { countryOf, PROXY_HEADERS } from '../../../src/sites/consent/country.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

const VERCEL = { VERCEL: '1' } as NodeJS.ProcessEnv;
const FREE = { ownDomain: false, direct: false };
const request = (headers: Record<string, string> | [string, string][] = {}) =>
  new Request('https://bageri.sites.example.test/', { headers });
const env = (values: Record<string, string>) => values as NodeJS.ProcessEnv;

/** Every header somebody might take a country from. */
const EVERY = {
  'x-vercel-ip-country': 'US',
  'cf-ipcountry': 'US',
  'cloudfront-viewer-country': 'US',
  'x-country': 'US',
  'x-country-code': 'US',
  'x-geo-country': 'US',
  'x-forwarded-for': 'US',
  forwarded: 'US',
  'client-country-header': 'US',
  'accept-language': 'en-US',
};

describe('the header', () => {
  it('none is read when none is named and the host is not Vercel', () => {
    for (const values of [
      {},
      { CLIENT_COUNTRY_HEADER: '' },
      { CLIENT_COUNTRY_HEADER: '  ' },
      { VERCEL: '' },
      { VERCEL: '0' },
      { VERCEL: 'true' },
      { VERCEL_ENV: 'production' },
    ]) {
      expect(countryOf(request(EVERY), FREE, env(values))).toBeNull();
    }
  });

  it('is that of Vercel there', () => {
    expect(countryOf(request({ 'x-vercel-ip-country': 'SE' }), FREE, VERCEL)).toBe('SE');
    expect(countryOf(request({ 'cf-ipcountry': 'US' }), FREE, VERCEL)).toBeNull();
    expect(countryOf(request(), FREE, VERCEL)).toBeNull();
  });

  it('is the named one, in any case, and then no other', () => {
    for (const VERCEL of ['', '1']) {
      const named = env({ VERCEL, CLIENT_COUNTRY_HEADER: ' X-Edge-Country ' });
      const both = { 'x-edge-country': 'DE', 'x-vercel-ip-country': 'US' };
      expect(countryOf(request(both), FREE, named)).toBe('DE');
      expect(countryOf(request({ 'x-vercel-ip-country': 'US' }), FREE, named)).toBeNull();
    }
  });

  it.each([
    'x-forwarded-for',
    'X-Forwarded-For',
    'forwarded',
    'x country',
    'x_country',
    'x-land,x-country',
    'c',
    'x'.repeat(65),
  ])('a bad name, %j, is no reason to read another', (name) => {
    const named = env({ VERCEL: '1', CLIENT_COUNTRY_HEADER: name });
    expect(countryOf(request(EVERY), FREE, named)).toBeNull();
  });

  it('is read from the environment of the process', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('CLIENT_COUNTRY_HEADER', 'x-edge-country');
    expect(countryOf(request({ 'x-edge-country': 'NO' }), FREE)).toBe('NO');
    vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
    expect(countryOf(request({ 'x-edge-country': 'NO' }), FREE)).toBeNull();
  });
});

describe('the value', () => {
  it.each([
    '',
    'XX',
    'T1',
    'us',
    'Us',
    'USA',
    'U',
    'U S',
    'US,SE',
    'US, US',
    'US;q=1',
    '"US"',
    '12',
  ])('%j is no country', (value) => {
    expect(countryOf(request({ 'x-vercel-ip-country': value }), FREE, VERCEL)).toBeNull();
  });

  it('is trimmed', () => {
    const spaced = { headers: { get: () => ' US\t', has: () => false } } as unknown as Request;
    expect(countryOf(spaced, FREE, VERCEL)).toBe('US');
  });

  it('a second header beside that of the network frees nobody', () => {
    for (const values of [
      ['US', 'SE'],
      ['SE', 'US'],
      ['US', 'US'],
    ]) {
      const twice = request(values.map((v): [string, string] => ['x-vercel-ip-country', v]));
      expect(countryOf(twice, FREE, VERCEL)).toBeNull();
    }
    const beside = request({ ...EVERY, 'x-vercel-ip-country': 'SE' });
    expect(countryOf(beside, FREE, VERCEL)).toBe('SE');
  });
});

describe('a proxy', () => {
  it('is known by these headers', () => {
    expect([...PROXY_HEADERS].sort()).toEqual([
      'cdn-loop',
      'cf-connecting-ip',
      'cf-ray',
      'cloudfront-viewer-address',
      'fastly-client-ip',
      'incap-client-ip',
      'true-client-ip',
      'x-azure-clientip',
      'x-f5-true-client-ip',
      'x-gcp-connecting-ip',
    ]);
    expect(Object.isFrozen(PROXY_HEADERS)).toBe(true);
  });

  it.each(PROXY_HEADERS)('%s makes the country unknown, on every address', (name) => {
    for (const host of [FREE, { ownDomain: true, direct: true }]) {
      for (const value of ['192.0.2.7', '']) {
        const through = request({ 'x-vercel-ip-country': 'US', [name.toUpperCase()]: value });
        expect(countryOf(through, host, VERCEL)).toBeNull();
      }
    }
  });

  it('an own domain has a country only when staff marked it', () => {
    const us = request({ 'x-vercel-ip-country': 'US' });
    expect(countryOf(us, { ownDomain: true, direct: false }, VERCEL)).toBeNull();
    expect(countryOf(us, { ownDomain: true, direct: true }, VERCEL)).toBe('US');
    expect(countryOf(us, { ownDomain: false, direct: true }, VERCEL)).toBe('US');
    expect(countryOf(us, FREE, VERCEL)).toBe('US');
  });

  it('the headers the hosting may write itself say nothing about one', () => {
    const plain = { via: '1.1 x', forwarded: 'for=192.0.2.7', 'x-forwarded-for': '192.0.2.7' };
    const direct = request({ ...plain, 'x-vercel-ip-country': 'US' });
    expect(countryOf(direct, FREE, VERCEL)).toBe('US');
  });
});
