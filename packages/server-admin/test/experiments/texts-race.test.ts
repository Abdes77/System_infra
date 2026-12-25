// Two changes of the words in use of one group at once (TAB6S05a): they end in one order, and each
// says rightly what was there before it. The only cases of `textApply` that must commit, so the file
// is in `ALONE_FILES` of vitest.config.ts; everything else is in texts.test.ts. It clears what an
// earlier run left, begins each case clean and leaves the texts clean.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Json, TestVersion } from '@erp/experiments';
import { TEXT_KIND, type TextGroup, textGroup, textVersion } from '@erp/server/experiments';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { textApply } from '../../src/experiments/texts.ts';
import { deleteTests } from './platform-home.ts';

const TRIAL = 'mail.trial_ending';
const BUILT_IN = { versionId: null };
const idOf = (state: Json | undefined) => (state as { versionId: string | null }).versionId;

const wording = (heading: string): TestVersion => ({
  key: 'b',
  ...(textVersion(textGroup(TRIAL) as TextGroup, {
    'billingMail.trial_ending.heading': { en: heading },
  }) as unknown as { ref: string; content: Json }),
  droppedAt: null,
  dropCode: null,
});
/** Letters only: a run of digits could be a telephone number. */
const RUN = newId()
  .slice(-10)
  .replace(/\d/g, (digit) => 'ghijklmnop'[Number(digit)] as string);
const FIRST = wording(`The first wording of the race ${RUN}`);
const SECOND = wording(`The second wording of the race ${RUN}`);

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
async function clean(): Promise<void> {
  const open = await sql(
    `select id::text as id from platform.experiments
      where kind = $1 and state not in ('draft', 'ended')`,
    [TEXT_KIND],
  );
  await deleteTests(open.map((row) => row.id as string));
  await sql('delete from platform.texts_in_use');
  await sql('delete from platform.text_versions');
}
beforeEach(clean);
afterAll(clean);

const apply = (tx: SqlRunner, version: TestVersion) =>
  textApply.apply(tx, { subject: TRIAL, version, testId: null });
const inTx = <T>(fn: (tx: SqlRunner) => Promise<T>) => authDb('admin').transaction(fn);
const pointer = async () =>
  (
    await sql(
      'select version_id::text as "versionId" from platform.texts_in_use where group_key = $1',
      [TRIAL],
    )
  )[0]?.versionId;
/** Which of the two wordings are stored. */
const storedOnes = async () =>
  (
    await sql('select sha256 from platform.text_versions where sha256 = any($1::text[])', [
      [FIRST.ref, SECOND.ref],
    ])
  ).map((row) => row.sha256);

class Broken extends Error {}
const pidOf = async (tx: SqlRunner) =>
  (await tx.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid;

/** In an object, because a promise that is answered would be waited for. */
interface Beside {
  change: ReturnType<typeof apply>;
}

/**
 * Applies `version` in a transaction of its own while `tx` is open, and answers once that one waits
 * for `tx`. It looks at these two sessions alone: another run may wait for the same row.
 */
async function applyBeside(tx: SqlRunner, version: TestVersion): Promise<Beside> {
  const own = await pidOf(tx);
  let other: number | undefined;
  const change = inTx(async (beside) => {
    other = await pidOf(beside);
    return apply(beside, version);
  });
  // A refusal is for the caller, once the first has ended.
  change.catch(() => {});
  await vi.waitFor(
    async () => {
      expect(other).toBeDefined();
      const [row] = await sql('select $1::int = any(pg_blocking_pids($2::int)) as waits', [
        own,
        other,
      ]);
      expect(row?.waits).toBe(true);
    },
    { timeout: 4_000, interval: 20 },
  );
  return { change };
}

/**
 * Applies `one` and, before its transaction ends, `two` in another: the first ends only once the
 * second waits for it. With `breaks` the first is rolled back.
 */
async function race(one: TestVersion, two: TestVersion, breaks = false) {
  let second: Beside | undefined;
  const first = await inTx(async (tx) => {
    const change = await apply(tx, one);
    second = await applyBeside(tx, two);
    if (breaks) throw new Broken();
    return change;
  }).catch((error: unknown) => {
    if (error instanceof Broken) return null;
    throw error;
  });
  return { first, second: await (second as Beside).change };
}

it('the second waits for the first and finds its wording, also when the group has no row yet', async () => {
  const { first, second } = await race(FIRST, SECOND);
  expect(first?.before).toMatchObject(BUILT_IN);
  expect(second.before).toEqual(first?.after);
  expect(await pointer()).toBe(idOf(second.after));
  // Now the row is there.
  const again = await race(FIRST, SECOND);
  expect(again.first?.before).toEqual(second.after);
  expect(idOf(again.first?.after)).toBe(idOf(first?.after));
  expect(again.second.before).toEqual(again.first?.after);
  expect(idOf(again.second.after)).toBe(idOf(second.after));
  expect(await pointer()).toBe(idOf(second.after));
});

it('the second waits already when the first has only read what is in use', async () => {
  const { after } = await inTx((tx) => apply(tx, SECOND));
  let second: Beside | undefined;
  const first = await inTx((tx) =>
    apply(
      {
        ...tx,
        // The first stands still between its look at the pointer and its first change.
        query: async (text, params) => {
          if (!second && text.includes('insert into platform.text_versions')) {
            second = await applyBeside(tx, SECOND);
          }
          return tx.query(text, params);
        },
      },
      FIRST,
    ),
  );
  expect(first.before).toEqual(after);
  const last = await (second as unknown as Beside).change;
  expect(last.before).toEqual(first.after);
  expect(idOf(last.after)).toBe(idOf(after));
  expect(await pointer()).toBe(idOf(after));
});

it('the same words twice at once are one row, and two changes', async () => {
  const { first, second } = await race(FIRST, FIRST);
  expect(first?.before).toMatchObject(BUILT_IN);
  expect(second.before).toEqual(first?.after);
  expect(idOf(second.after)).toBe(idOf(first?.after));
  expect(second.after).not.toEqual(first?.after);
  expect(await storedOnes()).toEqual([FIRST.ref]);
});

it('a first one that breaks is as if it never was', async () => {
  const { first, second } = await race(FIRST, SECOND, true);
  expect(first).toBeNull();
  expect(second.before).toMatchObject(BUILT_IN);
  expect(await pointer()).toBe(idOf(second.after));
  expect(await storedOnes()).toEqual([SECOND.ref]);
});

it('two that start together end in one order', async () => {
  const changes = await Promise.all([FIRST, SECOND].map((v) => inTx((tx) => apply(tx, v))));
  const early = changes.find(({ before }) => idOf(before) === null);
  const late = changes.find((change) => change !== early);
  expect(late?.before).toEqual(early?.after);
  expect(await pointer()).toBe(idOf(late?.after));
});
