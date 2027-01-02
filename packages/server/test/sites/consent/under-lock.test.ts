// What of a visit still holds (TWS3S04; spec "Contracts", `visitorUnderLock`): the stricter of the
// trace and the visitor's row, which stays locked until the change ends; and that a process that
// registered the seams asks exactly this, in `visitorOf`, `visitorNow` and `recordSiteOutcome`. Apart
// from reader.test.ts because a change takes no wrapped database. Tenants of this file only.
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { visitorUnderLock } from '../../../src/sites/consent/visitors.ts';
import {
  recordSiteOutcome,
  registerSites,
  type VisitorTrace,
  visitorNow,
  visitorOf,
} from '../../../src/sites/index.ts';
import { inChange, outcome, outcomeById } from '../seams-support.ts';
import { type MadeSite, makeSite } from '../support.ts';
import { addVisitor, dropVisitor, requestWith } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const LANDING = 'https://www.example.test/offer?utm_source=paper&gclid=Click987';
const CUT = '/offer?utm_source=paper';
const BASES = ['yes', 'yes_over_signal', 'not_asked'] as const;

let t: TestTenant;
let other: TestTenant;
let site: MadeSite;
let sister: MadeSite;
beforeAll(async () => {
  [t, other] = await Promise.all([createTestTenant(), createTestTenant()]);
  site = await makeSite(t);
  sister = await makeSite(t);
  // The very same site id in the other company.
  await makeSite(other, { siteId: site.siteId });
});
afterAll(async () => {
  for (const made of [t, other]) if (made) await purgeTenant(made.tenantId);
});

describe('visitorUnderLock', () => {
  const trace = (visitorId: string | null, consent: VisitorTrace['consent']): VisitorTrace => ({
    visitorId,
    landingUrl: LANDING,
    consent,
  });
  const GONE = { visitorId: null, landingUrl: null, consent: 'denied' };

  it('answers the stricter of the trace and the row', async () => {
    for (const basis of BASES) {
      const yes = await addVisitor(t, site.siteId, { basis });
      const no = await addVisitor(t, site.siteId, { basis, marketing: false });
      const unasked = basis === 'not_asked';
      for (const [consent, holds] of [
        ['granted', unasked ? 'unknown' : 'granted'],
        ['unknown', 'unknown'],
        ['denied', 'denied'],
      ] as const) {
        const now = (id: string) =>
          inChange(t, (tx) => visitorUnderLock(tx, site.siteId, trace(id, consent)));
        expect(await now(yes.id), `${basis}, ${consent}`).toEqual({
          visitorId: yes.id,
          landingUrl: holds === 'denied' ? CUT : LANDING,
          consent: holds,
        });
        expect(await now(no.id), `${basis} without advertising, ${consent}`).toEqual({
          visitorId: no.id,
          landingUrl: CUT,
          consent: 'denied',
        });
      }
    }
  });

  it('nobody, and one of another site or company or who is gone', async () => {
    const { id } = await addVisitor(t, site.siteId);
    const now = (tenant: TestTenant, siteId: string, visitorId: string | null) =>
      inChange(tenant, (tx) => visitorUnderLock(tx, siteId, trace(visitorId, 'granted')));
    expect(await now(t, site.siteId, null)).toEqual(trace(null, 'granted'));
    expect(await now(t, sister.siteId, id)).toEqual(GONE);
    expect(await now(other, site.siteId, id)).toEqual(GONE);
    expect(await now(t, site.siteId, newId())).toEqual(GONE);
    await dropVisitor(t, id);
    expect(await now(t, site.siteId, id)).toEqual(GONE);
  });

  it('holds the row: a withdrawal waits for the writer, and a writer for the withdrawal', async () => {
    const { id } = await addVisitor(t, site.siteId);
    const order: string[] = [];
    let go = (): void => {};
    const asked = new Promise<void>((resolve) => {
      go = resolve;
    });
    let looked = (): void => {};
    const locked = new Promise<void>((resolve) => {
      looked = resolve;
    });
    const write = inChange(t, async (tx) => {
      const held = await visitorUnderLock(tx, site.siteId, trace(id, 'granted'));
      looked();
      await asked;
      order.push('writer');
      return held;
    });
    await locked;
    const drop = dropVisitor(t, id).then(() => order.push('withdrawal'));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(order).toEqual([]);
    go();
    expect(await write).toEqual(trace(id, 'granted'));
    await drop;
    expect(order).toEqual(['writer', 'withdrawal']);

    // The other way round: advertising is being taken back, and its change is still open.
    const second = await addVisitor(t, site.siteId);
    let wrote = false;
    const after = await withConn('client', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        `update tenant.site_visitors set marketing = false
          where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, second.id],
      );
      const waits = inChange(t, (tx) =>
        visitorUnderLock(tx, site.siteId, trace(second.id, 'granted')),
      ).then((held) => {
        wrote = true;
        return held;
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(wrote).toBe(false);
      await c.query('commit');
      return { held: await waits };
    });
    expect(after.held).toEqual({ visitorId: second.id, landingUrl: CUT, consent: 'denied' });
  });
});

describe('registered', () => {
  it('is what the pages and every writer of a trace ask', async () => {
    registerSites();
    const [yes, unasked, stats] = [
      await addVisitor(t, site.siteId, { landing: LANDING }),
      await addVisitor(t, site.siteId, { basis: 'not_asked' }),
      await addVisitor(t, site.siteId, { marketing: false }),
    ];
    const ref = { tenantId: t.tenantId, siteId: site.siteId, host: 'www.example.test' };
    expect(await visitorOf(requestWith(yes.token), ref)).toEqual({
      id: yes.id,
      marketing: true,
      landingUrl: LANDING,
    });
    for (const [visitorId, consent, landing] of [
      [yes.id, 'granted', LANDING],
      [unasked.id, 'unknown', LANDING],
      [stats.id, 'denied', CUT],
    ] as const) {
      const given = { visitorId, landingUrl: LANDING, consent: 'granted' } as const;
      expect(await inChange(t, (tx) => visitorNow(tx, site.siteId, given))).toEqual({
        visitorId,
        landingUrl: landing,
        consent,
      });
      const { id } = await inChange(t, (tx) => recordSiteOutcome(tx, outcome(site, given)));
      expect(await outcomeById(t, id)).toMatchObject({ visitor_id: visitorId, landing, consent });
    }
  });
});
