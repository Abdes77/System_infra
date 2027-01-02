// Who a visitor is and what of a visit may be written down (track TWS1, step S05): the defaults
// until TWS3 sets its reader, the cut of a landing address, and the withdrawal with the stand-in of
// the visitor's row, also at the very moment an outcome is written. Tenants of this file only.
import { getTenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  cutLanding,
  onConsentBack,
  recordSiteOutcome,
  registerSites,
  setVisitorNow,
  siteSeamKeys,
  type VisitorTrace,
  visitorNow,
  visitorOf,
} from '../../src/sites/index.ts';
import { FAKE_VISITOR_HEADER, fakeVisitors } from '../../src/sites/testing.ts';
import { inChange, outcome, outcomeById, topicsOf, tracesOf } from './seams-support.ts';
import { type MadeSite, makeSite } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let t: TestTenant;
let site: MadeSite;
let other: MadeSite;

beforeAll(async () => {
  t = await createTestTenant();
  site = await makeSite(t);
  other = await makeSite(t);
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const LANDING = 'https://www.example.test/offer/?utm_source=paper&gclid=Click987#anna';
const CUT = '/offer/?utm_source=paper';
const noTx = {} as TenantWriteTx;
const ref = () => ({ tenantId: t.tenantId, siteId: site.siteId, host: 'www.example.test' });

describe('cutLanding', () => {
  it('keeps the path and the utm values, and nothing else', () => {
    const cases: [string | null, string | null][] = [
      [null, null],
      ['', null],
      [LANDING, CUT],
      [
        '/offer?name=Anna&utm_medium=cpc&UTM_Term=roof+tiles',
        '/offer?utm_medium=cpc&UTM_Term=roof+tiles',
      ],
      ['https://anna:secret@www.example.test', '/'],
      ['https://www.example.test//b/c?x=1', '/b/c'],
      ['//other.example.test/b', '/b'],
      ['/a?utm_=1&utm_anna@customer.example.test=1&xutm_source=2', '/a'],
      ['mailto:anna@customer.example.test', null],
      ['data:text/plain,anna', null],
      ['https://', null],
      ['/caf\u00e9?utm_campaign=\u00e5r', '/caf%C3%A9?utm_campaign=%C3%A5r'],
    ];
    for (const [given, kept] of cases) {
      expect(cutLanding(given), String(given)).toBe(kept);
      expect(cutLanding(kept), `${given} again`).toBe(kept);
    }
  });

  it('keeps at most 2,000 characters, and no half of a value', () => {
    const long = cutLanding(`/${'\u00e5'.repeat(3_000)}?utm_source=paper`) ?? '';
    expect(long.length).toBeGreaterThan(1_990);
    expect(long.length).toBeLessThanOrEqual(2_000);
    expect(long).toMatch(/^\/(%C3|%A5)+$/);
    expect(cutLanding(long)).toBe(long);
    const values = `/a?utm_source=${'x'.repeat(1_990)}&utm_medium=cpc`;
    expect(cutLanding(values)).toBe('/a?utm_medium=cpc');
  });
});

describe('until TWS3 sets its reader and its check', () => {
  /** The seams as a process has them that registered nothing. */
  const fresh = () => {
    vi.resetModules();
    return import('../../src/sites/index.ts');
  };

  it('everybody is nobody, and a trace is never granted', async () => {
    const sites = await fresh();
    expect(await sites.visitorOf(new Request('https://www.example.test/'), ref())).toBeNull();
    const now = (trace: VisitorTrace) => sites.visitorNow(noTx, site.siteId, trace);
    for (const [given, kept] of [
      ['unknown', 'unknown'],
      ['denied', 'denied'],
      ['granted', 'denied'],
    ] as const) {
      expect(await now({ visitorId: null, landingUrl: LANDING, consent: given })).toEqual({
        visitorId: null,
        landingUrl: CUT,
        consent: kept,
      });
      expect(await now({ visitorId: newId(), landingUrl: LANDING, consent: given })).toEqual({
        visitorId: null,
        landingUrl: null,
        consent: 'denied',
      });
    }
  });

  it('taking consent back in a process that registered nothing fails, and does not look done', async () => {
    const sites = await fresh();
    expect(sites.siteSeamKeys()).toEqual([]);
    const who = { siteId: site.siteId, visitorId: newId(), all: true };
    await expect(sites.consentTakenBack(noTx, who)).rejects.toThrow('registerSites()');
    await expect(sites.eraseSitePerson(noTx, newId(), newId())).rejects.toThrow('registerSites()');
  });
});

describe('whoever answers', () => {
  it('nothing is granted without a visitor, and only a visitor who did not refuse keeps the whole address', async () => {
    const restore = fakeVisitors().restore;
    const visitorId = newId();
    try {
      const now = (answer: VisitorTrace) => {
        setVisitorNow(async () => answer);
        return visitorNow(noTx, site.siteId, answer);
      };
      expect(await now({ visitorId: null, landingUrl: LANDING, consent: 'granted' })).toEqual({
        visitorId: null,
        landingUrl: CUT,
        consent: 'denied',
      });
      expect(await now({ visitorId: null, landingUrl: LANDING, consent: 'unknown' })).toEqual({
        visitorId: null,
        landingUrl: CUT,
        consent: 'unknown',
      });
      expect(await now({ visitorId, landingUrl: LANDING, consent: 'denied' })).toEqual({
        visitorId,
        landingUrl: CUT,
        consent: 'denied',
      });
      // Somebody who was not asked: nobody refused, and nobody said yes (TWS3S04).
      const unasked: VisitorTrace = { visitorId, landingUrl: LANDING, consent: 'unknown' };
      expect(await now(unasked)).toEqual(unasked);
      const granted: VisitorTrace = { visitorId, landingUrl: LANDING, consent: 'granted' };
      expect(await now(granted)).toEqual(granted);
      const long = `${LANDING}${'x'.repeat(2_000)}`;
      expect((await now({ ...granted, landingUrl: long })).landingUrl).toBe(CUT);
    } finally {
      restore();
    }
  });
});

describe('fakeVisitors', () => {
  it('is refused in production', () => {
    vi.stubEnv('APP_ENV', 'production');
    expect(() => fakeVisitors()).toThrow('not in production');
  });

  it('knows whom it was given, until it is restored', async () => {
    registerSites();
    const before = siteSeamKeys();
    const visitors = fakeVisitors();
    const visitorId = newId();
    const request = new Request('https://www.example.test/', {
      headers: { [FAKE_VISITOR_HEADER]: visitorId },
    });
    const visitor = { id: visitorId, marketing: true, landingUrl: null };
    const db = getTenantDb(t.tenantId);
    try {
      expect(siteSeamKeys()).toContain('visitor');
      expect(await visitorOf(request, ref())).toBeNull();
      await visitors.add(site.siteId, visitorId);
      expect(await visitorOf(request, ref())).toEqual(visitor);
      expect(await visitorOf(request, { ...ref(), siteId: other.siteId })).toBeNull();
      await visitors.takeBack(db, { siteId: site.siteId, visitorId, all: false });
      expect(await visitorOf(request, ref())).toEqual({ ...visitor, marketing: false });
      const granted: VisitorTrace = { visitorId, landingUrl: LANDING, consent: 'granted' };
      expect(await inChange(t, (tx) => visitorNow(tx, site.siteId, granted))).toEqual({
        visitorId,
        landingUrl: CUT,
        consent: 'denied',
      });
      await visitors.takeBack(db, { siteId: site.siteId, visitorId, all: true });
      expect(await visitorOf(request, ref())).toBeNull();
    } finally {
      visitors.restore();
    }
    expect(siteSeamKeys()).toEqual(before);
    expect(await visitorOf(request, ref())).toBeNull();
  });
});

describe('consent taken back', () => {
  let visitors: ReturnType<typeof fakeVisitors>;
  /** What the line after `outcomes` does: the outcomes are cleared already, the change is open. */
  let lastLine = async (): Promise<void> => {};
  beforeAll(() => {
    visitors = fakeVisitors();
    onConsentBack('test', () => lastLine());
  });
  afterAll(() => visitors.restore());

  const granted = (visitorId: string, of: MadeSite = site) =>
    outcome(of, { visitorId, landingUrl: LANDING, consent: 'granted' });
  const record = (o: ReturnType<typeof outcome>) => inChange(t, (tx) => recordSiteOutcome(tx, o));

  it('clears every outcome of this visitor of this site, and no other', async () => {
    const [mine, neighbour] = [newId(), newId()];
    await visitors.add(site.siteId, mine);
    await visitors.add(site.siteId, neighbour);
    await visitors.add(other.siteId, mine);
    const made = await Promise.all([record(granted(mine)), record(granted(mine))]);
    const kept = [await record(granted(neighbour)), await record(granted(mine, other))];
    const rows = (list: { id: string }[]) => Promise.all(list.map((m) => outcomeById(t, m.id)));
    const [before, keptBefore] = [await rows(made), await rows(kept)];
    expect(before[0]).toMatchObject({ visitor_id: mine, landing: LANDING, consent: 'granted' });
    const back = (all: boolean) =>
      visitors.takeBack(getTenantDb(t.tenantId), { siteId: site.siteId, visitorId: mine, all });

    await back(false);
    const cut = { landing: CUT, consent: 'denied' };
    expect(await rows(made)).toEqual(before.map((r) => ({ ...r, ...cut })));
    await back(true);
    const emptied = { landing: null, consent: 'denied', visitor_id: null };
    expect(await rows(made)).toEqual(before.map((r) => ({ ...r, ...emptied })));
    expect(await rows(kept)).toEqual(keptBefore);
    for (const { id } of made) {
      expect(await topicsOf(t, id)).toEqual(['site.outcome.recorded', 'site.outcome.lead']);
    }
    const text = await tracesOf(t);
    for (const value of [mine, 'example.test', 'utm_source', 'Click987']) {
      expect(text, value).not.toContain(value);
    }
  });

  it.each([
    ['everything', true],
    ['advertising', false],
  ])(
    '%s, 50 rounds at the same moment as outcomes are written: none is left',
    async (_what, all) => {
      let written = 0;
      for (let round = 0; round < 50; round += 1) {
        const visitorId = newId();
        await visitors.add(site.siteId, visitorId);
        const writes = () => [
          record(granted(visitorId)),
          record({ ...granted(visitorId), kind: 'booking', via: 'booking' }),
        ];
        const back = () =>
          visitors.takeBack(getTenantDb(t.tenantId), { siteId: site.siteId, visitorId, all });
        // Who asks first changes from round to round.
        const done = await Promise.all(
          round % 2 === 0 ? [...writes(), back()] : [back(), ...writes()],
        );
        for (const made of done) {
          if (!made) continue;
          written += 1;
          expect(await outcomeById(t, made.id), `round ${round}`).toMatchObject({
            consent: 'denied',
            visitor_id: all ? null : visitorId,
            landing: all ? null : CUT,
          });
        }
      }
      expect(written).toBe(100);
    },
  );

  /** A promise and what fulfils it. */
  const signal = () => {
    let give = (): void => {};
    const given = new Promise<void>((resolve) => {
      give = resolve;
    });
    return { given, give };
  };
  const pause = () => new Promise((resolve) => setTimeout(resolve, 200));

  it('a withdrawal waits for the writer that asked first, and clears what it wrote', async () => {
    const visitorId = newId();
    await visitors.add(site.siteId, visitorId);
    const [written, go] = [signal(), signal()];
    const order: string[] = [];
    const write = inChange(t, async (tx) => {
      const made = await recordSiteOutcome(tx, granted(visitorId));
      written.give();
      await go.given;
      order.push('writer');
      return made;
    });
    await written.given;
    const back = visitors
      .takeBack(getTenantDb(t.tenantId), { siteId: site.siteId, visitorId, all: true })
      .then(() => order.push('withdrawal'));
    await pause();
    expect(order).toEqual([]);
    go.give();
    const { id } = await write;
    await back;
    expect(order).toEqual(['writer', 'withdrawal']);
    expect(await outcomeById(t, id)).toMatchObject({ consent: 'denied', visitor_id: null });
  });

  it('a writer waits for the withdrawal that came first, and finds nobody', async () => {
    const visitorId = newId();
    await visitors.add(site.siteId, visitorId);
    const [cleared, go] = [signal(), signal()];
    lastLine = async () => {
      cleared.give();
      await go.given;
    };
    const back = visitors.takeBack(getTenantDb(t.tenantId), {
      siteId: site.siteId,
      visitorId,
      all: true,
    });
    await cleared.given;
    let wrote = false;
    const write = record(granted(visitorId)).then((made) => {
      wrote = true;
      return made;
    });
    await pause();
    expect(wrote).toBe(false);
    go.give();
    await back;
    lastLine = async () => {};
    const { id } = await write;
    expect(await outcomeById(t, id)).toMatchObject({
      consent: 'denied',
      visitor_id: null,
      landing: null,
    });
  });

  it('a line that fails leaves the outcomes and the visitor as they were', async () => {
    const visitorId = newId();
    await visitors.add(site.siteId, visitorId);
    const { id } = await record(granted(visitorId));
    const before = await outcomeById(t, id);
    const who = { siteId: site.siteId, visitorId, all: true };
    lastLine = () => Promise.reject(new Error('no answer'));
    await expect(visitors.takeBack(getTenantDb(t.tenantId), who)).rejects.toThrow('no answer');
    lastLine = async () => {};
    expect(await outcomeById(t, id)).toEqual(before);
    const later = await record(granted(visitorId));
    expect(await outcomeById(t, later.id)).toMatchObject({ consent: 'granted' });
    await visitors.takeBack(getTenantDb(t.tenantId), who);
    expect(await outcomeById(t, id)).toMatchObject({ consent: 'denied', visitor_id: null });
  });
});
