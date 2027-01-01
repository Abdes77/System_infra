// K1, what strangers send to a website (track TWS8, step S01a; autobuild/SPEC.md Q45.803): another
// tenant, and another website of the same tenant, can neither read, release, close nor clear an entry,
// also with the very same ids; one command in two tenants is two entries, and one person in two
// tenants has two keys. Within a tenant an entry is named by its id alone, so what holds two of its
// websites apart is what each call names besides: the site of the ticket, of the outcome, of the visitor.
// Tenants of this file only.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clearEntryVisitor, endWithoutLead } from '../../src/sites/entries/store.ts';
import {
  closeEntry,
  consentTakenBack,
  type EntryInput,
  recordSiteOutcome,
  releaseEntry,
  storeEntry,
} from '../../src/sites/index.ts';
import { fakeVisitors } from '../../src/sites/testing.ts';
import { inChange, outcome } from '../sites/seams-support.ts';
import { type MadeSite, makeSite } from '../sites/support.ts';

interface Side extends MadeSite {
  t: TestTenant;
}
let a: Side;
let b: Side;
/** A second website of A. */
let second: Side;
let visitors: ReturnType<typeof fakeVisitors>;
/** One website id and one visitor id in both tenants. */
const siteId = newId();
const visitorId = newId();

beforeAll(async () => {
  const [ta, tb] = await Promise.all([createTestTenant(), createTestTenant()]);
  a = { t: ta, ...(await makeSite(ta, { siteId })) };
  b = { t: tb, ...(await makeSite(tb, { siteId })) };
  second = { t: ta, ...(await makeSite(ta)) };
  visitors = fakeVisitors();
  await visitors.add(siteId, visitorId);
  await visitors.add(second.siteId, visitorId);
});
afterAll(async () => {
  visitors?.restore();
  for (const s of [a, b]) if (s) await purgeTenant(s.t.tenantId);
});

const input = (s: Side, over: Partial<EntryInput> = {}): EntryInput => ({
  site: { tenantId: s.t.tenantId, siteId: s.siteId, host: 'www.example.test' },
  ticket: { command: newId(), versionId: s.versionId, pageKey: 'home', sectionId: 'contact' },
  kind: 'booking',
  reference: null,
  hold: true,
  person: { name: 'Anna Example', email: 'anna@customer.example.test', phone: '+46701234567' },
  answers: [{ label: 'Message', kind: 'message', value: 'Our roof leaks.' }],
  suspect: false,
  visitorId,
  landingUrl: 'https://www.example.test/offer?utm_source=paper&gclid=Click987',
  consent: 'granted',
  ...over,
});
const store = (s: Side, over: Partial<EntryInput> = {}) =>
  inChange(s.t, (tx) => storeEntry(tx, input(s, over)));
type Seen = { id: string; site_id: string; person_keys: string[]; consent: string };
const entries = (s: Side): Promise<Seen[]> =>
  getTenantDb(s.t.tenantId).read((tx) =>
    tx.query<Seen>('select * from tenant.site_entries order by id'),
  );
const booking = (s: Side) =>
  inChange(s.t, (tx) =>
    recordSiteOutcome(tx, outcome(s, { via: 'booking', kind: 'booking' })),
  ).then((made) => made.id);

describe("K1: a website's entries are its own tenant's", () => {
  it('one command in two tenants is two entries, with other keys for the same person', async () => {
    const command = newId();
    const ticket = { ...input(a).ticket, command };
    const mine = await store(a, { ticket });
    const theirs = await store(b, { ticket });
    expect([mine.repeated, theirs.repeated]).toEqual([false, false]);
    expect(mine.entryId).not.toBe(theirs.entryId);
    const keys = async (s: Side, id: string) =>
      (await entries(s)).find((e) => e.id === id)?.person_keys ?? [];
    const [ours, others] = [await keys(a, mine.entryId), await keys(b, theirs.entryId)];
    expect([ours.length, others.length]).toEqual([2, 2]);
    expect(ours.some((key) => others.includes(key))).toBe(false);
  });

  it("A reads, releases, closes, ends and clears nothing of B, with B's ids", async () => {
    const { entryId } = await store(b);
    const theirOutcome = await booking(b);
    const before = await entries(b);
    const seen = await entries(a);
    expect(JSON.stringify(seen)).not.toContain(entryId);
    const none = { code: 'no_entry' };
    const asA = (act: Parameters<typeof inChange<void>>[1]) => inChange(a.t, act);
    await expect(asA((tx) => releaseEntry(tx, entryId, theirOutcome))).rejects.toMatchObject(none);
    const mine = await booking(a);
    await expect(asA((tx) => releaseEntry(tx, entryId, mine))).rejects.toMatchObject(none);
    await expect(asA((tx) => closeEntry(tx, entryId, 'cancelled'))).rejects.toMatchObject(none);
    await expect(
      asA((tx) => endWithoutLead(tx, { id: entryId }, 'lead_gone', { all: true })),
    ).rejects.toMatchObject({ code: 'wrong_state' });
    // The same website id and visitor id in both tenants.
    for (const all of [false, true]) {
      await asA((tx) => clearEntryVisitor(tx, { siteId, visitorId, all }));
      await asA((tx) => consentTakenBack(tx, { siteId, visitorId, all }));
    }
    expect((await entries(a)).every((e) => e.consent === 'denied')).toBe(true);
    // An entry of A with an outcome of B, and one for B's website in A's change.
    const own = await store(a);
    await expect(asA((tx) => releaseEntry(tx, own.entryId, theirOutcome))).rejects.toMatchObject({
      code: 'invalid',
    });
    await expect(inChange(a.t, (tx) => storeEntry(tx, input(b)))).rejects.toMatchObject({
      code: 'invalid',
    });
    const only = await makeSite(b.t);
    await expect(
      store(a, { site: { ...input(a).site, siteId: only.siteId }, visitorId: null }),
    ).rejects.toMatchObject({ code: '23503' });
    expect(await entries(b)).toEqual(before);
  });
});

describe('K1: two websites of one tenant', () => {
  it("one's visitor, outcome and ticket reach no entry of the other", async () => {
    const first = input(a);
    const { entryId } = await inChange(a.t, (tx) => storeEntry(tx, first));
    const before = await entries(a);
    // The visitor of the second website has the same id here.
    for (const all of [false, true]) {
      await inChange(a.t, (tx) => consentTakenBack(tx, { siteId: second.siteId, visitorId, all }));
    }
    const foreign = await booking(second);
    await expect(inChange(a.t, (tx) => releaseEntry(tx, entryId, foreign))).rejects.toMatchObject({
      code: 'invalid',
    });
    // A command that made an entry of the first website tells the second one nothing.
    const error = await store(second, {
      ticket: { ...input(second).ticket, command: first.ticket.command },
    }).catch((e: unknown) => e as Error);
    expect(error).toMatchObject({ code: 'invalid' });
    expect(String(error)).not.toContain(entryId);
    expect(await entries(a)).toEqual(before);

    // Closing the second website's own entry leaves the first one's alone.
    const theirs = await store(second);
    await inChange(a.t, (tx) => closeEntry(tx, theirs.entryId, 'cancelled'));
    expect((await entries(a)).filter((e) => e.site_id === siteId)).toEqual(before);
    await inChange(a.t, async (tx) => releaseEntry(tx, entryId, (await outcomeIn(tx)).id));
    expect((await entries(a)).find((e) => e.id === entryId)).toMatchObject({ state: 'received' });
  });
});

/** An outcome of A's first website, in the change of the caller. */
const outcomeIn = (tx: Parameters<typeof recordSiteOutcome>[0]) =>
  recordSiteOutcome(tx, outcome(a, { via: 'booking', kind: 'booking' }));
