// When the number alone finds a lead (track TWS8, step S04n; autobuild/SPEC.md Q45.804): only when the
// entry or the lead has no e-mail, or both have the same one. With two different e-mails they are two
// people who share a number, and a new lead is made. So for a lead that is there and for one another
// entry is making. Everything runs through the queue's own runner. Tenants of this file only.
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { entryHooks } from '../../../src/sites/entries/job.ts';
import { EntryRunner } from './entry-runner.ts';
import {
  entriesOf,
  entryOf,
  type LeadSide,
  leadSide,
  leadsOf,
  sendAs,
  someone,
  spaced,
  staffLead,
  withZeros,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let side: LeadSide;
let other: EntryRunner;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  side = await leadSide();
  other = await EntryRunner.start();
}, 60_000);
afterEach(() => {
  delete entryHooks.at;
});
afterAll(async () => {
  await other?.kill();
  resetJobs();
  await closeJobsHarness();
  if (side) await purgeTenant(side.t.tenantId);
});

type Person = Parameters<typeof sendAs>[1];
/** The lead of what this person sends, and how many leads were made for it. */
async function leadOf(person: Person): Promise<{ lead: string | null; made: number }> {
  const before = (await leadsOf(side)).length;
  const id = await sendAs(side, person);
  await work(side);
  const entry = await entryOf(side, id);
  expect(entry).toMatchObject({ state: 'done', error_code: null });
  return { lead: entry.record_id, made: (await leadsOf(side)).length - before };
}

describe('a lead that is there', { timeout: 30_000 }, () => {
  it('another e-mail on both: a new lead, and the old one keeps its values', async () => {
    const [one, two] = [someone(), someone()];
    const lead = await staffLead(side, one);
    const got = await leadOf({ email: two.email, phone: spaced(one.phone) });
    expect(got.made).toBe(1);
    expect(got.lead).not.toBe(lead.id);
    const now = (await leadsOf(side)).find(({ id }) => id === lead.id);
    expect(now).toMatchObject({ version: lead.version, values: lead.values });
    // The new one has both, so the next time the e-mail finds it.
    expect(await leadOf({ email: two.email, phone: one.phone })).toEqual({
      lead: got.lead,
      made: 0,
    });
  });

  it('no e-mail on the entry, or none on the lead: it is that lead', async () => {
    const [one, two, three] = [someone(), someone(), someone()];
    const withEmail = await staffLead(side, one);
    expect(await leadOf({ phone: withZeros(one.phone) })).toEqual({ lead: withEmail.id, made: 0 });
    const without = await staffLead(side, { name: 'Bea Example', phone: two.phone });
    expect(await leadOf({ email: three.email, phone: two.phone })).toEqual({
      lead: without.id,
      made: 0,
    });
  });

  it('the same e-mail in capitals: it is that lead', async () => {
    const one = someone();
    const lead = await staffLead(side, one);
    const got = await leadOf({ email: one.email.toUpperCase(), phone: one.phone });
    expect(got).toEqual({ lead: lead.id, made: 0 });
  });

  it('several with the number: those with another e-mail drop out, of the rest the one changed last', async () => {
    const { phone } = someone();
    const mine = someone().email;
    const none = await staffLead(side, { name: 'None', phone });
    const other = await staffLead(side, { name: 'Other', phone, email: someone().email });
    // The newest has another e-mail: it is passed over for the one without.
    expect(await leadOf({ email: mine, phone })).toEqual({ lead: none.id, made: 0 });
    const newer = await staffLead(side, { name: 'Newer', phone });
    expect(await leadOf({ email: mine, phone })).toEqual({ lead: newer.id, made: 0 });
    // The right e-mail comes before any number.
    const right = await staffLead(side, { name: 'Right', phone, email: mine });
    await staffLead(side, { name: 'Newest', phone });
    expect(await leadOf({ email: mine, phone })).toEqual({ lead: right.id, made: 0 });
    // Without an e-mail nobody drops out.
    const last = await staffLead(side, { name: 'Last', phone, email: someone().email });
    expect(await leadOf({ phone })).toEqual({ lead: last.id, made: 0 });
    expect(other.id).not.toBe(last.id);
  });
});

describe('a lead another entry is making', { timeout: 30_000 }, () => {
  /**
   * The first entry stands between fixing its lead and making it while a second process works on the
   * second. Whether both have the same lead then.
   */
  async function beside(first: Person, second: Person): Promise<boolean> {
    const one = await sendAs(side, first);
    let two: string | null = null;
    entryHooks.at = async (seam, entryId) => {
      if (seam !== 'b' || entryId !== one || two !== null) return;
      expect((await entryOf(side, one)).record_id).not.toBeNull();
      two = await sendAs(side, second);
      await other.run(side);
    };
    await work(side);
    const entries = [await entryOf(side, one), await entryOf(side, two ?? '')];
    expect(entries.map(({ state }) => state)).toEqual(['done', 'done']);
    return entries[0]?.record_id === entries[1]?.record_id;
  }

  it('has another e-mail: two leads', async () => {
    const [one, two] = [someone(), someone()];
    expect(await beside(one, { email: two.email, phone: one.phone })).toBe(false);
  });
  it('has none, or the sender has none: one lead', async () => {
    const [one, two, three] = [someone(), someone(), someone()];
    expect(await beside({ phone: one.phone }, { email: two.email, phone: one.phone })).toBe(true);
    expect(await beside(three, { phone: three.phone })).toBe(true);
  });
});

describe('two entries with one number and two e-mails at the same moment', () => {
  it('two leads, and nobody waits for ever', { timeout: 60_000 }, async () => {
    for (let round = 0; round < 10; round += 1) {
      const [one, two] = [someone(), someone()];
      const before = (await leadsOf(side)).length;
      const ids = await Promise.all([
        sendAs(side, one),
        sendAs(side, { email: two.email, phone: withZeros(one.phone) }),
      ]);
      const runs = (await Promise.all([work(side), other.run(side)])).flat();
      expect(runs.every(({ outcome }) => outcome === 'done')).toBe(true);
      const entries = (await entriesOf(side)).filter(({ id }) => ids.includes(id));
      expect(entries.map(({ state }) => state)).toEqual(['done', 'done']);
      expect(new Set(entries.map(({ record_id }) => record_id)).size).toBe(2);
      expect((await leadsOf(side)).length - before).toBe(2);
    }
  });
});
