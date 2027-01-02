// The cookie of who books on a website, and what the schedule gets in its place (track TWS2, step S01;
// packages/server/src/sites/booking/token.ts).
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { isPortalToken } from '../../../src/portal/session.ts';
import {
  bookingCookie,
  newBookingCookie,
  readBookingCookie,
  siteToken,
} from '../../../src/sites/booking/token.ts';

const HOSTED = 'https://a.sites.example.test/_s/book/times';
const LOCAL = 'http://a.localhost:3103/_s/book/times';
const asked = (cookie: string | null, url = HOSTED) =>
  new Request(url, { method: 'POST', headers: cookie === null ? {} : { cookie } });
const value = newBookingCookie();

describe('the cookie', () => {
  it('is 32 random bytes, another for each', () => {
    const many = Array.from({ length: 50 }, newBookingCookie);
    expect(new Set(many).size).toBe(50);
    for (const one of many) expect(Buffer.from(one, 'base64url')).toHaveLength(32);
  });

  it('belongs to this host alone, is read by no script and lasts 24 hours', () => {
    const [pair, ...flags] = bookingCookie(asked(null), value).split('; ');
    expect(pair).toBe(`__Host-vs_b=${value}`);
    expect(flags.sort()).toEqual(['HttpOnly', 'Max-Age=86400', 'Path=/', 'SameSite=Lax', 'Secure']);
  });

  it('has the bare name over plain http on localhost alone', () => {
    const [pair, ...flags] = bookingCookie(asked(null, LOCAL), value).split('; ');
    expect(pair).toBe(`vs_b=${value}`);
    expect(flags).not.toContain('Secure');
    expect(readBookingCookie(asked(`vs_b=${value}`, LOCAL))).toBe(value);
    expect(readBookingCookie(asked(`__Host-vs_b=${value}`, LOCAL))).toBeNull();
    // There the prefix vouches for nothing, and two are still none.
    const two = `vs_b=${value}; vs_b=${newBookingCookie()}`;
    expect(readBookingCookie(asked(two, LOCAL))).toBeNull();
    // Behind the hosting network the request itself is plain http too.
    const behind = asked(null, 'http://a.sites.example.test/');
    expect(bookingCookie(behind, value)).toMatch(/^__Host-vs_b=.*; Secure/);
    expect(readBookingCookie(asked(`vs_b=${value}`))).toBeNull();
  });

  it('counts as none when it is malformed or there are two', () => {
    expect(readBookingCookie(asked(`a=1; __Host-vs_b=${value}; b=2`))).toBe(value);
    for (const cookie of [
      null,
      '',
      '__Host-vs_b=',
      `__Host-vs_b=${value}A`,
      `__Host-vs_b=${value.slice(1)}`,
      `__Host-vs_b="${value}"`,
      `__Host-vs_b=${value.slice(1)}%41`,
      `__Host-vs_b=${value.slice(1)}!`,
      `__host-vs_b=${value}`,
      `__Host-vs_b=${value}; __Host-vs_b=${newBookingCookie()}`,
      `__Host-vs_b=${value}; __Host-vs_b=${value}`,
    ]) {
      expect(readBookingCookie(asked(cookie)), String(cookie)).toBeNull();
    }
  });
});

describe('what the schedule gets', () => {
  const site = newId();

  it('is a token it takes, always the same for one cookie at one site', () => {
    const token = siteToken(value, site);
    expect(isPortalToken(token)).toBe(true);
    expect(siteToken(value, site)).toBe(token);
    expect(siteToken(value, newId())).not.toBe(token);
    expect(siteToken(newBookingCookie(), site)).not.toBe(token);
  });

  it('is neither the cookie nor a plain hash of it, and no cookie that gives the same', () => {
    const token = siteToken(value, site);
    const hash = (text: string) => createHash('sha256').update(text).digest('base64url');
    expect([value, hash(value), hash(value + site), hash(site + value)]).not.toContain(token);
    expect(siteToken(token, site)).not.toBe(token);
  });
});
