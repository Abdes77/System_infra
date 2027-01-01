// Two and more entries of one person at the same moment (track TWS8, step S03), worked on by processes
// with connections and a queue of their own: one lead, and nobody waits for ever. The lock of the
// person's keys in `match.ts` is what these cases are for; without it they are red.
// Tenants of this file only.
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { personKeys } from '../../../src/sites/entries/keys.ts';
import { personLock } from '../../../src/sites/entries/match.ts';
import type { EntryInput } from '../../../src/sites/index.ts';
import { outcomesOf } from '../seams-support.ts';
import { EntryRunner } from './entry-runner.ts';
import {
  entriesOf,
  entryOf,
  holding,
  holdingEntry,
  type LeadSide,
  leadSide,
  leadsOf,
  leadsWith,
  send,
  sendAs,
  someone,
  spaced,
  until,
  waitingBehind,
  waitingFor,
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
let others: EntryRunner[] = [];
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  side = await leadSide();
  others = await Promise.all([EntryRunner.start(), EntryRunner.start(), EntryRunner.start()]);
}, 120_000);
afterAll(async () => {
  for (const other of others) await other.kill();
  resetJobs();
  await closeJobsHarness();
  if (side) await purgeTenant(side.t.tenantId);
});

type Person = Partial<EntryInput['person']>;
const full = (person: Person): EntryInput['person'] => ({
  name: 'Anna Example',
  email: null,
  phone: null,
  ...person,
});

/**
 * The entry of `one` stands inside part b, with the locks of its person, and the one of `two` comes:
 * it is seen waiting for the first lock both need. Then the first goes on.
 */
async function atOnce(one: Person, two: Person): Promise<[string, string]> {
  const keysOf = (person: Person) => personKeys(side.t.tenantId, full(person)).sort();
  const shared = keysOf(two).find((key) => keysOf(one).includes(key)) as string;
  const first = await sendAs(side, one);
  // Part b takes the person's locks and then the entry, which somebody else holds.
  const held = await holdingEntry(side, first);
  const here = work(side);
  await until('the first one in part b', async () => (await waitingBehind(side, held.pid)) === 1);
  const second = await sendAs(side, two);
  const there = (others[0] as EntryRunner).run(side);
  await until(
    'the second one at the lock',
    async () => (await waitingFor(side, personLock(side.t.tenantId, shared))) === 1,
  );
  expect(await entryOf(side, second)).toMatchObject({ state: 'received', record_id: null });
  await held.release();
  expect((await here).every((run) => run.outcome === 'done')).toBe(true);
  expect((await there).every((run) => run.outcome === 'done')).toBe(true);
  return [first, second];
}

describe('two entries of one person at the same moment', { timeout: 30_000 }, () => {
  const ways: [string, (who: ReturnType<typeof someone>) => [Person, Person]][] = [
    ['one e-mail', ({ email }) => [{ email }, { email: email.toUpperCase() }]],
    [
      'one number, written in two ways',
      ({ phone }) => [{ phone: spaced(phone) }, { phone: withZeros(phone) }],
    ],
    [
      'both, each written in two ways',
      ({ email, phone }) => [
        { email, phone: withZeros(phone) },
        { email: email.toUpperCase(), phone: spaced(phone) },
      ],
    ],
  ];
  for (const [name, of] of ways) {
    it(`${name}: the second waits and takes the lead of the first`, async () => {
      const before = (await leadsOf(side)).length;
      const [first, second] = await atOnce(...of(someone()));
      const [one, two] = [await entryOf(side, first), await entryOf(side, second)];
      expect(one).toMatchObject({ state: 'done', error_code: null });
      expect(two).toMatchObject({ state: 'done', error_code: null, record_id: one.record_id });
      expect(await leadsOf(side)).toHaveLength(before + 1);
      const sources = (await outcomesOf(side.t)).map((o) => o.source_id);
      for (const id of [first, second]) expect(sources.filter((s) => s === id)).toHaveLength(1);
    });
  }

  it('e-mails and numbers crossed over many entries: no deadlock', async () => {
    const people = [someone(), someone(), someone()];
    for (let round = 0; round < 6; round++) {
      const entries: string[] = [];
      const running: Promise<{ outcome: string }[]>[] = [];
      // Each of four processes gets entries whose e-mail and number are of two people.
      for (const [i, run] of [
        () => work(side),
        ...others.map((o) => () => o.run(side)),
      ].entries()) {
        for (const shift of [0, 1, 2]) {
          entries.push(
            await sendAs(side, {
              email: people[(i + shift) % 3]?.email as string,
              phone: people[(i + 2 * shift + round) % 3]?.phone as string,
            }),
          );
        }
        running.push(run());
      }
      const runs = (await Promise.all(running)).flat();
      runs.push(...(await work(side)));
      expect(runs.filter((run) => run.outcome !== 'done')).toEqual([]);
      const now = await entriesOf(side);
      for (const id of entries) expect(now.find((e) => e.id === id)?.state).toBe('done');
    }
    // Whoever has one of the e-mails has one lead.
    for (const { email } of people) expect((await leadsWith(side, email)).length).toBeLessThan(2);
  });
});

it('50 entries of one new person at once: one lead', async () => {
  const who = someone();
  const [key] = personKeys(side.t.tenantId, { email: who.email, phone: null }) as [string];
  const name = personLock(side.t.tenantId, key);
  const held = await holding(side, (c) =>
    c.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [name]),
  );
  const entries: string[] = [];
  const running: Promise<{ outcome: string }[]>[] = [];
  const runners = [() => work(side), ...others.map((other) => () => other.run(side))];
  for (const [i, run] of runners.entries()) {
    const some = Array.from({ length: i < 2 ? 13 : 12 }, () =>
      send(side, { person: { ...who, phone: null } }),
    );
    entries.push(...(await Promise.all(some)));
    running.push(run());
    await until(`${i + 1} at the lock`, async () => (await waitingFor(side, name)) === i + 1);
  }
  await held.release();
  const runs = (await Promise.all(running)).flat();
  expect(entries).toHaveLength(50);
  expect(runs.filter((run) => run.outcome !== 'done')).toEqual([]);
  const now = (await entriesOf(side)).filter((e) => entries.includes(e.id));
  expect(now.filter((e) => e.state !== 'done')).toEqual([]);
  expect(new Set(now.map((e) => e.record_id)).size).toBe(1);
  expect(await leadsWith(side, who.email)).toHaveLength(1);
  const sources = (await outcomesOf(side.t)).map((o) => o.source_id);
  expect(sources.filter((s) => entries.includes(s))).toHaveLength(50);
}, 60_000);
