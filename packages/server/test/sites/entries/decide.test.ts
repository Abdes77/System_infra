// A person's decision about an entry at the same moment as everything else that touches it (track TWS8,
// step S04n; autobuild/SPEC.md Q45.804, Q45.806), over connections of their own and 200 times each:
// accepting, discarding and the job `sites.entry`, which is also stopped between fixing and making the
// lead; and both beside an erasure and the deletion of what is over. One of them wins: of what was
// discarded there is never a lead, from the fixing on it can be discarded no more, nobody waits for ever
// and nothing else goes wrong. Tenants of this file only.
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanSiteEntries, SITES_ENTRIES_CLEAN_JOB } from '../../../src/sites/entries/clean-job.ts';
import { acceptEntry, discardEntry, EntryKeptError } from '../../../src/sites/entries/decide.ts';
import { entryHooks, registerSiteEntryJobs } from '../../../src/sites/entries/job.ts';
import { registerSiteEntryTellJob } from '../../../src/sites/entries/tell.ts';
import { registerSites } from '../../../src/sites/register.ts';
import { erase, jobContext } from './erase-support.ts';
import {
  actor,
  entriesOf,
  entryOf,
  holdingEntry,
  type LeadSide,
  leadSide,
  leadsWith,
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

const ROUNDS = 200;
/** Workspaces side by side: each has its own rows and locks. */
const SIDES = 4;
let sides: LeadSide[] = [];
beforeAll(async () => {
  resetJobs();
  registerSites();
  registerSiteEntryJobs();
  registerSiteEntryTellJob();
  sides = await Promise.all(Array.from({ length: SIDES }, () => leadSide()));
}, 60_000);
afterEach(() => {
  delete entryHooks.at;
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  for (const side of sides) await purgeTenant(side.t.tenantId);
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const rounds = (round: (side: LeadSide, i: number) => Promise<void>): Promise<unknown> =>
  Promise.all(
    sides.map(async (side, n) => {
      for (let i = n; i < ROUNDS; i += SIDES) await round(side, i);
    }),
  );

type Said = 'done' | 'not_found' | EntryKeptError['code'];
/** What a decision came to; every other error is one of the test. */
async function said(act: Promise<unknown>): Promise<Said> {
  try {
    await act;
    return 'done';
  } catch (error) {
    if (error instanceof NotFoundError) return 'not_found';
    if (error instanceof EntryKeptError) return error.code;
    throw error;
  }
}
const accept = ({ db }: LeadSide, id: string) => said(acceptEntry(db, actor, id));
const discard = ({ db }: LeadSide, id: string) => said(discardEntry(db, actor, id));
const isThere = async (side: LeadSide, id: string): Promise<boolean> =>
  (await entriesOf(side)).some((entry) => entry.id === id);

describe('200 rounds', { timeout: 120_000 }, () => {
  it('accepted, discarded and worked on at once: a lead exactly where it was not discarded', async () => {
    const count: Record<string, number> = {};
    await rounds(async (side, i) => {
      const who = someone();
      const id = await send(side, { person: who, suspect: true });
      const [, accepted, discarded] = await Promise.all([
        pause((i * 5) % 7).then(() => work(side)),
        pause(i % 6).then(() => accept(side, id)),
        pause((i * 3) % 11).then(() => discard(side, id)),
      ]);
      await work(side);
      const leads = (await leadsWith(side, who.email)).length;
      expect(['done', 'not_found'], `round ${i}`).toContain(accepted);
      if (discarded === 'done') {
        expect([i, leads, await isThere(side, id)]).toEqual([i, 0, false]);
      } else {
        expect(['site_entry_in_work', 'site_entry_done'], `round ${i}`).toContain(discarded);
        expect([i, accepted, leads]).toEqual([i, 'done', 1]);
        expect(await entryOf(side, id)).toMatchObject({ state: 'done', error_code: null });
      }
      count[discarded] = (count[discarded] ?? 0) + 1;
    });
    expect(count.done).toBeGreaterThan(0);
  });

  it('discarded at each step of the job, which is also stopped there: from the fixing on it stays', async () => {
    type Round = { seam: 'a' | 'b' | 'c' | 'd'; stop: boolean; side: LeadSide; said?: Said };
    const given = new Map<string, Round>();
    let waiting: Promise<Said> | undefined;
    entryHooks.at = async (seam, id) => {
      const round = given.get(id);
      if (!round || round.seam !== seam || round.said !== undefined) return;
      if (seam === 'd') {
        // Part d holds the entry: the discard waits for it.
        round.said = 'done';
        waiting = discard(round.side, id).then((end) => {
          round.said = end;
          return end;
        });
        await pause(5);
      } else {
        round.said = await discard(round.side, id);
      }
      if (round.stop) throw new Error('stopped');
    };
    const wanted = { a: 'done', b: 'site_entry_in_work', c: 'site_entry_in_work' } as const;
    for (const [n, side] of sides.entries()) {
      for (let i = n; i < ROUNDS; i += SIDES) {
        const seam = (['a', 'b', 'c', 'd'] as const)[(i >> 2) % 4] as Round['seam'];
        // The transaction of d is rolled back by a stop, and then the discard finds it in work.
        const round: Round = { seam, stop: (i >> 4) % 2 === 0, side };
        const who = someone();
        const id = await send(side, { person: who });
        given.set(id, round);
        await work(side);
        await waiting;
        const leads = (await leadsWith(side, who.email)).length;
        if (seam === 'd') {
          expect(round.said).toBe(round.stop ? 'site_entry_in_work' : 'site_entry_done');
        } else {
          expect([i, round.said]).toEqual([i, wanted[seam]]);
        }
        expect([i, leads]).toEqual([i, seam === 'a' ? 0 : 1]);
        expect(await isThere(side, id)).toBe(seam !== 'a');
      }
    }
  });

  it('beside an erasure and the deletion of what is over: no lead, no deadlock, nothing else', async () => {
    await rounds(async (side, i) => {
      const who = someone();
      const lead = await staffLead(side, { email: who.email });
      const ids = await Promise.all(
        [0, 1, 2].map(() => send(side, { person: who, suspect: true })),
      );
      const clean = () =>
        cleanSiteEntries(jobContext(side, SITES_ENTRIES_CLEAN_JOB), {
          now: new Date(Date.now() + 40 * 86_400_000),
        });
      const ends = await Promise.all([
        pause(i % 5).then(async () => {
          await erase(side, lead.id);
          return 'done' as const;
        }),
        pause((i * 3) % 7).then(() => accept(side, ids[0] as string)),
        pause((i * 5) % 6).then(() => discard(side, ids[1] as string)),
        pause((i * 7) % 8).then(() => discard(side, ids[2] as string)),
        pause((i * 11) % 9).then(async () => {
          if (i % 2 === 0) await clean();
          return 'done' as const;
        }),
      ]);
      for (const end of ends) expect(['done', 'not_found'], `round ${i}`).toContain(end);
      await work(side);
      for (const id of ids.slice(1)) expect(await isThere(side, id)).toBe(false);
      // Accepted before the erasure saw it, it was erased as a waiting one; never a second lead.
      expect((await leadsWith(side, who.email)).length, `round ${i}`).toBeLessThanOrEqual(1);
    });
  });
});

it('the one that comes second waits for the first and judges what that one left', async () => {
  const [side] = sides as [LeadSide];
  const id = await send(side, { suspect: true });
  const held = await holdingEntry(side, id);
  const first = discard(side, id);
  await until('the discard', async () => (await waitingBehind(side, held.pid)) === 1);
  const second = accept(side, id);
  await pause(50);
  await held.release();
  expect([await first, await second]).toEqual(['done', 'not_found']);
});
