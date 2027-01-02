// What a person sent is gone when the person is erased, and when the lead is deleted (track TWS8, step
// S05; autobuild/SPEC.md Q45.809): before, between the parts of and after the job that makes the lead;
// whose entries an erasure finds, and which it leaves; that an emptied entry is at rest; the order
// of its locks. The same at the same moment, 200 times: ./erase-race.test.ts. Tenants of this file only.
import { writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { EntriesMovedError } from '../../../src/sites/entries/erase.ts';
import { entryHooks, SITES_RESUME_JOB } from '../../../src/sites/entries/job.ts';
import { closeEntry, recordSiteOutcome, releaseEntry } from '../../../src/sites/index.ts';
import { fakeVisitors } from '../../../src/sites/testing.ts';
import { inChange, outcome, outcomeById, outcomesOf } from '../seams-support.ts';
import {
  EMPTY,
  emptyRecord,
  erase,
  expectErased,
  idsOf,
  type Planted,
  plant,
} from './erase-support.ts';
import {
  auditOf,
  changing,
  entriesOf,
  entryOf,
  holdingEntry,
  LANDING,
  type LeadSide,
  leadSide,
  leadStore,
  leadsOf,
  leadsWith,
  send,
  sendAs,
  someone,
  spaced,
  staffLead,
  until,
  waitingBehind,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let side: LeadSide;
let visitors: ReturnType<typeof fakeVisitors>;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  visitors = fakeVisitors();
  side = await leadSide();
}, 60_000);
afterEach(() => {
  delete entryHooks.at;
});
afterAll(async () => {
  visitors?.restore();
  resetJobs();
  await closeJobsHarness();
  if (side) await purgeTenant(side.t.tenantId);
});

/** What a visitor leaves who said yes to everything. */
async function visit() {
  const visitorId = newId();
  await visitors.add(side.site.siteId, visitorId);
  return { visitorId, landingUrl: LANDING, consent: 'granted' as const };
}
const remove = async (id: string): Promise<void> => {
  const lead = await (await leadStore(side)).get(side.ids.typeId, id);
  await (await leadStore(side)).remove(side.ids.typeId, id, {
    expectedVersion: lead?.version as number,
  });
};
const outcomesFrom = async (entryId: string) =>
  (await outcomesOf(side.t)).filter((o) => o.source_id === entryId);
/** Whatever could still work on an entry does: its own job, again, and the daily walk. */
async function expectAtRest(entryId: string): Promise<void> {
  const before = await entryOf(side, entryId);
  const said = await auditOf(side, entryId);
  const outcomes = await outcomesOf(side.t);
  await inChange(side.t, async (tx) => {
    await writeEvent(tx, { topic: 'job.sites.entry', payload: { entryId } });
    await writeEvent(tx, { topic: `job.${SITES_RESUME_JOB}`, payload: {} });
  });
  const runs = await work(side);
  // The one that was asked for, and none the walk queued.
  expect(runs.filter((run) => run.outcome !== 'done')).toEqual([]);
  expect(runs).toHaveLength(1);
  expect(await entryOf(side, entryId)).toEqual(before);
  expect(await auditOf(side, entryId)).toEqual(said);
  expect(await outcomesOf(side.t)).toEqual(outcomes);
}

describe('an erasure and the job of the entry', { timeout: 30_000 }, () => {
  it('before it: the entry has ended, and no lead is made', async () => {
    const who = someone();
    const lead = await staffLead(side, { email: who.email });
    const entryId = await send(side, { person: who, ...(await visit()) });
    await erase(side, lead.id);
    await expectErased(side, entryId);
    expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
    await expectErased(side, entryId);
    expect(await leadsWith(side, who.phone)).toEqual([]);
    expect(await outcomesFrom(entryId)).toEqual([]);
    await expectAtRest(entryId);
  });

  for (const seam of ['a', 'b', 'c'] as const) {
    it(`after ${seam}, of a lead it was joined to`, async () => {
      const who = someone();
      const lead = await staffLead(side, { email: who.email });
      let ran = false;
      entryHooks.at = async (now) => {
        if (now !== seam || ran) return;
        ran = true;
        await erase(side, lead.id);
      };
      const entryId = await send(side, { person: who, ...(await visit()) });
      expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
      expect(ran).toBe(true);
      delete entryHooks.at;
      await expectErased(side, entryId);
      expect(await outcomesFrom(entryId)).toEqual([]);
      // The phone was the entry's alone: no lead got it.
      expect(await leadsWith(side, who.phone)).toEqual([]);
      await expectAtRest(entryId);
    });
  }

  it('after b, while it is making its own lead: none is made', async () => {
    const who = someone();
    let fixed = '';
    entryHooks.at = async (now, entryId) => {
      if (now !== 'b') return;
      fixed = (await entryOf(side, entryId)).record_id as string;
      // Staff typed the same person at that moment, and that lead is erased.
      await erase(side, (await staffLead(side, { email: who.email })).id);
    };
    const entryId = await send(side, { person: who });
    expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
    expect(fixed).not.toBe('');
    await expectErased(side, entryId);
    expect(await auditOf(side, fixed)).toEqual([]);
    expect(await leadsWith(side, who.phone)).toEqual([]);
  });

  it('after c, of the lead it has just made', async () => {
    const who = someone();
    let ran = false;
    entryHooks.at = async (now, entryId) => {
      if (now !== 'c' || ran) return;
      ran = true;
      await erase(side, (await entryOf(side, entryId)).record_id as string);
    };
    const entryId = await send(side, { person: who, ...(await visit()) });
    expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
    expect(ran).toBe(true);
    await expectErased(side, entryId);
    expect(await outcomesFrom(entryId)).toEqual([]);
    await expectAtRest(entryId);
  });

  it('while d holds the lead: it waits, and empties what d wrote', async () => {
    const who = someone();
    const lead = await staffLead(side, { email: who.email });
    let erasing: Promise<void> | undefined;
    let ended = false;
    entryHooks.at = async (now) => {
      if (now !== 'd' || erasing) return;
      erasing = erase(side, lead.id).finally(() => {
        ended = true;
      });
      erasing.catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(ended).toBe(false);
    };
    const entryId = await send(side, { person: who, ...(await visit()) });
    expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
    expect(erasing).toBeDefined();
    await erasing;
    await expectErased(side, entryId, 'done');
    expect(await outcomesFrom(entryId)).toMatchObject([
      { record_id: null, lead_record_id: null, visitor_id: null, landing: null, consent: 'denied' },
    ]);
  });

  it('after it: done stays done, with nothing of the person', async () => {
    const who = someone();
    const entryId = await send(side, { person: who, ...(await visit()) });
    await work(side);
    const before = await entryOf(side, entryId);
    expect(before).toMatchObject({ state: 'done', consent: 'granted' });
    await erase(side, before.record_id as string);
    // Nothing else of it changed.
    expect(await entryOf(side, entryId)).toEqual({ ...before, ...EMPTY });
    await expectAtRest(entryId);
  });
});

describe('a booking or an order of an erased person', { timeout: 30_000 }, () => {
  for (const suspect of [false, true]) {
    it(`held${suspect ? ' and suspect' : ''}: it ends, and releasing it brings nothing back`, async () => {
      const who = someone();
      const lead = await staffLead(side, { email: who.email });
      const seen = await visit();
      const entryId = await send(side, {
        kind: 'booking',
        hold: true,
        suspect,
        person: who,
        ...seen,
      });
      await erase(side, lead.id);
      await expectErased(side, entryId);
      const before = await entryOf(side, entryId);
      // The booking still knows the visit it came with, and its outcome is recorded with it.
      const given = outcome(side.site, { via: 'booking', kind: 'booking', ...seen });
      const { id } = await inChange(side.t, async (tx) => {
        const made = await recordSiteOutcome(tx, given);
        await releaseEntry(tx, entryId, made.id);
        return made;
      });
      expect(await entryOf(side, entryId)).toEqual(before);
      expect(await work(side)).toEqual([]);
      expect(await outcomeById(side.t, id)).toMatchObject({
        record_id: given.recordId,
        state: 'counted',
        lead_record_id: null,
        visitor_id: null,
        landing: null,
        consent: 'denied',
      });
      await inChange(side.t, (tx) => closeEntry(tx, entryId, 'not_booked'));
      await expectErased(side, entryId);
      await expectAtRest(entryId);
    });
  }

  it('released and waiting for its lead: the visit goes from its outcome too', async () => {
    const who = someone();
    const lead = await staffLead(side, { email: who.email });
    const seen = await visit();
    const entryId = await send(side, { kind: 'order', hold: true, person: who, ...seen });
    const given = outcome(side.site, {
      via: 'shop',
      kind: 'sale',
      typeId: null,
      amount: { minor: 12_300, currency: 'SEK' },
      ...seen,
    });
    const { id } = await inChange(side.t, async (tx) => {
      const made = await recordSiteOutcome(tx, given);
      await releaseEntry(tx, entryId, made.id);
      return made;
    });
    expect(await outcomeById(side.t, id)).toMatchObject({ landing: LANDING, consent: 'granted' });
    await erase(side, lead.id);
    await work(side);
    await expectErased(side, entryId);
    expect(await outcomeById(side.t, id)).toMatchObject({
      record_id: given.recordId,
      amount_minor: '12300',
      lead_record_id: null,
      visitor_id: null,
      landing: null,
      consent: 'denied',
    });
    await expectAtRest(entryId);
  });
});

describe('whose entries an erasure finds', { timeout: 30_000 }, () => {
  /** One entry of each sort with an address or a number of this person. */
  const waiting = (email: string, phone: string): Planted[] => [
    { person: { email }, suspect: true },
    { person: { email: email.toUpperCase() } },
    { person: { phone: spaced(phone) } },
    { person: { email }, state: 'failed' },
    { person: { phone }, state: 'held', kind: 'booking' },
  ];

  it('the keys of the record: a lead staff typed, and nothing of it is done', async () => {
    const who = someone();
    const lead = await staffLead(side, who);
    const other = await staffLead(side, someone());
    const [suspect, ...rest] = await plant(side, waiting(who.email, who.phone));
    const [stranger, doneWithAnother] = await plant(side, [
      { person: someone() },
      { person: who, state: 'done', recordId: other.id },
    ]);
    const before = await entriesOf(side);
    await erase(side, lead.id, { after: emptyRecord(side, lead.id) });
    const left = await entriesOf(side);
    expect(left.map((e) => e.id)).not.toContain(suspect);
    for (const id of rest) {
      expect(left.find((e) => e.id === id)).toMatchObject({ ...EMPTY, state: 'failed' });
    }
    // One that ended before keeps how it ended.
    expect(left.filter((e) => rest.includes(e.id)).map((e) => e.error_code)).toEqual([
      'person_erased',
      'person_erased',
      null,
      'person_erased',
    ]);
    for (const id of [stranger, doneWithAnother]) {
      expect(left.find((e) => e.id === id)).toEqual(before.find((e) => e.id === id));
    }
  });

  it('of a record that is emptied first they stay: why the caller comes here before', async () => {
    const who = someone();
    const lead = await staffLead(side, who);
    const ids = await plant(side, waiting(who.email, who.phone));
    const before = (await entriesOf(side)).filter((e) => ids.includes(e.id));
    await erase(side, lead.id, { after: emptyRecord(side, lead.id), first: true });
    expect((await entriesOf(side)).filter((e) => ids.includes(e.id))).toEqual(before);
  });

  it('the keys of its entries: an address the record never had', async () => {
    const who = someone();
    const second = someone();
    const lead = await staffLead(side, { email: who.email });
    // Sent with the lead's address and a number, and then with the number alone.
    const [done, waits] = await plant(side, [
      { person: { email: who.email, phone: second.phone }, state: 'done', recordId: lead.id },
      // It has the number of the erased person and another address: gone as well.
      { person: { email: second.email, phone: second.phone } },
    ]);
    await erase(side, lead.id);
    await expectErased(side, done as string, 'done');
    await expectErased(side, waits as string);
  });

  it('a record of another type has no keys here', async () => {
    const who = someone();
    const lead = await staffLead(side, who);
    const [id] = await plant(side, [{ person: who }]);
    await erase(side, lead.id, { typeId: newId() });
    expect((await entryOf(side, id as string)).answers).not.toBeNull();
    await erase(side, lead.id);
  });

  it('a second erasure finds what came while the first was open', async () => {
    const who = someone();
    const lead = await staffLead(side, who);
    let late = '';
    await erase(side, lead.id, {
      after: async () => {
        late = await send(side, { person: who });
      },
    });
    await work(side);
    expect(await entryOf(side, late)).toMatchObject({ state: 'done', record_id: lead.id });
    await erase(side, lead.id);
    await expectErased(side, late, 'done');
  });
});

describe('the locks of an erasure', { timeout: 30_000 }, () => {
  /** Starts an erasure that waits for the entry `heldId`, does `meanwhile`, and lets it go on. */
  async function erasingBehind(
    leadId: string,
    heldId: string,
    meanwhile: () => Promise<unknown>,
  ): Promise<unknown> {
    const held = await holdingEntry(side, heldId);
    const ended = erase(side, leadId).then(
      () => 'erased',
      (error: unknown) => error,
    );
    await until(
      'the erasure at the entry',
      async () => (await waitingBehind(side, held.pid)) === 1,
    );
    await meanwhile();
    await held.release();
    return ended;
  }

  it('one that comes behind the last is locked too, one in front of it fails the change', async () => {
    const who = someone();
    const lead = await staffLead(side, who);
    const [low, first, behind] = [newId(), newId(), newId()].sort() as [string, string, string];
    await plant(side, [{ id: first, person: who }]);
    expect(
      await erasingBehind(lead.id, first, () => plant(side, [{ id: behind, person: who }])),
    ).toBe('erased');
    await expectErased(side, first);
    await expectErased(side, behind);

    const again = newId();
    await plant(side, [{ id: again, person: who }]);
    const error = await erasingBehind(lead.id, again, () =>
      plant(side, [{ id: low, person: who }]),
    );
    expect(error).toBeInstanceOf(EntriesMovedError);
    expect(error).toMatchObject({ code: 'entries_moved' });
    // Nothing of it stands, and the whole change again does it.
    expect((await entryOf(side, again)).answers).not.toBeNull();
    await erase(side, lead.id);
    await expectErased(side, again);
    await expectErased(side, low);
  });

  it('one that is done with another lead while it waits is left alone', async () => {
    const who = someone();
    const lead = await staffLead(side, who);
    const other = await staffLead(side, someone());
    const [id] = (await plant(side, [{ person: who }])) as [string];
    const held = await changing(side, (tx) =>
      tx.query(
        `update tenant.site_entries set state = 'done', type_id = $3::uuid, record_id = $4::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, side.ids.typeId, other.id],
      ),
    );
    const erasing = erase(side, lead.id);
    await until('the erasure at it', async () => (await waitingBehind(side, held.pid)) === 1);
    await held.release();
    await erasing;
    expect(await entryOf(side, id)).toMatchObject({ state: 'done', record_id: other.id });
    expect((await entryOf(side, id)).answers).not.toBeNull();
  });
});

describe('a deleted lead', { timeout: 30_000 }, () => {
  it('takes its entries with it, and no other', async () => {
    const who = someone();
    const entryId = await send(side, { person: who, ...(await visit()) });
    await work(side);
    const before = await entryOf(side, entryId);
    const [suspect, other] = await plant(side, [
      { person: who, suspect: true },
      { person: someone(), state: 'done', recordId: (await staffLead(side, someone())).id },
    ]);
    await remove(before.record_id as string);
    await work(side);
    expect(await entryOf(side, entryId)).toEqual({ ...before, ...EMPTY });
    for (const id of [suspect, other]) {
      expect((await entryOf(side, id as string)).answers).not.toBeNull();
    }
    const said = await auditOf(side, before.record_id as string);
    expect(said.filter((action) => action === 'site.entries.forget')).toHaveLength(1);
    await expectAtRest(entryId);
  });

  it('a record without an entry costs one read: nothing is written', async () => {
    const lead = await staffLead(side, someone());
    await remove(lead.id);
    await work(side);
    expect(await auditOf(side, lead.id)).not.toContain('site.entries.forget');
  });

  it('ends the entry that made it, and leaves one that was about to join it to its job', async () => {
    const who = someone();
    const lead = await staffLead(side, { email: who.email });
    const [maker, joins] = (await plant(side, [
      { person: { email: who.email }, recordId: lead.id, makes: true },
      { person: who, recordId: lead.id },
    ])) as [string, string];
    await remove(lead.id);
    await work(side);
    expect(await entryOf(side, maker)).toMatchObject({
      ...EMPTY,
      state: 'failed',
      error_code: 'lead_gone',
    });
    // Nobody has seen this enquiry yet: it gets a lead of its own.
    expect((await entryOf(side, joins)).answers).not.toBeNull();
    await inChange(side.t, (tx) =>
      writeEvent(tx, { topic: 'job.sites.entry', payload: { entryId: joins } }),
    );
    await work(side);
    const [made, ...more] = await leadsWith(side, who.email);
    expect(more).toEqual([]);
    expect(await entryOf(side, joins)).toMatchObject({ state: 'done', record_id: made?.id });
  });
});

it('a workspace that binds nothing: the entries of the lead are found, and by their keys the others', async () => {
  const own = await leadSide({ bound: false });
  try {
    const who = someone();
    const lead = await staffLead(own, who);
    const waits = await sendAs(own, who);
    // Nothing says which field is the address: only entries of the lead itself are found.
    await erase(own, lead.id);
    expect((await entryOf(own, waits)).answers).not.toBeNull();
    const [done] = await plant(own, [{ person: who, state: 'done', recordId: lead.id }]);
    await erase(own, lead.id);
    await expectErased(own, done as string, 'done');
    await expectErased(own, waits);
    expect(await idsOf(own)).toHaveLength(2);
    expect(await leadsOf(own)).toHaveLength(1);
  } finally {
    await purgeTenant(own.t.tenantId);
  }
}, 30_000);
