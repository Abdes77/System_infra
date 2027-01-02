// A consent taken back, and a visitor erased, while the job works on the entry (track TWS8, step S03;
// board order 1294): before d, while d waits for the visitor's row, and while d holds it; with a lead
// deleted at the same time, 200 times. No entry and no outcome says `granted` or names the visitor
// afterwards, no outcome names a lead that is gone, and nothing waits for ever.
// Tenants of this file only.
import type { TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { entryHooks, registerSiteEntryJobs } from '../../../src/sites/entries/job.ts';
import { onConsentBack } from '../../../src/sites/index.ts';
import { registerSitesJobs } from '../../../src/sites/jobs.ts';
import { fakeVisitors } from '../../../src/sites/testing.ts';
import { outcomesOf } from '../seams-support.ts';
import {
  entriesOf,
  entryOf,
  LANDING,
  type LeadSide,
  leadSide,
  leadStore,
  leadsOf,
  send,
  someone,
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

const CUT = '/offer?utm_source=paper';
let side: LeadSide;
let visitors: ReturnType<typeof fakeVisitors>;
/** The last line of a withdrawal: entries and outcomes are cleared, the change is open. */
let lastLine = async (_tx: TenantWriteTx): Promise<void> => {};

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  visitors = fakeVisitors();
  onConsentBack('test', (tx) => lastLine(tx));
  side = await leadSide();
}, 60_000);
afterEach(() => {
  delete entryHooks.at;
  lastLine = async () => {};
});
afterAll(async () => {
  visitors?.restore();
  resetJobs();
  await closeJobsHarness();
  if (side) await purgeTenant(side.t.tenantId);
});

/** An entry of a visitor who said yes to everything. */
async function sendVisited(email?: string): Promise<{ entryId: string; visitorId: string }> {
  const visitorId = newId();
  await visitors.add(side.site.siteId, visitorId);
  const who = someone();
  const entryId = await send(side, {
    person: { ...who, email: email ?? who.email },
    visitorId,
    landingUrl: LANDING,
    consent: 'granted',
  });
  return { entryId, visitorId };
}
const takeBack = (visitorId: string, all: boolean): Promise<void> =>
  visitors.takeBack(side.db, { siteId: side.site.siteId, visitorId, all });

const outcomeOf = async (entryId: string) => {
  const found = (await outcomesOf(side.t)).filter((o) => o.source_id === entryId);
  expect(found).toHaveLength(1);
  return found[0];
};
/** What is left of the visit: with `all` nothing but that it is denied. */
async function expectDenied(entryId: string, visitorId: string, all: boolean): Promise<void> {
  expect(await entryOf(side, entryId)).toMatchObject({
    state: 'done',
    consent: 'denied',
    visitor_id: all ? null : visitorId,
    landing: null,
  });
  expect(await outcomeOf(entryId)).toMatchObject({
    consent: 'denied',
    visitor_id: all ? null : visitorId,
    landing: all ? null : CUT,
  });
}

describe('the visit of an entry', { timeout: 30_000 }, () => {
  it('goes to the outcome as it is when nobody takes anything back', async () => {
    const { entryId, visitorId } = await sendVisited();
    await work(side);
    expect(await entryOf(side, entryId)).toMatchObject({
      state: 'done',
      consent: 'granted',
      visitor_id: visitorId,
      landing: null,
    });
    expect(await outcomeOf(entryId)).toMatchObject({
      consent: 'granted',
      visitor_id: visitorId,
      landing: LANDING,
    });
  });

  for (const all of [false, true]) {
    const what = all ? 'the person erased' : 'the consent taken back';
    for (const seam of ['a', 'b', 'c'] as const) {
      it(`${what} after ${seam}`, async () => {
        const { entryId, visitorId } = await sendVisited();
        let ran = false;
        entryHooks.at = async (now) => {
          if (now !== seam || ran) return;
          ran = true;
          await takeBack(visitorId, all);
        };
        expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
        expect(ran).toBe(true);
        await expectDenied(entryId, visitorId, all);
      });
    }

    it(`${what} while d waits for the visitor's row`, async () => {
      const { entryId, visitorId } = await sendVisited();
      let back: Promise<void> = Promise.resolve();
      let waited = false;
      entryHooks.at = async (now) => {
        if (now !== 'c' || waited) return;
        await new Promise<void>((cleared, failed) => {
          lastLine = async (tx) => {
            const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
            cleared();
            await until(
              'd at the row of the visitor',
              async () => (await waitingBehind(side, own?.pid as number)) === 1,
            );
            waited = true;
          };
          back = takeBack(visitorId, all);
          back.catch(failed);
        });
      };
      expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
      await back;
      expect(waited).toBe(true);
      await expectDenied(entryId, visitorId, all);
    });

    it(`${what} while d holds the visitor's row: it waits, and clears what d wrote`, async () => {
      const { entryId, visitorId } = await sendVisited();
      let back: Promise<void> | undefined;
      let ended = false;
      entryHooks.at = async (now) => {
        if (now !== 'd' || back) return;
        back = takeBack(visitorId, all).finally(() => {
          ended = true;
        });
        back.catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(ended).toBe(false);
      };
      expect((await work(side)).map((run) => run.outcome)).toEqual(['done']);
      expect(back).toBeDefined();
      await back;
      await expectDenied(entryId, visitorId, all);
    });
  }
});

it('200 rounds: the consent taken back and the lead deleted at the same time as d', async () => {
  const ROUNDS = 200;
  // What else reacts to a record has no part in this and would take most of the time.
  resetJobs();
  registerSitesJobs();
  registerSiteEntryJobs();
  const store = await leadStore(side);
  const rounds = new Map<string, { visitorId: string; leadId: string; i: number }>();
  const prepare = async (i: number): Promise<void> => {
    const { email } = someone();
    const lead = await staffLead(side, { email });
    const { entryId, visitorId } = await sendVisited(email);
    rounds.set(entryId, { visitorId, leadId: lead.id, i });
  };
  for (let i = 0; i < ROUNDS; i += 4) await Promise.all([0, 1, 2, 3].map((n) => prepare(i + n)));
  const wrong: unknown[] = [];
  const started = new Set<string>();
  let last: Promise<unknown> = Promise.resolve();
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  entryHooks.at = async (seam, entryId) => {
    const round = rounds.get(entryId);
    if (!round) return;
    // The places of a workspace at the database are few: one round after the other.
    if (seam === 'a') await last;
    // In every second round they begin once d has its locks, else right before it.
    if (seam !== (round.i % 2 === 0 ? 'c' : 'd') || started.has(entryId)) return;
    started.add(entryId);
    const { visitorId, leadId, i } = round;
    const late = (ms: number, act: () => Promise<unknown>) =>
      pause(ms)
        .then(act)
        .catch((error: unknown) => wrong.push(error));
    last = Promise.all([
      late(i % 7, () => takeBack(visitorId, i % 3 === 0)),
      late((i * 3) % 11, () => store.remove(side.ids.typeId, leadId, { expectedVersion: 1 })),
    ]);
    await pause(i % 5);
  };
  const runs = await work(side);
  await last;
  // What the deletions of the last rounds started: `sites.forget` empties their outcomes.
  runs.push(...(await work(side)));
  expect(wrong).toEqual([]);
  expect(started.size).toBe(ROUNDS);
  expect(runs.filter((run) => run.outcome !== 'done')).toEqual([]);

  const entries = (await entriesOf(side)).filter((e) => rounds.has(e.id));
  expect(entries).toHaveLength(ROUNDS);
  expect(entries.filter((e) => e.state !== 'done').map((e) => e.error_code)).toEqual([]);
  expect(entries.filter((e) => e.consent !== 'denied' || e.landing !== null)).toEqual([]);
  const there = new Set((await leadsOf(side)).map((lead) => lead.id));
  const outcomes = (await outcomesOf(side.t)).filter((o) => rounds.has(o.source_id));
  expect(outcomes).toHaveLength(ROUNDS);
  for (const o of outcomes) {
    expect(o.consent).toBe('denied');
    if (o.record_id !== null) expect(there.has(o.record_id)).toBe(true);
    if (o.lead_record_id !== null) expect(there.has(o.lead_record_id)).toBe(true);
    if ((rounds.get(o.source_id)?.i as number) % 3 === 0) expect(o.visitor_id).toBeNull();
  }
}, 240_000);
