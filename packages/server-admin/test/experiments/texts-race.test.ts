// Two changes of the words in use of one group at once (TAB6S05a): they end in one order, and each
// says rightly what was there before it. The only cases of `textApply` that must commit, so the file
// is in `ALONE_FILES` of vitest.config.ts; everything else is in texts.test.ts. It clears what an
// earlier run left, begins each case clean and leaves the texts clean.
import { authDb, type SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { Json, TestVersion } from '@erp/experiments';
import { TEXT_KIND, type TextGroup, textGroup, textVersion } from '@erp/server/experiments';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { textApply } from '../../src/experiments/texts.ts';
import { deleteTests } from './platform-home.ts';

const TRIAL = 'mail.trial_ending';
const BUILT_IN = { versionId: null };

const wording = (heading: string): TestVersion => ({
  key: 'b',
  ...(textVersion(textGroup(TRIAL) as TextGroup, {
    'billingMail.trial_ending.heading': { en: heading },
  }) as unknown as { ref: string; content: Json }),
  droppedAt: null,
  dropCode: null,
});
const FIRST = wording('The first wording of the race');
const SECOND = wording('The second wording of the race');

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
  (await sql('select version_id::text as "versionId", rev from platform.texts_in_use'))[0];

class Broken extends Error {}
/** Waits until another connection waits for the transaction `tx`. */
async function waitedFor(tx: SqlRunner): Promise<void> {
  const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
  await vi.waitFor(
    async () =>
      expect(
        await sql('select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))', [
          own?.pid,
        ]),
      ).toHaveLength(1),
    { timeout: 4_000, interval: 20 },
  );
}
/**
 * Applies `one` and, before its transaction ends, `two` in another: the first ends only once the
 * second waits for it. With `breaks` the first is rolled back.
 */
async function race(one: TestVersion, two: TestVersion, breaks = false) {
  let second: ReturnType<typeof apply> | undefined;
  const first = await inTx(async (tx) => {
    const change = await apply(tx, one);
    second = inTx((other) => apply(other, two));
    // A refusal is for the caller, once the first has ended.
    second.catch(() => {});
    await waitedFor(tx);
    if (breaks) throw new Broken();
    return change;
  }).catch((error: unknown) => {
    if (error instanceof Broken) return null;
    throw error;
  });
  return { first, second: await (second as ReturnType<typeof apply>) };
}

it('the second waits for the first and finds its wording, also when the group has no row yet', async () => {
  const { first, second } = await race(FIRST, SECOND);
  expect(first?.before).toEqual(BUILT_IN);
  expect(second.before).toEqual(first?.after);
  expect(await pointer()).toMatchObject(second.after as object);
  // Now the row is there.
  const again = await race(FIRST, SECOND);
  expect(again.first).toEqual({ before: second.after, after: first?.after });
  expect(again.second).toEqual(second);
  expect(await pointer()).toMatchObject(second.after as object);
});

it('the second waits already when the first has only read what is in use', async () => {
  const { after } = await inTx((tx) => apply(tx, SECOND));
  let second: ReturnType<typeof apply> | undefined;
  const first = await inTx((tx) =>
    apply(
      {
        ...tx,
        // The first stands still between its look at the pointer and its first change.
        query: async (text, params) => {
          if (!second && text.includes('insert into platform.text_versions')) {
            second = inTx((other) => apply(other, SECOND));
            second.catch(() => {});
            await waitedFor(tx);
          }
          return tx.query(text, params);
        },
      },
      FIRST,
    ),
  );
  expect(first.before).toEqual(after);
  expect(await second).toEqual({ before: first.after, after });
  expect(await pointer()).toMatchObject(after as object);
});

it('the same words twice at once are one row, and the second changes nothing', async () => {
  const { first, second } = await race(FIRST, FIRST);
  expect(first?.before).toEqual(BUILT_IN);
  expect(second).toEqual({ before: first?.after, after: first?.after });
  expect(await sql('select id from platform.text_versions')).toHaveLength(1);
});

it('a first one that breaks is as if it never was', async () => {
  const { first, second } = await race(FIRST, SECOND, true);
  expect(first).toBeNull();
  expect(second.before).toEqual(BUILT_IN);
  expect(await pointer()).toMatchObject(second.after as object);
  expect(await sql('select sha256 from platform.text_versions')).toEqual([{ sha256: SECOND.ref }]);
});

it('two that start together end in one order', async () => {
  const changes = await Promise.all([FIRST, SECOND].map((v) => inTx((tx) => apply(tx, v))));
  const early = changes.find(({ before }) => JSON.stringify(before) === JSON.stringify(BUILT_IN));
  const late = changes.find((change) => change !== early);
  expect(late?.before).toEqual(early?.after);
  expect(await pointer()).toMatchObject(late?.after as object);
});
