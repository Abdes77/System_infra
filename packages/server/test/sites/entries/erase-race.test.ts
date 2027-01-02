// An erasure at the same moment as everything else that touches the entries of a person (track TWS8,
// step S05), over two connections and 200 times each, begun before and after one another: the job that
// makes the lead together with a withdrawal and a deletion, a withdrawal over the same ten entries,
// the deletion of the record, and the release of a booking. Nothing waits for ever, and nothing of
// the person is left. Tenants of this file only.
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import {
  forgetLeadEntries,
  registerSiteEntryCleanJobs,
  SITES_ENTRIES_FORGET_JOB,
} from '../../../src/sites/entries/clean-job.ts';
import { entryHooks, registerSiteEntryJobs } from '../../../src/sites/entries/job.ts';
import { recordSiteOutcome, releaseEntry } from '../../../src/sites/index.ts';
import { registerSitesJobs } from '../../../src/sites/jobs.ts';
import { fakeVisitors } from '../../../src/sites/testing.ts';
import { inChange, outcome, outcomesOf } from '../seams-support.ts';
import { EMPTY, erase, jobContext, type Planted, plant } from './erase-support.ts';
import {
  behind,
  entriesOf,
  entryOf,
  holdingEntry,
  LANDING,
  type LeadSide,
  leadSide,
  leadStore,
  send,
  someone,
  staffLead,
  until,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const ROUNDS = 200;
/** Workspaces side by side: each has its own rows and locks. */
const SIDES = 4;
let sides: LeadSide[] = [];
let visitors: ReturnType<typeof fakeVisitors>;
beforeAll(async () => {
  resetJobs();
  // What else reacts to a record has no part in this and would take most of the time.
  registerSitesJobs();
  registerSiteEntryJobs();
  registerSiteEntryCleanJobs();
  visitors = fakeVisitors();
  sides = await Promise.all(Array.from({ length: SIDES }, () => leadSide()));
}, 60_000);
afterEach(() => {
  delete entryHooks.at;
});
afterAll(async () => {
  visitors?.restore();
  resetJobs();
  await closeJobsHarness();
  for (const side of sides) await purgeTenant(side.t.tenantId);
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Runs `round` for 0 to 199, each workspace its share, one after the other. */
const rounds = (round: (side: LeadSide, i: number) => Promise<void>): Promise<unknown> =>
  Promise.all(
    sides.map(async (side, n) => {
      for (let i = n; i < ROUNDS; i += SIDES) await round(side, i);
    }),
  );
/** Both at once, the one or the other first by a few milliseconds; what went wrong is thrown. */
async function atOnce(i: number, acts: readonly (() => Promise<unknown>)[]): Promise<void> {
  const ended = await Promise.allSettled(
    acts.map(async (act, n) => {
      await pause((i * (2 * n + 1)) % 6);
      await act();
    }),
  );
  const wrong = ended.filter((end) => end.status === 'rejected').map((end) => end.reason);
  expect(wrong, `round ${i}`).toEqual([]);
}
async function visitorOf(side: LeadSide): Promise<string> {
  const visitorId = newId();
  await visitors.add(side.site.siteId, visitorId);
  return visitorId;
}
const takeBack = (side: LeadSide, visitorId: string, all: boolean): Promise<void> =>
  visitors.takeBack(side.db, { siteId: side.site.siteId, visitorId, all });
const remove = async (side: LeadSide, id: string): Promise<void> =>
  (await leadStore(side)).remove(side.ids.typeId, id, { expectedVersion: 1 });
const isEmpty = (entry: object): boolean => {
  const said = entry as Record<string, unknown>;
  return Object.entries(EMPTY).every(
    ([key, value]) => JSON.stringify(said[key]) === JSON.stringify(value),
  );
};

it('200 rounds: the job, an erasure, a withdrawal and a deletion, all on one person', async () => {
  const [side] = sides as [LeadSide];
  type Round = { i: number; visitorId: string; leadId: string | null };
  const given = new Map<string, Round>();
  const prepare = async (i: number): Promise<void> => {
    const who = someone();
    // In every second round the lead is there, else the entry makes one.
    const leadId = i % 2 === 0 ? (await staffLead(side, { email: who.email })).id : null;
    const visitorId = await visitorOf(side);
    const entryId = await send(side, {
      person: who,
      visitorId,
      landingUrl: LANDING,
      consent: 'granted',
    });
    given.set(entryId, { i, visitorId, leadId });
  };
  for (let i = 0; i < ROUNDS; i += 4) await Promise.all([0, 1, 2, 3].map((n) => prepare(i + n)));
  const wrong: unknown[] = [];
  const started = new Set<string>();
  let last: Promise<unknown> = Promise.resolve();
  entryHooks.at = async (seam, entryId) => {
    const round = given.get(entryId);
    if (!round) return;
    // The places of a workspace at the database are few: one round after the other.
    if (seam === 'a') await last;
    const { i, visitorId } = round;
    // A lead this entry makes can be erased from c on; one that is there at any time.
    const at = round.leadId === null ? (['c', 'd'] as const) : (['a', 'b', 'c', 'd'] as const);
    if (seam !== at[(i >> 1) % at.length] || started.has(entryId)) return;
    started.add(entryId);
    const leadId = round.leadId ?? ((await entryOf(side, entryId)).record_id as string);
    const late = (ms: number, act: () => Promise<unknown>) =>
      pause(ms)
        .then(act)
        .catch((error: unknown) => wrong.push(error));
    last = Promise.all([
      late(i % 7, () => erase(side, leadId)),
      late((i * 3) % 11, () => takeBack(side, visitorId, i % 3 === 0)),
      ...(i % 5 === 0 ? [late((i * 5) % 13, () => remove(side, leadId))] : []),
    ]);
    await pause(i % 5);
  };
  const runs = await work(side);
  await last;
  runs.push(...(await work(side)));
  expect(wrong).toEqual([]);
  expect(started.size).toBe(ROUNDS);
  expect(runs.filter((run) => run.outcome !== 'done')).toEqual([]);

  const entries = (await entriesOf(side)).filter((e) => given.has(e.id));
  expect(entries).toHaveLength(ROUNDS);
  // Deleted first, the lead is no longer there to say whose the other entries are; the rest is empty.
  const left = entries.filter((e) => !isEmpty(e));
  expect(left.filter((e) => (given.get(e.id) as Round).i % 5 !== 0)).toEqual([]);
  expect(left.filter((e) => e.consent !== 'denied' || e.landing !== null)).toEqual([]);
  // Both ends came up: before d, and after it.
  expect(new Set(entries.map((e) => e.state))).toEqual(new Set(['failed', 'done']));
  const gone = new Set(entries.filter(isEmpty).map((e) => e.id));
  for (const o of (await outcomesOf(side.t)).filter((one) => gone.has(one.source_id))) {
    expect(o).toMatchObject({
      record_id: null,
      lead_record_id: null,
      visitor_id: null,
      landing: null,
      consent: 'denied',
    });
  }
}, 240_000);

/** Who waits for the session `pid`, and who waits for those. */
async function waitingAt(side: LeadSide, pid: number): Promise<number> {
  const first = await behind(side, pid);
  const next = await Promise.all(first.map((one) => behind(side, one)));
  return new Set([...first, ...next.flat()]).size;
}

/**
 * Lets `acts` go in this order and together: each stands in line at the entry, which somebody else
 * holds, before the next one comes. What went wrong is thrown.
 */
async function inLine(
  side: LeadSide,
  i: number,
  entryId: string,
  acts: readonly (() => Promise<void>)[],
): Promise<void> {
  const held = await holdingEntry(side, entryId);
  const running: Promise<void>[] = [];
  for (const act of acts) {
    const waiting = (await waitingAt(side, held.pid)) + 1;
    running.push(act());
    await until('the next one at the entry', async () => {
      return (await waitingAt(side, held.pid)) === waiting;
    });
  }
  await held.release();
  const wrong = (await Promise.allSettled(running)).filter((end) => end.status === 'rejected');
  expect(wrong, `round ${i}`).toEqual([]);
}

it('200 rounds: a withdrawal over the same ten entries, the lead’s own with the later ids', async () => {
  await rounds(async (side, i) => {
    const who = someone();
    const [lead, visitorId] = await Promise.all([staffLead(side, who), visitorOf(side)]);
    const ids = Array.from({ length: 10 }, () => newId()).sort();
    // First the lead's and then those found by key would be: from the last to the first.
    const given = ids.map(
      (id, n): Planted =>
        n < 5
          ? { id, person: who, visitorId }
          : { id, person: who, visitorId, state: 'done', recordId: lead.id },
    );
    await plant(side, given);
    // Both stand at the first of the ten before either has it, in every second round the withdrawal in
    // front: whoever had taken the later ones already would now hold what the other needs.
    const acts = [() => takeBack(side, visitorId, i % 3 === 0), () => erase(side, lead.id)];
    if (i % 2 === 1) acts.reverse();
    await inLine(side, i, ids[0] as string, acts);
    const mine = (await entriesOf(side)).filter((e) => ids.includes(e.id));
    expect(mine).toHaveLength(10);
    expect(mine.filter((e) => !isEmpty(e))).toEqual([]);
  });
}, 120_000);

it('200 rounds: the lead deleted, and its job, at the same time as the erasure', async () => {
  await rounds(async (side, i) => {
    const who = someone();
    const lead = await staffLead(side, who);
    const ids = await plant(side, [
      { person: who, state: 'done', recordId: lead.id },
      { person: who, recordId: lead.id, makes: true },
      { person: who, state: 'done', recordId: lead.id },
    ]);
    const payload = { typeId: side.ids.typeId, id: lead.id };
    await atOnce(i, [
      () => erase(side, lead.id),
      async () => {
        await remove(side, lead.id);
        await forgetLeadEntries(jobContext(side, SITES_ENTRIES_FORGET_JOB, payload));
      },
      // It meets the erasure itself, not only its end: the record is not what this one waits for.
      () => forgetLeadEntries(jobContext(side, SITES_ENTRIES_FORGET_JOB, payload)),
    ]);
    const mine = (await entriesOf(side)).filter((e) => ids.includes(e.id));
    expect(mine.map((e) => e.state)).toEqual(
      ids.toSorted().map((id) => (id === ids[1] ? 'failed' : 'done')),
    );
    expect(mine.filter((e) => !isEmpty(e))).toEqual([]);
  });
}, 120_000);

it('200 rounds: a booking released at the same time as the erasure', async () => {
  const first = { released: 0, erased: 0 };
  await rounds(async (side, i) => {
    const who = someone();
    const [lead, visitorId] = await Promise.all([staffLead(side, who), visitorOf(side)]);
    const seen = { visitorId, landingUrl: LANDING, consent: 'granted' as const };
    const entryId = await send(side, { kind: 'booking', hold: true, person: who, ...seen });
    const given = outcome(side.site, { via: 'booking', kind: 'booking', ...seen });
    const acts = [
      () => erase(side, lead.id),
      () =>
        inChange(side.t, async (tx) => {
          const { id } = await recordSiteOutcome(tx, given);
          await releaseEntry(tx, entryId, id);
        }),
    ];
    // Who is first when both start at once is up to the machine: on a slow one it was the release 200
    // times. So in every fifth round of a workspace they stand in line, by turns in both orders.
    const turn = Math.floor(i / SIDES) % 10;
    if (turn % 5 !== 0) await atOnce(i, acts);
    else await inLine(side, i, entryId, turn === 0 ? acts : acts.toReversed());
    const entry = await entryOf(side, entryId);
    expect(isEmpty(entry)).toBe(true);
    expect(entry).toMatchObject({ state: 'failed', error_code: 'person_erased' });
    const [booked] = (await outcomesOf(side.t)).filter((o) => o.source_id === given.sourceId);
    // Whichever was first, the visit is gone from the outcome: with the erasure, or with the release.
    expect(booked).toMatchObject({
      record_id: given.recordId,
      lead_record_id: null,
      visitor_id: null,
      landing: null,
      consent: 'denied',
    });
    const erasedFirst = entry.outcome_id === null;
    if (turn % 5 === 0) expect(erasedFirst, `round ${i}`).toBe(turn === 0);
    if (erasedFirst) first.erased += 1;
    else first.released += 1;
  });
  expect(first.released).toBeGreaterThan(0);
  expect(first.erased).toBeGreaterThan(0);
  for (const side of sides) {
    await work(side);
    const left = (await outcomesOf(side.t)).filter((o) => o.via === 'booking');
    expect(left.filter((o) => o.lead_record_id !== null)).toEqual([]);
  }
}, 120_000);
