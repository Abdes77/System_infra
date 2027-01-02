// Who the visitor of a request is (TWS3S04; Q45.303, Q45.307): the cookie's form, the row of this
// tenant and site only, what is remembered and for how long, a row that is gone, a database that is
// away, the signal and the place beside each basis; the token of a new visitor. `getTenantDb` is
// wrapped to count, to "not answer" and to stand in for one made-up company; everything else is real.
// What holds under the lock of the row is in under-lock.test.ts. Tenants of this file only.
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { VISITOR_COOKIE } from '@erp/site';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readVisitor,
  standingOf,
  tokenHash,
  visitorToken,
} from '../../../src/sites/consent/visitors.ts';
import { counterKey, doorKeys, mac } from '../../../src/sites/door/keys.ts';
import { type MadeSite, makeSite } from '../support.ts';
import {
  addVisit,
  addVisitor,
  chooseDirect,
  dropVisitor,
  newToken,
  removeDirectChoices,
  requestWith,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const db = vi.hoisted(() => ({
  down: false,
  reads: 0,
  /** The made-up company: each question finds a visitor, without a database. */
  madeUp: '',
}));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  return {
    ...original,
    getTenantDb: (...args: Parameters<typeof original.getTenantDb>) => {
      if (args[0] === db.madeUp) {
        const row = { id: 'v', basis: 'yes', marketing: true, landing: null };
        return {
          read: async () => {
            db.reads += 1;
            return [row];
          },
        };
      }
      const tenant = original.getTenantDb(...args);
      return {
        ...tenant,
        read: async (...read: Parameters<typeof tenant.read>) => {
          db.reads += 1;
          if (db.down) throw new Error('no answer: tenant');
          return tenant.read(...read);
        },
      };
    },
  };
});

const FREE = 'bakery.sites.example.test';
const LANDING = 'https://www.example.test/offer?utm_source=paper&gclid=Click987';
const CUT = '/offer?utm_source=paper';
const SIGNAL = { 'sec-gpc': '1' };
const IN_US = { 'x-vercel-ip-country': 'US' };
const IN_SE = { 'x-vercel-ip-country': 'SE' };
const BASES = ['yes', 'yes_over_signal', 'not_asked'] as const;

let t: TestTenant;
let other: TestTenant;
let site: MadeSite;
let sister: MadeSite;
const at = (of: MadeSite = site, tenant = t, host = FREE) => ({
  tenantId: tenant.tenantId,
  siteId: of.siteId,
  host,
});

beforeAll(async () => {
  [t, other] = await Promise.all([createTestTenant(), createTestTenant()]);
  site = await makeSite(t);
  sister = await makeSite(t);
  // The very same site id in the other company.
  await makeSite(other, { siteId: site.siteId });
});
beforeEach(() => {
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  vi.stubEnv('SITES_DOMAIN', 'sites.example.test');
  db.reads = 0;
});
afterEach(() => {
  db.down = false;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await removeDirectChoices();
  for (const made of [t, other]) if (made) await purgeTenant(made.tenantId);
});

/** A clock that stands still until it is moved. */
function stillClock(): { now: number } {
  const clock = { now: Date.now() };
  vi.spyOn(Date, 'now').mockImplementation(() => clock.now);
  return clock;
}

describe('the cookie', () => {
  it('without one of the right form there is nobody, and the database is not asked', async () => {
    const token = newToken();
    for (const cookie of [
      null,
      '',
      `${VISITOR_COOKIE}=`,
      `${VISITOR_COOKIE}=${token.slice(1)}`,
      `${VISITOR_COOKIE}=${token}A`,
      `${VISITOR_COOKIE}=${token.slice(1)}=`,
      `${VISITOR_COOKIE}=${token.slice(1)}+`,
      `${VISITOR_COOKIE}=${token.slice(1)}%`,
      `vs_v=${token}`,
      `__host-vs_v=${token}`,
      // Another kind of blank in front: no cookie of that name for a browser.
      `a=b;\u00a0${VISITOR_COOKIE}=${token}`,
    ]) {
      const request = requestWith(null, cookie === null ? {} : { cookie });
      expect(await standingOf(request, at()), String(cookie)).toEqual({ state: 'none' });
      expect(await readVisitor(request, at()), String(cookie)).toBeNull();
    }
    expect(db.reads).toBe(0);
  });

  it('is found among others; the database holds only its SHA-256', async () => {
    const { id, token } = await addVisitor(t, site.siteId, { landing: LANDING });
    const request = requestWith(null, { cookie: `a=b; ${VISITOR_COOKIE}=${token}; c=d` });
    const visitor = { id, marketing: true, landingUrl: LANDING };
    expect(await standingOf(request, at())).toEqual({ state: 'known', visitor, basis: 'yes' });
    expect(await readVisitor(request, at())).toEqual(visitor);
    expect(tokenHash(token)).toBe(createHash('sha256').update(token, 'utf8').digest('hex'));
  });
});

describe('the landing address', () => {
  it('is that of the newest visit that has one, else that of the answer', async () => {
    const { id, token } = await addVisitor(t, site.siteId, { landing: '/answer' });
    const neighbour = await addVisitor(t, site.siteId);
    const landing = async () => {
      const who = await standingOf(requestWith(token), at());
      return who.state === 'known' ? who.visitor.landingUrl : who.state;
    };
    expect(await landing()).toBe('/answer');
    await addVisit(t, site.siteId, id, '2026-12-03T10:00:00Z', null);
    await addVisit(t, site.siteId, neighbour.id, '2026-12-04T10:00:00Z', '/neighbour');
    expect(await landing()).toBe('/answer');
    await addVisit(t, site.siteId, id, '2026-12-02T10:00:00Z', LANDING);
    await addVisit(t, site.siteId, id, '2026-12-01T10:00:00Z', '/older');
    expect(await landing()).toBe(LANDING);
  });

  it('is cut for who did not say yes to advertising, whatever a row holds', async () => {
    const { id, token } = await addVisitor(t, site.siteId, { marketing: false, landing: LANDING });
    expect(await standingOf(requestWith(token), at())).toEqual({
      state: 'known',
      visitor: { id, marketing: false, landingUrl: CUT },
      basis: 'yes',
    });
  });
});

describe('a visitor counts only at the site that made him or her', () => {
  it('not at another site of the company, nor at a site of another with the very same id', async () => {
    const mine = await addVisitor(t, site.siteId);
    const request = requestWith(mine.token);
    for (let round = 0; round < 2; round += 1) {
      // In the second round the row is remembered.
      expect(await readVisitor(request, at())).toMatchObject({ id: mine.id });
      for (const elsewhere of [at(sister), at(site, other)]) {
        expect(await readVisitor(request, elsewhere)).toBeNull();
        expect(await standingOf(request, elsewhere)).toEqual({ state: 'gone' });
      }
    }
    // The same token at both others: each has its own visitor.
    const twin = await addVisitor(t, sister.siteId, { token: mine.token });
    const theirs = await addVisitor(other, site.siteId, { token: mine.token });
    for (let round = 0; round < 2; round += 1) {
      for (const [where, id] of [
        [at(), mine.id],
        [at(sister), twin.id],
        [at(site, other), theirs.id],
      ] as const) {
        expect(await readVisitor(request, where)).toMatchObject({ id });
        expect(await standingOf(request, where)).toMatchObject({ visitor: { id } });
      }
    }
  });
});

describe('what is remembered', () => {
  it('a found row for 60 s, for the pages alone', async () => {
    const clock = stillClock();
    const { id, token } = await addVisitor(t, site.siteId);
    const request = requestWith(token);
    for (let n = 0; n < 20; n += 1) await readVisitor(request, at());
    expect(db.reads).toBe(1);
    await dropVisitor(t, id);
    clock.now += 59_999;
    expect(await readVisitor(request, at())).toMatchObject({ id });
    clock.now += 1;
    expect(await readVisitor(request, at())).toBeNull();
  });

  it('a row deleted while it is remembered is gone at once in standingOf, and then for all', async () => {
    const { id, token } = await addVisitor(t, site.siteId);
    const request = requestWith(token);
    expect(await standingOf(request, at())).toMatchObject({ state: 'known' });
    await dropVisitor(t, id);
    expect(await readVisitor(request, at())).toMatchObject({ id });
    expect(await standingOf(request, at())).toEqual({ state: 'gone' });
    expect(await readVisitor(request, at())).toBeNull();
  });

  it('the time runs from the question, not from the answer', async () => {
    const clock = stillClock();
    const { id, token } = await addVisitor(t, site.siteId);
    const request = requestWith(token);
    const read = readVisitor(request, at());
    clock.now += 50_000; // the answer takes so long
    expect(await read).toMatchObject({ id });
    await dropVisitor(t, id);
    clock.now += 9_999;
    expect(await readVisitor(request, at())).toMatchObject({ id });
    clock.now += 1;
    expect(await readVisitor(request, at())).toBeNull();
  });

  it('one who is missing never: the next request finds who was made meanwhile', async () => {
    const token = newToken();
    const request = requestWith(token);
    expect(await readVisitor(request, at())).toBeNull();
    expect(await standingOf(request, at())).toEqual({ state: 'gone' });
    const { id } = await addVisitor(t, site.siteId, { token });
    expect(await readVisitor(request, at())).toMatchObject({ id });
  });

  it('at most 10,000; and nobody changes what is kept', async () => {
    db.madeUp = newId();
    const where = { ...at(), tenantId: db.madeUp };
    const tokens = Array.from({ length: 10_001 }, (_, n) => String(n).padStart(43, '0'));
    const first = await readVisitor(requestWith(tokens[0] as string), where);
    if (first === null) throw new Error('nobody was found');
    first.marketing = false;
    expect(await readVisitor(requestWith(tokens[0] as string), where)).toMatchObject({
      marketing: true,
    });
    for (const token of tokens.slice(1, 10_000)) await readVisitor(requestWith(token), where);
    expect(db.reads).toBe(10_000);
    await readVisitor(requestWith(tokens[0] as string), where);
    expect(db.reads).toBe(10_000);
    await readVisitor(requestWith(tokens[10_000] as string), where);
    await readVisitor(requestWith(tokens[1] as string), where);
    expect(db.reads).toBe(10_001);
    await readVisitor(requestWith(tokens[0] as string), where);
    expect(db.reads).toBe(10_002);
  });
});

describe('a database that is away', () => {
  it('rejects with its own error and is never "gone"', async () => {
    const { id, token } = await addVisitor(t, site.siteId);
    const request = requestWith(token);
    db.down = true;
    await expect(standingOf(request, at())).rejects.toThrow('no answer: tenant');
    await expect(readVisitor(request, at())).rejects.toThrow('no answer: tenant');
    db.down = false;
    expect(await readVisitor(request, at())).toMatchObject({ id });
    // The pages go on with who is remembered; standingOf does not take memory for an answer.
    db.down = true;
    expect(await readVisitor(request, at())).toMatchObject({ id });
    await expect(standingOf(request, at())).rejects.toThrow('no answer: tenant');
    db.down = false;
    expect(await standingOf(request, at())).toMatchObject({ state: 'known' });
  });

  it('a company that is not there is an error too', async () => {
    const where = { ...at(), tenantId: newId() };
    await expect(standingOf(requestWith(newToken()), where)).rejects.toThrow();
  });
});

describe('the signal and the place, beside each basis', () => {
  it.each(BASES)('%s', async (basis) => {
    const { id, token } = await addVisitor(t, site.siteId, { basis });
    const over = basis === 'yes_over_signal';
    const asked = basis !== 'not_asked';
    for (const [headers, state] of [
      [IN_US, 'known'],
      [IN_SE, asked ? 'known' : 'ask'],
      [{}, asked ? 'known' : 'ask'],
      [{ ...IN_US, 'cf-ray': '1' }, asked ? 'known' : 'ask'],
      [{ ...IN_US, ...SIGNAL }, over ? 'known' : 'none'],
      [{ ...IN_SE, ...SIGNAL }, over ? 'known' : 'none'],
    ] as const) {
      const request = requestWith(token, headers);
      const who = await standingOf(request, at());
      expect(who.state, JSON.stringify(headers)).toBe(state);
      if (who.state === 'known') expect(who).toMatchObject({ visitor: { id }, basis });
      // The same from memory: the row is kept, not what this browser said the last time.
      const seen = await readVisitor(request, at());
      expect(seen?.id ?? null, JSON.stringify(headers)).toBe(state === 'known' ? id : null);
    }
  });

  it('who was not asked, on an own domain: only where staff marked it, and only from there', async () => {
    const made = await createTestTenant();
    try {
      const own = await makeSite(made);
      const { token } = await addVisitor(made, own.siteId, { basis: 'not_asked' });
      const where = at(own, made, 'www.bakery.example.test');
      const clock = stillClock();
      expect(await standingOf(requestWith(token, IN_US), where)).toEqual({ state: 'ask' });
      expect(await readVisitor(requestWith(token, IN_US), where)).toBeNull();
      await chooseDirect(made.tenantId, true);
      clock.now += 20_000;
      expect(await standingOf(requestWith(token, IN_US), where)).toMatchObject({ state: 'known' });
      expect(await standingOf(requestWith(token, IN_SE), where)).toEqual({ state: 'ask' });
    } finally {
      await purgeTenant(made.tenantId);
    }
  });

  it('a signal with a cookie whose row is gone is "gone": the cookie has to end', async () => {
    expect(await standingOf(requestWith(newToken(), SIGNAL), at())).toEqual({ state: 'gone' });
  });
});

describe('visitorToken', () => {
  const KEY = 'a-key-of-this-file-only-0123456789abcdef';
  const command = newId();

  it('is the same for the same ticket, another for each tenant, site, command and key', async () => {
    vi.stubEnv('SITES_SIGNING_KEY', KEY);
    const token = visitorToken(at(), command);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(visitorToken(at(site, t, 'www.bakery.example.test'), command)).toBe(token);
    const others = [
      visitorToken(at(sister), command),
      visitorToken(at(site, other), command),
      visitorToken(at(), newId()),
    ];
    vi.stubEnv('SITES_SIGNING_KEY', `${KEY}-next`);
    others.push(visitorToken(at(), command));
    expect(new Set([token, ...others]).size).toBe(5);
    // What it gives is what the reader takes.
    const { id } = await addVisitor(t, site.siteId, { token });
    expect(await standingOf(requestWith(token), at())).toMatchObject({ visitor: { id } });
  });

  it('has a key no other purpose has', () => {
    vi.stubEnv('SITES_SIGNING_KEY', KEY);
    const keys = doorKeys();
    if (keys === null) throw new Error('the door is closed');
    const visitor = keys.visitor();
    const others = [
      keys.ticket,
      keys.digest,
      Buffer.from(keys.proof, 'hex'),
      Buffer.from(keys.proofKey, 'hex'),
      keys.address(Date.now()),
      counterKey(),
    ];
    expect(visitor).toHaveLength(32);
    for (const key of others) expect(key.equals(visitor)).toBe(false);
    const parts = [t.tenantId, site.siteId, command];
    expect(visitorToken(at(), command)).toBe(mac(visitor, parts).toString('base64url'));
  });

  it('without the key there is none, and the error does not say the value', () => {
    for (const value of ['', 'too-short']) {
      vi.stubEnv('SITES_SIGNING_KEY', value);
      expect(() => visitorToken(at(), command)).toThrow('visitorToken needs SITES_SIGNING_KEY');
    }
  });
});
