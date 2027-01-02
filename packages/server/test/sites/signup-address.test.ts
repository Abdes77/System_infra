// The address of signup that a page names (TWS15S02, packages/server/src/sites/addresses.ts;
// autobuild/SPEC.md Q45.1503a): the client app's, with the plan, the code and the seats as its
// signup reads them; none while nobody knows where that app is.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askedOf } from '../../../../apps/client/src/views/signup/asked.ts';
import { signupAddress, siteBase } from '../../src/sites/addresses.ts';
import { example } from './serve-support.ts';

afterEach(() => vi.unstubAllEnvs());

const ASK = { plan: 'standard', offer: 'spring-start', seats: 3 };

describe('the address of signup', () => {
  it('names the plan, the offer, and the seats when they are more than one', () => {
    vi.stubEnv('APP_DOMAIN', 'vanyre.example');
    vi.stubEnv('DEPLOY_MODE', '');
    const signup = 'https://app.vanyre.example/signup';
    expect(signupAddress(ASK)).toBe(`${signup}?plan=standard&offer=spring-start&seats=3`);
    expect(signupAddress({ ...ASK, offer: null, seats: 1 })).toBe(`${signup}?plan=standard`);
    expect(signupAddress(null)).toBe(signup);
  });

  it('is read by signup as it was asked', () => {
    vi.stubEnv('APP_DOMAIN', 'vanyre.example');
    const query = new URL(signupAddress(ASK) ?? '').searchParams;
    expect(askedOf(Object.fromEntries(query))).toEqual(ASK);
  });

  it('lets no value become more than itself', () => {
    vi.stubEnv('APP_DOMAIN', 'vanyre.example');
    const url = new URL(signupAddress({ plan: '/../x?a#b', offer: 'a&plan=b', seats: 2 }) ?? '');
    expect([url.pathname, url.hash]).toEqual(['/signup', '']);
    expect([...url.searchParams]).toEqual([
      ['plan', '/../x?a#b'],
      ['offer', 'a&plan=b'],
      ['seats', '2'],
    ]);
  });

  it('has the port of APP_DOMAIN on a local stack', () => {
    vi.stubEnv('DEPLOY_MODE', '');
    vi.stubEnv('APP_DOMAIN', 'dev.localhost:3000');
    vi.stubEnv('SITES_DOMAIN', 'sites.localhost:3103');
    expect(signupAddress(null)).toBe('http://app.dev.localhost:3000/signup');
    vi.stubEnv('APP_DOMAIN', 'localhost:3000');
    expect(signupAddress(null)).toBe('http://app.localhost:3000/signup');
  });

  it('is none on a test deployment, whose signup refuses everybody', () => {
    for (const [name, value] of Object.entries({
      APP_ENV: 'staging',
      TENANT_DOMAIN: 'vercel.app',
      APP_DOMAIN: 'erp-test-client.vercel.app',
      ADMIN_HOST: 'erp-test-admin.vercel.app',
    })) {
      vi.stubEnv(name, value);
    }
    // `other` is not honoured, and signup refuses with it as well.
    for (const mode of ['test', 'other']) {
      vi.stubEnv('DEPLOY_MODE', mode);
      expect([signupAddress(ASK), signupAddress(null)], mode).toEqual([null, null]);
    }
    vi.stubEnv('DEPLOY_MODE', '');
    expect(signupAddress(null)).toMatch(/\/signup$/);
  });

  it('is none without APP_DOMAIN, and is what the pages of a site are given', () => {
    const doc = example('consultancy');
    const site = { mainHost: 'one.sites.example', versionId: 'v' };
    const base = siteBase(site, doc, { style: 'a', script: 'b' });
    vi.stubEnv('APP_DOMAIN', ' ');
    expect([base.signup(ASK), base.signup(null)]).toEqual([null, null]);
    vi.stubEnv('APP_DOMAIN', 'vanyre.example');
    expect(base.signup(ASK)).toBe(signupAddress(ASK));
  });
});
