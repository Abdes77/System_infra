// A capture that broke off half-way is never taken for a whole one (docs/design/part-38.md §2.3; keeper's
// repairs 67). `pg_restore` fills it statement by statement, not in one transaction, whose thousands of
// locks a few captures at once have no room for; so what broke off holds part of the tables. It is marked
// unfinished from its first moment, and nobody opens, copies or lists one that is.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import {
  copyFakeCapture,
  createFakeCapture,
  dropFakeDatabases,
  fakeServerPgEnv,
  fakeSnapshotDatabases,
  finishFakeCapture,
  listFakeCaptures,
  listFakeLeftovers,
  openFakeSnapshot,
} from '@erp/db/snapshot-fake';
import { pollUntil } from '@erp/db/testing';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { captureFakeSnapshot } from '../../../../tools/tenant-restore/capture.ts';
import { fakeSource } from '../../src/restore/fake.ts';

const TAG = 'admin-restore-capture-broken';
const CASE_MS = 120_000;
const FUTURE = () => new Date(Date.now() + 86_400_000);
const fake = fakeSource({ tag: TAG });
const CAPTURE = fileURLToPath(
  new URL('../../../../tools/tenant-restore/capture.ts', import.meta.url),
);

/** One value the local superuser reads in the database of a capture. */
const ask = (capture: string, query: string): string =>
  execFileSync('psql', ['-XAtqc', query], {
    env: { PATH: process.env.PATH, ...fakeServerPgEnv(capture) },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
/** Ends whoever else is connected to the capture. */
const END_OTHERS = `select count(pg_terminate_backend(pid)) from pg_stat_activity
  where datname = current_database() and pid <> pg_backend_pid()`;
/** Drops a capture that is no longer the tag's. */
const dropped = (capture: string): void => {
  const source = fakeSnapshotDatabases()[0]?.source as string;
  ask(source, `drop database ${capture} with (force)`);
};
/** How many tables, indexes, keys, rules and triggers are in it. */
const thingsIn = (database: string): number =>
  Number(
    ask(
      database,
      `select (select count(*) from pg_class) + (select count(*) from pg_constraint)
            + (select count(*) from pg_policy) + (select count(*) from pg_trigger)`,
    ),
  );
/** What an empty database has. */
let empty = 0;
/** The captures of the tag that are not finished, or that nobody has dropped yet. */
const left = () => listFakeLeftovers({ tag: TAG, olderThan: FUTURE() });
/** The first capture of a run, once something is in it. */
const begun = () =>
  pollUntil(async () => {
    const [capture] = await left();
    return capture && thingsIn(capture) > empty + 20 ? capture : null;
  }, 60_000);

/** All three ways to take a capture refuse this one, the only one of the tag. */
async function expectRefused(capture: string): Promise<void> {
  expect(await listFakeCaptures({ tag: TAG })).toEqual([]);
  expect(await fake.window()).toBeNull();
  await expect(
    fake.open({ runId: newId(), at: new Date(), databaseIds: ['main'] }),
  ).rejects.toMatchObject({ code: 'source_unavailable' });
  await expect(
    openFakeSnapshot({ tag: TAG, runId: newId(), captures: [capture] }),
  ).rejects.toMatchObject({ code: 'source_unavailable' });
  await expect(
    copyFakeCapture({ tag: TAG, from: capture, takenAt: new Date() }),
  ).rejects.toMatchObject({ code: 'source_failed' });
}

const sweep = () => fake.sweep(FUTURE());
beforeAll(async () => {
  await sweep();
  const dbTag = fakeSnapshotDatabases()[0]?.dbTag as string;
  const takenAt = new Date(Date.now() - 90_000);
  empty = thingsIn(await createFakeCapture({ tag: TAG, dbTag, takenAt }));
  await sweep();
}, CASE_MS);
// Also after a case that failed, so that the next one does not take its capture for its own.
afterEach(async () => {
  await sweep();
}, CASE_MS);

it(
  'of a process that was killed: it stays with part of its content, nobody takes it, and a sweep removes it',
  async () => {
    const takenAt = new Date(Date.now() - 60_000);
    const code = `import { captureFakeSnapshot } from ${JSON.stringify(CAPTURE)};
      await captureFakeSnapshot({ tag: ${JSON.stringify(TAG)}, takenAt: new Date(${takenAt.getTime()}) });`;
    const run = spawn(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '--eval', code],
      { env: process.env, stdio: 'ignore' },
    );
    const ended = once(run, 'exit');
    const capture = await begun();
    run.kill('SIGKILL');
    expect((await ended)[1]).toBe('SIGKILL');
    const [source] = fakeSnapshotDatabases();
    // `pg_restore` goes on until it finds the end of what it was sent.
    await pollUntil(
      () =>
        ask(
          capture,
          `select count(*) from pg_stat_activity
            where datname = current_database() and pid <> pg_backend_pid()`,
        ) === '0',
      60_000,
    );
    expect(thingsIn(capture)).toBeGreaterThan(empty + 20);
    expect(thingsIn(capture)).toBeLessThan(thingsIn(source?.source as string));

    await expectRefused(capture);
    expect(await left()).toEqual([capture]);
    await sweep();
    expect(await left()).toEqual([]);
  },
  CASE_MS,
);

it(
  'of a restore that failed: the error is told and the capture is dropped',
  async () => {
    const taken = captureFakeSnapshot({ tag: TAG, takenAt: new Date(Date.now() - 30_000) });
    const outcome = taken.then(
      () => 'whole',
      (error: { code?: string }) => error.code,
    );
    const capture = await begun();
    ask(capture, END_OTHERS);
    expect(await outcome).toBe('source_failed');
    expect(await left()).toEqual([]);
    expect(await dropFakeDatabases([capture], { tag: TAG })).toBe(0);
  },
  CASE_MS,
);

it(
  'of a process that ended between the last table and the mark: whole or not, it is refused',
  async () => {
    const [db] = fakeSnapshotDatabases();
    if (!db) throw new Error('no database is configured');
    const takenAt = new Date(Date.now() - 20_000);
    // As `captureFakeSnapshot` makes it, up to the mark.
    const capture = await createFakeCapture({ tag: TAG, dbTag: db.dbTag, takenAt });
    ask(capture, 'create table public.the_last_table ()');
    await expectRefused(capture);
    await finishFakeCapture(capture, { tag: TAG });
    expect((await listFakeCaptures({ tag: TAG })).map((c) => c.name)).toEqual([capture]);
  },
  CASE_MS,
);

it(
  'that cannot be dropped is named in the log, and the error of the capture is thrown',
  async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    let foreign: string | null = null;
    try {
      const outcome = captureFakeSnapshot({
        tag: TAG,
        takenAt: new Date(Date.now() - 10_000),
      }).then(
        () => 'whole',
        (error: Error) => error.message,
      );
      const capture = await begun();
      // Somebody else's by now: the clean-up refuses a name that is not of its tag.
      foreign = capture;
      ask(capture, `comment on database ${capture} is '{}'`);
      ask(capture, END_OTHERS);
      expect(await outcome).toMatch(/^capture of .* failed: /);
      const told = log.mock.calls.map(([text]) => String(text));
      expect(told.filter((text) => text.includes(capture))).toHaveLength(1);
      expect(told.join()).not.toMatch(/postgres(ql)?:\/\//);
    } finally {
      if (foreign) dropped(foreign);
      log.mockRestore();
    }
  },
  CASE_MS,
);
