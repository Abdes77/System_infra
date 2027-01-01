// `pnpm db:move` (TS6DS08b; docs/design/part-30.md 2.17, 2.23): the command as a process of its own,
// and `run --watch` with the engine as it is, in this process, so that a case can turn its clock and
// make its waits short. Three databases of this file: the watch takes every open move it finds. A
// case waits for a line of the command or for idle turns of the watch, never for a time to pass.
// Whatever is printed, and every error that is stored, is searched for a URL, a password and a
// sealed value after each case.
import { type ChildProcess, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { MoveLimits } from '../../../packages/db/src/copy/move.ts';
import { MOVE_POLICIES, type TableName } from '../../../packages/db/src/copy/policies.ts';
import type { CopySide } from '../../../packages/db/src/copy/session.ts';
import { openingMark } from '../../../packages/db/src/copy/switch.ts';
import { type Env, localDbEnv } from '../../../packages/db/src/env.ts';
import { applyGeneratedMigrations } from '../../../packages/db/src/generated/apply.ts';
import { fieldColumn } from '../../../packages/db/src/generated/plan.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { platformRunner } from '../../../packages/db/src/move-guard.ts';
import { rescheduleTenantMove } from '../../../packages/db/src/move-schedule.ts';
import { endTenantPools, tenantDbFor } from '../../../packages/db/src/tenant-db.ts';
import {
  grantTenantFeature,
  pollUntil,
  scratchQueue,
  withConn,
} from '../../../packages/db/src/testing.ts';
import {
  addMove,
  addRows,
  COPIED_TABLES,
  clientRoles,
  clientWrite,
  cutAtSwitch,
  FAST,
  hostedAt,
  inRegions,
  moveOf,
  newRow,
  plantMove,
  plantReady,
  rowsOf,
  scratchMulti,
  seeWorker,
  setHosted,
  setMove,
} from '../../../packages/db/test/copy/kit.ts';
import { seedPlanned } from '../../../packages/db/test/generated/support.ts';
import { createMultiTenant } from '../../../packages/db/test/multi.ts';
import { defineJob, drainOnce, onEvent } from '../../../packages/jobs/src/index.ts';
import { resetJobs } from '../../../packages/jobs/src/testing.ts';
import { main } from '../move.mjs';

const multi = scratchMulti('command');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RECORDS: TableName = 'tenant.records';
const PLACEMENTS: TableName = 'tenant.record_type_placements';

const sides: Partial<Record<'main' | 'b', CopySide>> = {};
/** One connection of the test itself to a database, kept for the file. */
function side(id: 'main' | 'b'): CopySide {
  sides[id] ??= { databaseId: id, lanes: [platformRunner(multi[id].connect())] };
  return sides[id];
}
const move = (id: string) => moveOf(multi.env, id);
const tenantIn = async (): Promise<string> => (await createMultiTenant(multi.env, 'main')).tenantId;
const iso = (ms: number): string => new Date(Date.now() + ms).toISOString();

/** Record tables whose rows no round copies again, unless the change log names them. */
const OF_RECORDS = COPIED_TABLES.filter((name) => MOVE_POLICIES[name]?.policy === 'record');
/**
 * A move that is `copying`, with a row of its tenant in each of `tables`: these are left to copy,
 * every other table is done.
 */
async function plantHalf(tables: readonly TableName[]) {
  const planted = await plantReady(multi.env, 'copying');
  for (const name of tables) await addRows(side('main'), name, [newRow(name, planted.tenantId)]);
  const { copied, caughtUp, ...from } = (await move(planted.moveId)).cursor.copy as {
    copied: true;
    caughtUp: true;
  };
  expect([copied, caughtUp]).toEqual([true, true]);
  const done = COPIED_TABLES.filter((name) => !tables.includes(name));
  const copy = JSON.stringify({ copy: { ...from, progress: { done, rows: {} } } });
  await setMove(multi.env, planted.moveId, `cursor = '${copy}', expected_minutes = 1`);
  return planted;
}

// ---------- what may never be printed ----------

let printed = '';
beforeEach(() => {
  printed = '';
});
afterEach(() => {
  const stored = multi.platform.psql(
    `select coalesce(string_agg(error, E'\\n'), '') from platform.tenant_moves`,
  );
  for (const text of [printed, stored]) {
    expect(text).not.toMatch(/postgres(ql)?:\/\//);
    expect(text).not.toMatch(/erp_\w+_local|hidden_word/);
    expect(text).not.toMatch(/\bv1\./);
  }
  resetJobs();
});
afterAll(endTenantPools);

// ---------- the command as a process ----------

interface Child {
  process: ChildProcess;
  /** What it printed so far, on both streams. */
  text(): string;
  ended: Promise<{ code: number | null; out: string; err: string }>;
}

function start(args: readonly string[], env: Env = multi.env): Child {
  const own = Object.entries(process.env).filter(([name]) => !/DATABASE/.test(name));
  const child = spawn(process.execPath, ['--import', 'tsx', 'tools/db/move.mjs', ...args], {
    env: { ...Object.fromEntries(own), ...env },
  });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (data) => {
    out += data;
    printed += data;
  });
  child.stderr.on('data', (data) => {
    err += data;
    printed += data;
  });
  return {
    process: child,
    text: () => out + err,
    ended: new Promise((resolve) => {
      child.on('close', (code) => resolve({ code, out, err }));
    }),
  };
}
const command = (...args: string[]) => start(args).ended;

/** The id in the line `move <id> scheduled`. */
const scheduledId = (out: string): string => {
  const id = /^move (\S+) scheduled/m.exec(out)?.[1];
  if (!id) throw new Error(`nothing was scheduled: ${out}`);
  return id;
};

describe('the command as a process', () => {
  it('schedule measures and stores the minutes, plan and list show them', async () => {
    const tenantId = await tenantIn();
    await seeWorker(multi.env, 'tenant:b');
    await addRows(side('main'), RECORDS, [newRow(RECORDS, tenantId), newRow(RECORDS, tenantId)]);
    const window = iso(3 * DAY);
    const options = ['--tenant', tenantId, '--to', 'b', '--window', window, '--reason', 'a test'];
    const made = await command('schedule', ...options);
    expect(made).toMatchObject({ code: 0, err: '' });
    const id = scheduledId(made.out);
    expect(await move(id)).toMatchObject({
      tenantId,
      state: 'scheduled',
      windowAt: new Date(window),
      noticeHours: 48,
      expectedMinutes: 1,
    });

    await setMove(multi.env, id, 'expected_minutes = null');
    const [planned, listed, again] = await Promise.all([
      command('plan', '--id', id),
      command('list', '--open'),
      command('schedule', ...options),
    ]);
    expect(planned).toMatchObject({ code: 0, err: '' });
    expect(planned.out).toMatch(/^ {2}tenant\.records \(record\): 2 rows, \d+ bytes$/m);
    expect(planned.out).toContain(`move ${id}: `);
    expect(planned.out).toContain('read-only for about 1 min');
    expect(planned.out).toContain('reporting copy of b: not configured here');
    expect((await move(id)).expectedMinutes).toBe(1);
    expect(listed.out).toContain(`${id} tenant=${tenantId} from=main to=b state=scheduled`);
    expect(again).toMatchObject({ code: 1, out: '' });
    expect(again.err).toMatch(/^db:move: open_move: /);
  });

  it('run --now moves a tenant, and its open events run on the target', async () => {
    for (const [name, value] of Object.entries(multi.env)) vi.stubEnv(name, value);
    for (const [name, db] of [
      ['DISPATCH_TENANT_DATABASE_URL', multi.main],
      ['DISPATCH_TENANT_DATABASE_URL_B', multi.b],
    ] as const) {
      const url = new URL(localDbEnv('test').DISPATCH_TENANT_DATABASE_URL as string);
      url.pathname = `/${db.name}`;
      vi.stubEnv(name, url.toString());
    }
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const { moveId, tenantId } = await plantMove(multi.env);
    await grantTenantFeature(tenantId, 'core');
    const role = await clientWrite(multi.env, tenantId);
    await setMove(multi.env, moveId, 'notice_hours = 0');

    const ran = await command('run', '--id', moveId, '--now', '--keep-days', '3');
    expect(ran, ran.err).toMatchObject({ code: 0, err: '' });
    expect(ran.out).toContain(`move ${moveId}: switched`);
    const { stats, switchedAt, cleanupAfter } = await move(moveId);
    expect(stats).toMatchObject({ sourceMoved: true, queueRebuilt: true });
    expect(Number(cleanupAfter) - Number(switchedAt)).toBe(3 * DAY);
    expect(await hostedAt(multi.env, tenantId)).toEqual(['moved', 'active']);
    expect(await clientRoles(multi.env, tenantId)).toEqual([role]);

    const ranHere: string[] = [];
    const handler = async ({ tenantId: of }: { tenantId: string }) => void ranHere.push(of);
    onEvent(
      'test.write',
      defineJob({ name: 'movecommand.seen', queue: 'interactive', feature: 'core', handler }),
    );
    const queue = await scratchQueue({ databaseId: 'b' });
    onTestFinished(() => queue.drop());
    const drained = await drainOnce({
      budgetMs: 10_000,
      role: 'client',
      kind: 'worker',
      queues: ['interactive', 'automation', 'bulk', 'pdf'],
      dispatch: true,
      workerIds: [],
      schema: queue.schema,
      databaseIds: ['b'],
      tenantIds: [tenantId],
      superviseIntervalSeconds: 1,
    });
    expect(drained.ran).toBe(true);
    expect(ranHere).toEqual([tenantId]);
  });

  it('abort gives a move up, once, and not after its switch', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const { moveId: gone } = await plantMove(multi.env, 'switched');
    const [aborted, late] = await Promise.all([
      command('abort', '--id', moveId),
      command('abort', '--id', gone),
    ]);
    expect(aborted).toMatchObject({ code: 0, err: '' });
    expect(aborted.out).toContain(`move ${moveId}: aborted`);
    expect((await move(moveId)).state).toBe('aborted');
    expect(await hostedAt(multi.env, tenantId)).toEqual([null, null]);
    expect(late).toEqual({
      code: 1,
      out: '',
      err: 'db:move: the move is in state switched; it cannot be aborted any more\n',
    });
  });

  it('SIGTERM during the copy ends it between two batches, and a second run goes on', async () => {
    const tables = OF_RECORDS.slice(0, 2);
    const { moveId, tenantId } = await plantHalf(tables);
    // The pause after the first row does not end in this case.
    const child = start(['run', '--watch', '--rows-per-second', '1']);
    const copied = async () => (await move(moveId)).stats.rowsCopied;
    multi.platform.psql(
      `update platform.tenant_moves set stats = '{"rowsCopied": 0}' where id = '${moveId}'`,
    );
    await pollUntil(async () => (await copied()) === 1);
    child.process.kill('SIGTERM');
    const { code, out } = await child.ended;
    expect(code, out).toBe(0);
    expect(out).toContain('stopping: a batch is ended first');
    expect(out).toMatch(/\nstopped\n$/);
    const stopped = await move(moveId);
    expect(stopped).toMatchObject({ state: 'copying', error: null });
    expect(stopped.cursor.copy).toMatchObject({ progress: { rows: { [String(tables[0])]: 1 } } });

    const { code: second, text } = await inProcess(['run', '--id', moveId, '--now']);
    expect(second, text).toBe(0);
    expect((await move(moveId)).state).toBe('switched');
    // It went on from the batch that was saved.
    expect(text).toMatch(new RegExp(`db.move_table .*"${tables[1]}"`));
    for (const name of tables) expect(await rowsOf(side('b'), tenantId, name)).toHaveLength(1);
  });

  it('each command says how it is used when an option is missing or unknown', async () => {
    const wrong = [
      ['schedule', '--to', 'b'],
      ['plan'],
      ['run', '--now'],
      ['abort'],
      ['end-lost', '--id', newId(), '--database', 'b'],
      ['list', '--id', newId()],
      ['drain', '--from', 'main'],
    ];
    const ended = await Promise.all(wrong.map((args) => command(...args)));
    expect(ended.map(({ code, out }) => [code, out])).toEqual(wrong.map(() => [1, '']));
    expect(ended.map(({ err }) => err)).toEqual([
      'db:move: schedule needs --tenant\n',
      'db:move: plan needs --id\n',
      'db:move: run needs either --id or --watch\n',
      'db:move: abort needs --id\n',
      'db:move: end-lost needs --confirm\n',
      'db:move: list does not take --id\n',
      'db:move: drain needs --to\n',
    ]);
  });

  it('prints no URL, password or sealed value, whatever goes wrong', async () => {
    const { moveId } = await plantMove(multi.env);
    const wrong = (name: string, url: string): Env => ({ ...multi.env, [name]: url });
    const nobody = 'postgres://erp_migrator:hidden_word@127.0.0.1:1/none';
    const ended = await Promise.all([
      start(['list'], wrong('MIGRATOR_PLATFORM_DATABASE_URL', nobody)).ended,
      start(['plan', '--id', moveId], wrong('MIGRATOR_TENANT_DATABASE_URL', nobody)).ended,
      start(['plan', '--id', moveId], wrong('MIGRATOR_TENANT_DATABASE_URL', 'hidden_word')).ended,
      start(['list'], { ...multi.env, DATABASE_SECRET_KEYS: 'k1:hidden_word' }).ended,
      start(['run', '--id', nobody]).ended,
    ]);
    for (const { code, out, err } of ended) {
      expect(code).toBe(1);
      expect(out).toBe('');
      expect(err).toMatch(/^db:move: .+\n$/);
    }
  });
});

// ---------- the command in this process ----------

interface Io {
  stop?: AbortSignal;
  limits?: MoveLimits;
  [name: string]: unknown;
}

async function inProcess(
  argv: string[],
  io: Io = {},
  { onText = (_: string) => {}, env = multi.env } = {},
) {
  let text = '';
  const write = (part: string): void => {
    text += part;
    printed += part;
    onText(part);
  };
  const code = await main(
    argv,
    {
      stdout: { write },
      stderr: { write },
      stop: new AbortController().signal,
      rebuildPointers: async () => {},
      throttle: FAST,
      ...io,
    },
    env,
  );
  return { code, text };
}

describe('the command line', () => {
  const id = newId();
  const time = '2030-01-31T21:00:00Z';
  const drain = ['drain', '--from', 'main', '--to', 'b', '--reason', 'a test'];
  const schedule = ['schedule', '--tenant', id, '--to', 'b', '--reason', 'a test'];
  const lost = ['end-lost', '--id', id, '--database', 'b'];
  it.each([
    [[], /^usage: /],
    [['move'], /^unknown command; usage: /],
    [['list', 'all'], /^unexpected extra argument/],
    [['list', '--id', id], /^list does not take --id/],
    [['list', '--every'], /^the command line is not valid: ERR_PARSE_ARGS_UNKNOWN_OPTION/],
    [schedule, /^schedule needs --window/],
    [[...schedule, '--window', 'tomorrow'], /^--window is not a time in UTC/],
    [[...schedule, '--window', '2030-02-30T21:00:00Z'], /^--window is not a time in UTC/],
    [[...schedule, '--window', '2030-01-31T21:00:00+01:00'], /^--window is not a time in UTC/],
    [[...schedule, '--window', time, '--notice-hours', '721'], /^--notice-hours is not a whole/],
    [['schedule', '--tenant', 'x', '--to', 'b', '--window', time, '--reason', 'abc'], /^--tenant/],
    [['schedule', '--tenant', id, '--to', 'b', '--window', time, '--reason', 'a'], /^--reason/],
    [['plan'], /^plan needs --id/],
    [['plan', '--id', 'hidden_word'], /^--id is not an id/],
    [['run'], /^run needs either --id or --watch/],
    [['run', '--id', id, '--watch'], /^run needs either --id or --watch/],
    [['run', '--watch', '--now'], /^run --watch does not take --now/],
    [['run', '--id', id, '--lead-hours', '3'], /^run --id does not take --lead-hours/],
    [['run', '--id', id, '--rows-per-second', '0'], /^--rows-per-second is not a whole number/],
    [['abort'], /^abort needs --id/],
    [['end-lost', '--id', id], /^end-lost needs --database/],
    [[...lost, '--confirm', 'main'], /^--confirm does not repeat the id of the database/],
    [['end-lost', '--id', id, '--database', 'B!', '--confirm', 'B!'], /^--database is not the id/],
    [[...lost, '--confirm', 'b'], /^there is no move/],
    [['abort', '--id', id, '--confirm', 'b'], /^abort does not take --confirm/],
    [['abort', '--id', id, '--although-it-answers'], /^abort does not take --although-it-answers/],
    [drain, /^drain needs --start/],
    [[...drain, '--start', time, '--per-hour', '0'], /^--per-hour is not a whole number/],
    [['drain', '--from', 'b', '--to', 'b', '--start', time, '--per-hour', '1'], /^drain needs/],
    [['run', '--id', 'postgres://a:hidden_word@b/c'], /^a database URL was given as an argument/],
    [['plan', '--id', id], /^there is no move/],
    [['run', '--id', id], /^there is no move/],
    [['abort', '--id', id], /^there is no move/],
  ])('%j is refused', async (argv, message) => {
    const { code, text } = await inProcess(argv);
    expect(code).toBe(1);
    expect(text).toMatch(/^db:move: .+\n$/);
    expect(text.slice('db:move: '.length)).toMatch(message);
  });

  it('--now is refused for a move with a notice, and without the URLs of both roles nothing runs', async () => {
    const { moveId } = await plantMove(multi.env);
    expect(await inProcess(['run', '--id', moveId, '--now'])).toMatchObject({
      code: 1,
      text: expect.stringContaining('--now is for a move without notice'),
    });
    const { ADMIN_PLATFORM_DATABASE_URL: _, ...env } = multi.env;
    let err = '';
    const write = (text: string): void => {
      err += text;
    };
    const stop = new AbortController().signal;
    const io = { stdout: { write }, stderr: { write }, stop };
    expect(await main(['run', '--id', moveId], io, env)).toBe(1);
    expect(err).toContain('ADMIN_PLATFORM_DATABASE_URL');
    expect((await move(moveId)).state).toBe('scheduled');
  });

  it('of two tenants scheduled to one dedicated database at the same moment one is refused', async () => {
    const kind = (is: string) =>
      multi.platform.psql(`update platform.databases set kind = '${is}' where id = 'b'`);
    onTestFinished(() => void kind('shared'));
    kind('dedicated');
    await seeWorker(multi.env, 'tenant:b');
    const tenants = [await tenantIn(), await tenantIn()];
    const waiting = () =>
      multi.platform.psql(
        `select count(*) from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`,
      );
    let both: ReturnType<typeof inProcess>[] = [];
    await withConn(
      'migrator',
      'platform',
      async (gate) => {
        await gate.query('begin');
        await gate.query(`select 1 from platform.databases where id = 'b' for update`);
        const options = ['--to', 'b', '--window', iso(3 * DAY), '--reason', 'a test'];
        both = tenants.map((id) => inProcess(['schedule', '--tenant', id, ...options]));
        // Both have looked at the target and measured by now.
        await pollUntil(async () => waiting() === '2');
        await gate.query('commit');
      },
      multi.env,
    );
    const ended = await Promise.all(both);
    expect(ended.map(({ code }) => code).sort()).toEqual([0, 1]);
    expect(ended.find(({ code }) => code === 1)?.text).toContain('target_not_empty: ');
  });

  it('to a region of another deployment: schedule, drain and run each refuse, without files too', async () => {
    inRegions(multi, { main: 'eu', b: 'na' });
    const tenantId = await tenantIn();
    const seen = () =>
      multi.platform.psql(
        `select accepts_new::text from platform.databases where id = 'main'
         union all select id::text from platform.tenant_moves where tenant_id = '${tenantId}'`,
      );
    expect(seen()).toBe('true');
    const window = ['--window', iso(3 * DAY), '--reason', 'a test'];
    const made = await inProcess(['schedule', '--tenant', tenantId, '--to', 'b', ...window]);
    expect(made.code).toBe(1);
    expect(made.text).toContain('cross_region: ');
    const start = ['--start', iso(3 * DAY), '--per-hour', '1', '--reason', 'a test'];
    const drained = await inProcess(['drain', '--from', 'main', '--to', 'b', ...start]);
    expect(drained.code).toBe(1);
    expect(drained.text).toMatch(/^[^\n]*cross_region: [^\n]+; nothing was changed\n$/);
    expect(seen()).toBe('true');

    // Planted as if it had been scheduled before the rule.
    const id = await addMove(multi.env, tenantId);
    await setMove(multi.env, id, 'notice_hours = 0');
    const { code, text } = await inProcess(['run', '--id', id, '--now']);
    expect(code).toBe(1);
    expect(text).toContain('cross_region');
    expect(await move(id)).toMatchObject({ state: 'failed', error: 'cross_region' });
    expect(await hostedAt(multi.env, tenantId)).toEqual([null, null]);
  });

  it('but a tenant that cannot save is helped without them', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'read_only');
    await setHosted(multi.env, tenantId, 'read_only');
    const { ADMIN_PLATFORM_DATABASE_URL: _, ...env } = multi.env;
    const { code, text } = await inProcess(['run', '--id', moveId], {}, { env });
    expect(code, text).toBe(0);
    expect(await hostedAt(multi.env, tenantId)).toEqual(['moved', 'active']);
  });

  it('and a move that staff gave up is ended without them, by a run and by the watch', async () => {
    const { ADMIN_PLATFORM_DATABASE_URL: _, ...env } = multi.env;
    const given = [await plantReady(multi.env), await plantReady(multi.env, 'copying')];
    for (const { moveId } of given) {
      await setMove(multi.env, moveId, `cursor = cursor || '{"abort_requested": true}'`);
    }
    const [first, second] = given as [(typeof given)[number], (typeof given)[number]];
    const { code, text } = await inProcess(['run', '--id', first.moveId], {}, { env });
    expect(code, text).toBe(0);
    expect((await move(first.moveId)).state).toBe('aborted');
    const watch = watching({}, env);
    await stateIs(second.moveId, 'aborted');
    await watch.end();
    for (const { tenantId } of given) {
      expect(await hostedAt(multi.env, tenantId)).toEqual([null, null]);
    }
  });

  // What it does to the databases: packages/db/test/copy/lost.test.ts.
  it('end-lost ends the move of a lost database, tells what is left to do, and refuses by a sentence', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const env: Env = {
      ...multi.env,
      MIGRATOR_TENANT_DATABASE_URL_B: 'postgres://erp_migrator:hidden_word@127.0.0.1:1/none',
    };
    const setB = (set: string) =>
      multi.platform.psql(
        `set session_replication_role = replica; update platform.databases set ${set} where id = 'b'`,
      );
    onTestFinished(() => void setB(`state = 'active', lost_at = null`));
    const argv = ['end-lost', '--id', moveId, '--database', 'b', '--confirm', 'b'];
    const end = () => inProcess(argv, {}, { env });
    expect(await end()).toEqual({
      code: 1,
      text:
        'db:move: the move is in state ready and not given up yet; run "pnpm db:move abort" first, ' +
        'which ends it by itself when the database still answers\n',
    });
    setB(`state = 'disabled'`);
    // What an abort leaves whose target does not answer.
    await setMove(multi.env, moveId, `cursor = cursor || '{"abort_requested": true}'`);

    const holder = platformRunner(multi.platform.connect());
    const lock = `(hashtextextended('erp:move:${moveId}', 0))`;
    await holder.query(`select pg_advisory_lock${lock}`);
    const busy = await end();
    await holder.query(`select pg_advisory_unlock${lock}`);
    expect(busy.code).toBe(1);
    expect(busy.text).toContain(`another runner has the move ${moveId}: stop it first`);

    // With the address of a database that answers.
    const answering = await inProcess(argv);
    expect(answering.code).toBe(1);
    expect(answering.text).toMatch(/^db:move: database b answers, so it is not lost: .+\n$/);
    expect(answering.text).toContain('--although-it-answers');
    expect((await move(moveId)).state).toBe('ready');

    const ended = await end();
    expect(ended.code, ended.text).toBe(0);
    expect(ended.text).toContain(`move ${moveId}: aborted; the tenant works on main\n`);
    expect(ended.text).toContain('b was not emptied and never comes back into service');
    expect((await move(moveId)).state).toBe('aborted');
    expect(await hostedAt(multi.env, tenantId)).toEqual([null, 'incoming']);
    const again = await end();
    expect(again).toEqual({ code: 1, text: 'db:move: the move is over already (aborted)\n' });
  });

  it('end-lost passes the word of the operator on for a database that answers', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const setB = (set: string) =>
      multi.platform.psql(
        `set session_replication_role = replica; update platform.databases set ${set} where id = 'b'`,
      );
    onTestFinished(() => void setB(`state = 'active', lost_at = null`));
    setB(`state = 'disabled'`);
    await setMove(multi.env, moveId, `cursor = cursor || '{"abort_requested": true}'`);
    const argv = ['end-lost', '--id', moveId, '--database', 'b', '--confirm', 'b'];
    const { code, text } = await inProcess([...argv, '--although-it-answers']);
    expect(code, text).toBe(0);
    expect((await move(moveId)).state).toBe('aborted');
    expect(await hostedAt(multi.env, tenantId)).toEqual([null, 'incoming']);
  });

  it('end-lost after a switch names the address that the rebuild of the queue misses', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'switched');
    await setHosted(multi.env, tenantId, 'read_only', 'active');
    multi.platform.psql(`update platform.tenants set database_id = 'b' where id = '${tenantId}'`);
    await setMove(multi.env, moveId, `cleanup_after = now() + interval '7 days'`);
    const argv = ['end-lost', '--id', moveId, '--database', 'main', '--confirm', 'main'];
    const { ADMIN_TENANT_DATABASE_URL_B: _, ...env } = multi.env;
    const named = await inProcess(argv, {}, { env });
    expect(named).toEqual({
      code: 1,
      text:
        'db:move: the role admin has no address of b: set ADMIN_TENANT_DATABASE_URL_B, or store its ' +
        'credential with "pnpm db:databases set-credential"\n',
    });
    // Once the queue is written, the command needs neither: it goes on to its own rules.
    await setMove(multi.env, moveId, `stats = '{"sourceMoved": true, "queueRebuilt": true}'`);
    const next = await inProcess(argv, {}, { env });
    expect(next.code).toBe(1);
    expect(next.text).toContain('only one that is disabled can be given up as lost');
    await setMove(multi.env, moveId, `state = 'done'`);
  });

  it('a stop in the window gives it up, or ends the switch, and the command says which', async () => {
    const stopAt = async (point: string) => {
      const { moveId, tenantId } = await plantReady(multi.env);
      const stop = new AbortController();
      const limits: MoveLimits = {
        async at(at) {
          if (at === point) stop.abort(new Error('stopped by the case'));
        },
      };
      const ran = await inProcess(['run', '--id', moveId], { stop: stop.signal, limits });
      return { ...ran, moveId, tenantId };
    };
    const before = await stopAt('verification');
    expect(before.code, before.text).toBe(0);
    expect(before.text).toContain('stopped: the window was given up, and the tenant works on main');
    expect(await move(before.moveId)).toMatchObject({ state: 'ready', error: 'stopped' });
    expect(await hostedAt(multi.env, before.tenantId)).toEqual(['active', 'incoming']);

    const after = await stopAt('target active');
    expect(after.code, after.text).toBe(0);
    expect(after.text).toContain('stopped: the switch was finished first');
    expect(await move(after.moveId)).toMatchObject({ state: 'switched', error: null });
    expect(await hostedAt(multi.env, after.tenantId)).toEqual(['moved', 'active']);
  });
});

// ---------- run --watch ----------

/**
 * The watch in this process until `end`. Its waits are short, but for those a case is about; `ahead`
 * turns its clock, and `idle` waits until it had nothing to do three times more.
 */
function watching(io: Io & { times?: object } = {}, env: Env = multi.env) {
  const stop = new AbortController();
  const lines: string[] = [];
  let ahead = 0;
  let rests = 0;
  let rest = '';
  const { times, ...others } = io;
  const onText = (part: string): void => {
    const all = (rest + part).split('\n');
    rest = all.pop() ?? '';
    lines.push(...all);
  };
  const running = inProcess(
    ['run', '--watch'],
    {
      stop: stop.signal,
      clock: () => Date.now() + ahead,
      sleep: async (ms: number) => {
        rests += 1;
        await delay(Math.min(ms, 10), undefined, { signal: stop.signal }).catch(() => {});
      },
      times: { nearMs: 100, lookMs: 20, holdMs: 100, ...times },
      ...others,
    },
    { onText, env },
  );
  const end = async () => {
    stop.abort(new Error('the case is over'));
    return running;
  };
  onTestFinished(async () => {
    await end();
  });
  /** The places of the lines `event` of a move. */
  const at = (event: string, moveId: string): number[] =>
    lines.flatMap((line, i) => (line.startsWith(`${event} `) && line.includes(moveId) ? [i] : []));
  return {
    lines,
    at,
    end,
    turn: (ms: number) => {
      ahead += ms;
    },
    seen: (event: string, moveId: string, times = 1) =>
      pollUntil(() => at(event, moveId).length >= times),
    idle: () => {
      const until = rests + 3;
      return pollUntil(() => rests >= until);
    },
  };
}
const stateIs = (id: string, state: string) =>
  pollUntil(async () => (await move(id)).state === state);

describe('run --watch', () => {
  it('does not open a window that was given up again before its time', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    // A type of the tenant that is copied to a table of its own from just after the checks.
    const typeMove = (what: string) =>
      multi.main.psql(`set session_replication_role = replica; ${what}`);
    let once = false;
    const limits: MoveLimits = {
      async at(point) {
        if (once || point !== 'source read_only') return;
        once = true;
        await addRows(side('main'), PLACEMENTS, [
          { ...newRow(PLACEMENTS, tenantId), state: 'copying' },
        ]);
      },
    };
    const watch = watching({ limits });
    await watch.seen('db.move_window_failed', moveId);
    await stateIs(moveId, 'ready');
    expect((await move(moveId)).error).toBe('type_move_running');
    typeMove(`delete from ${PLACEMENTS} where tenant_id = '${tenantId}'`);
    await watch.idle();
    watch.turn(50_000);
    await watch.idle();
    expect(watch.at('db.move_read_only', moveId)).toHaveLength(1);
    expect((await move(moveId)).state).toBe('ready');
    watch.turn(15_000);
    await stateIs(moveId, 'switched');
    expect(watch.at('db.move_read_only', moveId)).toHaveLength(2);
  });

  it('leaves a move whose check failed alone until it has a new time', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    await clientWrite(multi.env, tenantId);
    // A row the target never keeps.
    multi.b.psql(
      `create function tenant_fn.lose() returns trigger language plpgsql as
         'begin return null; end';
       create trigger lose before insert on tenant.user_roles
         for each row execute function tenant_fn.lose();
       alter table tenant.user_roles enable always trigger lose`,
    );
    const mend = () => multi.b.psql('drop function if exists tenant_fn.lose() cascade');
    onTestFinished(() => {
      mend();
    });
    const watch = watching();
    await watch.seen('db.move_verify_failed', moveId);
    await pollUntil(() => watch.lines.some((line) => line.includes('needs a person')));
    mend();
    for (const minutes of [2, 20, 30]) {
      watch.turn(minutes * MINUTE);
      await watch.idle();
    }
    expect(watch.at('db.move_read_only', moveId)).toHaveLength(1);
    expect(await move(moveId)).toMatchObject({ state: 'ready', error: 'verify_failed' });
    expect(watch.lines.filter((line) => line.includes('needs a person'))).toHaveLength(1);

    const windowAt = new Date(Date.now() + 52 * MINUTE + 1_000);
    const clock = () => Date.now();
    await withConn(
      'migrator',
      'platform',
      (c) => rescheduleTenantMove(c, { id: moveId, windowAt }, { clock }),
      multi.env,
    );
    watch.turn(MINUTE);
    await stateIs(moveId, 'switched');
  });

  it('lets go of a switch whose target is away, so that others keep their windows, and comes back to it first', async () => {
    const away = 'postgres://erp_migrator:hidden_word@127.0.0.1:1/none';
    const cut = await plantReady(multi.env);
    onTestFinished(() => {
      multi.platform.psql(
        `delete from platform.tenant_moves where id = '${cut.moveId}';
         delete from platform.databases where id = 'away'`,
      );
    });
    multi.platform.psql(
      `insert into platform.databases (id, region) select 'away', region
         from platform.databases where id = 'main' on conflict do nothing`,
    );
    // Its target was asked to open, or is about to be: without that mark the window is given up.
    await setMove(
      multi.env,
      cut.moveId,
      `state = 'switching', to_database_id = 'away',
       stats = '${JSON.stringify(openingMark(await move(cut.moveId)))}'`,
    );
    await setHosted(multi.env, cut.tenantId, 'read_only');
    const other = await plantReady(multi.env);
    const watch = watching(
      { times: { retryMs: 1_500 } },
      {
        ...multi.env,
        MIGRATOR_TENANT_DATABASE_URL_AWAY: away,
        CLIENT_TENANT_DATABASE_URL_AWAY: away,
        ADMIN_TENANT_DATABASE_URL_AWAY: away,
      },
    );
    await stateIs(other.moveId, 'switched');
    const [first] = watch.at('db.move_window_waits', cut.moveId);
    const [switched] = watch.at('db.move_switched', other.moveId);
    expect(first).toBeLessThan(switched as number);
    const before = watch.at('db.move_window_waits', cut.moveId).length;
    await watch.seen('db.move_window_waits', cut.moveId, before + 1);
    // It goes forward only: neither side was opened.
    expect(await move(cut.moveId)).toMatchObject({ state: 'switching', error: 'connection_lost' });
    expect((await hostedAt(multi.env, cut.tenantId))[0]).toBe('read_only');
    expect(await watch.end()).toMatchObject({ code: 0 });
  });

  it('outlives a platform database that goes away in the middle of a switch', async () => {
    const { moveId, tenantId } = await plantReady(multi.env);
    const way = await cutAtSwitch(multi.env, 'before');
    const watch = watching({ times: { retryMs: 200 } }, way.env);
    await watch.seen('db.move_platform_away', moveId);
    await watch.seen('db.move_lock_lost', moveId);
    expect((await move(moveId)).state).toBe('switching');
    await way.mend();
    await stateIs(moveId, 'switched');
    await watch.idle();
    expect(await hostedAt(multi.env, tenantId)).toEqual(['moved', 'active']);
  });

  it('ends the online pass of one move for the window of another, and makes it again later', async () => {
    const passing = await plantReady(multi.env, 'copying');
    await setMove(multi.env, passing.moveId, `window_at = now() + interval '5 hours'`);
    const due = await plantReady(multi.env);
    await setMove(multi.env, due.moveId, `window_at = now() + interval '1500 ms'`);
    // The pass waits for a quiet source for as long as this statement runs.
    const busy = multi.main.connect('client');
    const [row] = await busy.unsafe('select pg_backend_pid() as pid');
    const query = busy.unsafe('select pg_sleep(60)').catch(() => {});
    const quiet = () => multi.main.psql(`select pg_cancel_backend(${row?.pid})`);
    onTestFinished(async () => {
      quiet();
      await query;
    });
    let paces = 0;
    const throttle = {
      ...FAST,
      maxActive: 0,
      sleep: async () => {
        paces += 1;
        await delay(5);
      },
    };
    const watch = watching({ throttle });
    await pollUntil(() => paces > 0);
    expect((await move(due.moveId)).state).toBe('ready');
    await stateIs(due.moveId, 'switched');
    const { readOnlyStartedAt, windowAt } = await move(due.moveId);
    const late = Number(readOnlyStartedAt) - windowAt.getTime();
    expect(late).toBeGreaterThanOrEqual(0);
    expect(late).toBeLessThan(1_500);
    const copy = (await move(passing.moveId)).cursor.copy;
    expect(copy).not.toHaveProperty('passAt');
    expect(watch.at('db.move_pass', passing.moveId)).toEqual([]);
    quiet();
    await stateIs(passing.moveId, 'ready');
    expect(watch.at('db.move_pass', passing.moveId)).toHaveLength(1);
  });

  // Two moves whose copies take longer than the time between their windows, in two cases, because each
  // look over all tables takes its time: the first one's copy and window, then the second one's.
  describe('two moves whose copies take longer than the time between their windows', () => {
    const tables = OF_RECORDS.slice(0, 6);
    let first = '';
    let second = '';
    /** Watches both, whose windows open in so many minutes; answers its look at the lines. */
    async function watchBoth(windows: [number, number]) {
      // The time of these cases goes by in the pauses only: a copied row takes a minute of it.
      let now = Date.now();
      const clock = () => now;
      const pass = async (ms: number) => {
        now += ms;
      };
      for (const [i, id] of [first, second].entries()) {
        const windowAt = new Date(now + (windows[i] as number) * MINUTE).toISOString();
        await setMove(multi.env, id, `window_at = '${windowAt}'`);
      }
      return watching({
        throttle: { rowsPerSecond: 1 / 60, clock, sleep: pass },
        clock,
        sleep: pass,
        times: { nearMs: 15_000, sliceMs: 10 * MINUTE },
      });
    }
    /** The copy of the second was put aside for the window of the first, and went on after it. */
    function expectPutAside(watch: ReturnType<typeof watching>) {
      const [opened = 0] = watch.at('db.move_read_only', first);
      const copied = watch.at('db.move_table', second);
      expect(copied).toHaveLength(tables.length);
      expect(copied.filter((at) => at < opened).length).toBeGreaterThan(0);
      expect(copied.filter((at) => at > opened).length).toBeGreaterThan(0);
    }
    async function expectOnTime(id: string) {
      const { readOnlyStartedAt, windowAt } = await move(id);
      const late = Number(readOnlyStartedAt) - windowAt.getTime();
      expect(late).toBeGreaterThanOrEqual(0);
      expect(late).toBeLessThan(MINUTE);
    }

    describe('both half copied', () => {
      beforeEach(async () => {
        first = (await plantHalf(tables)).moveId;
        second = (await plantHalf(tables)).moveId;
      });

      it('keeps the window of the first, and puts the copy of the second aside for it', async () => {
        // Six minutes of copying each, and four and a half between the windows.
        const watch = await watchBoth([8.5, 13]);
        await stateIs(first, 'switched');
        await expectOnTime(first);
        await watch.seen('db.move_table', second, tables.length);
        expectPutAside(watch);
      });
    });

    describe('the first is ready', () => {
      beforeEach(async () => {
        first = (await plantReady(multi.env)).moveId;
        second = (await plantHalf(tables)).moveId;
      });

      it('keeps the window of the second, whose copy was put aside for the first', async () => {
        // So near its window the first gets no round more, and the second needs six minutes.
        const watch = await watchBoth([1.9, 7]);
        for (const id of [first, second]) await stateIs(id, 'switched');
        expectPutAside(watch);
        for (const id of [first, second]) await expectOnTime(id);
      });
    });
  });

  it('keeps a ready move fresh by rounds, and comes back when the engine says', async () => {
    const { moveId } = await plantReady(multi.env);
    await setMove(multi.env, moveId, `window_at = now() + interval '25 minutes'`);
    const watch = watching();
    const rounds = () => watch.at('db.move_round', moveId).length;
    await watch.seen('db.move_round', moveId);
    await watch.idle();
    // The next round is ten minutes after the last one, not on every turn.
    watch.turn(9 * MINUTE);
    await watch.idle();
    expect(rounds()).toBe(1);
    // Within fifteen minutes of the window, and still by the time of the engine.
    watch.turn(2 * MINUTE);
    await watch.seen('db.move_round', moveId, 2);
    await watch.idle();
    expect(rounds()).toBe(2);
    watch.turn(11 * MINUTE);
    await watch.seen('db.move_round', moveId, 3);
    await watch.idle();
    expect(rounds()).toBe(3);
    expect((await move(moveId)).state).toBe('ready');
    expect(watch.at('db.move_read_only', moveId)).toEqual([]);
  });

  it('opens the window of a ready move on time, after its last round', async () => {
    const { moveId } = await plantReady(multi.env);
    await setMove(multi.env, moveId, `window_at = now() + interval '3 minutes'`);
    const watch = watching();
    await watch.seen('db.move_round', moveId);
    await watch.idle();
    expect((await move(moveId)).state).toBe('ready');
    expect(watch.at('db.move_read_only', moveId)).toEqual([]);
    watch.turn(3 * MINUTE + 1_000);
    await stateIs(moveId, 'switched');
    const { readOnlyStartedAt, windowAt } = await move(moveId);
    const late = Number(readOnlyStartedAt) - windowAt.getTime();
    expect(late).toBeGreaterThanOrEqual(0);
    expect(late).toBeLessThan(MINUTE);
  });

  it('first ends what another run left: a switch, then a tenant that has switched without its marks', async () => {
    const copying = await plantMove(multi.env);
    await setMove(multi.env, copying.moveId, `window_at = now() + interval '20 minutes'`);
    const marks = await plantReady(multi.env, 'switched');
    await setHosted(multi.env, marks.tenantId, 'read_only', 'active');
    multi.platform.psql(
      `update platform.tenants set database_id = 'b' where id = '${marks.tenantId}'`,
    );
    await setMove(
      multi.env,
      marks.moveId,
      `switched_at = now(), cleanup_after = now() + interval '7 days'`,
    );
    const half = await plantReady(multi.env, 'switching');
    await setHosted(multi.env, half.tenantId, 'read_only', 'incoming');
    const rebuilt: string[] = [];
    const watch = watching({
      rebuildPointers: async ({ tenantId }: { tenantId: string }) => void rebuilt.push(tenantId),
    });
    await watch.seen('db.move_copying', copying.moveId);
    for (const { moveId, tenantId } of [half, marks]) {
      expect((await move(moveId)).stats).toMatchObject({ sourceMoved: true, queueRebuilt: true });
      expect(await hostedAt(multi.env, tenantId)).toEqual(['moved', 'active']);
    }
    const { tenantId: first } = half;
    expect(rebuilt).toEqual([first, first, marks.tenantId, marks.tenantId]);
  });

  it('does the rest in its turn: minutes, an abort, a cleaning; and a refused move stops nobody', async () => {
    const later = await plantMove(multi.env);
    const refused = await plantMove(multi.env);
    // Refused before anything else: the tenant has an open deletion.
    multi.platform.psql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state)
       values ('${newId()}', '${refused.tenantId}', 'delete', 'queued')`,
    );
    await setMove(multi.env, refused.moveId, `window_at = now() + interval '1 hour'`);
    const given = await plantReady(multi.env);
    await setMove(
      multi.env,
      given.moveId,
      `cursor = cursor || '{"abort_requested": true}', error = 'verify_failed'`,
    );
    const old = await plantReady(multi.env, 'switched');
    await setHosted(multi.env, old.tenantId, 'moved', 'active');
    multi.platform.psql(
      `update platform.tenants set database_id = 'b' where id = '${old.tenantId}'`,
    );
    const done = `'{"sourceMoved": true, "queueRebuilt": true}'`;
    await setMove(
      multi.env,
      old.moveId,
      `stats = ${done}, switched_at = now(), cleanup_after = now()`,
    );
    const stuck = await plantReady(multi.env, 'cleaning');
    await setMove(multi.env, stuck.moveId, `error = 'lives_here'`);

    const watch = watching();
    await stateIs(old.moveId, 'done');
    expect((await move(refused.moveId)).state).toBe('failed');
    expect((await move(given.moveId)).state).toBe('aborted');
    // Its window is days away: nothing is copied yet, but the notice waits for the minutes.
    expect(await move(later.moveId)).toMatchObject({ state: 'scheduled', expectedMinutes: 1 });
    await watch.idle();
    const { text } = await watch.end();
    expect(text).toContain('operation_open: the tenant has an open deletion');
    expect(text).toContain('reporting copy of b: not configured here');
    expect(
      text.match(new RegExp(`${stuck.moveId} .*needs a person: lives_here`, 'g')),
    ).toHaveLength(1);
    expect((await move(stuck.moveId)).state).toBe('cleaning');
  });

  it('comes back by itself to a cleaning that waits for an archive run', async () => {
    const { moveId, tenantId } = await plantReady(multi.env, 'switched');
    await setHosted(multi.env, tenantId, 'moved', 'active');
    multi.platform.psql(
      `update platform.tenants set database_id = 'b' where id = '${tenantId}';
       insert into platform.archive_runs
           (database_id, part, period_from, period_to, state, expected)
         values ('main', 'tenant_time.test', '2020-01-01Z', '2020-02-01Z', 'copied',
                 '{"${tenantId}": 1}')`,
    );
    const endRun = () =>
      multi.platform.psql(
        `update platform.archive_runs set state = 'done' where part = 'tenant_time.test'`,
      );
    onTestFinished(() => {
      multi.platform.psql(`delete from platform.archive_runs where part = 'tenant_time.test'`);
    });
    await setMove(
      multi.env,
      moveId,
      `stats = '{"sourceMoved": true, "queueRebuilt": true}', switched_at = now(),
       cleanup_after = now()`,
    );
    const watch = watching();
    await pollUntil(async () => (await move(moveId)).error === 'archive_run_open');
    // It does the work of others meanwhile.
    const other = await plantReady(multi.env);
    await stateIs(other.moveId, 'switched');
    expect((await move(moveId)).state).toBe('switched');
    endRun();
    await watch.idle();
    watch.turn(2 * MINUTE);
    await stateIs(moveId, 'done');
    const { text } = await watch.end();
    expect(text).not.toContain('needs a person');
  });

  it('moves a tenant with a generated table, and its placed type reads the same', async () => {
    const tenantId = await tenantIn();
    const field = newId();
    const plan = {
      v: 1 as const,
      typeId: newId(),
      columns: [{ fieldId: field, kind: 'numeric' as const, text: false, indexed: true }],
    };
    const table: TableName = `tenant.${await seedPlanned(tenantId, plan, 'tenant', multi.env)}`;
    const options = { env: multi.env, tenantIds: [tenantId], log: () => {}, retryPauseMs: 50 };
    expect((await applyGeneratedMigrations(options)).failed).toEqual([]);
    const values = [3, 1, 2];
    const rows = values.map((value) => ({
      ...newRow('tenant.records_v2', tenantId),
      type_id: plan.typeId,
      [fieldColumn(field)]: value,
    }));
    await addRows(side('main'), table, rows);
    // As a type is once it lives in its own table; the job that brings it there is not in this case.
    multi.main.psql(
      `set session_replication_role = replica;
       update ${PLACEMENTS} set state = 'moved' where tenant_id = '${tenantId}'`,
    );
    // As the app reads it, through the route of the moment.
    const read = () =>
      tenantDbFor(tenantId, 'client', multi.env).read(async (tx) => ({
        placed: await tx.query(
          'select type_id, state, plan from tenant.record_type_placements where tenant_id = $1::uuid',
          [tenantId],
        ),
        rows: await tx.query(
          `select id, ${fieldColumn(field)} as value from ${table}
            where tenant_id = $1::uuid and type_id = $2::uuid order by 2`,
          [tenantId, plan.typeId],
        ),
      }));
    const before = await read();
    expect(before.rows).toHaveLength(3);
    expect(before.placed).toMatchObject([{ type_id: plan.typeId, state: 'moved', plan }]);
    const moveId = await addMove(multi.env, tenantId);
    await setMove(multi.env, moveId, 'notice_hours = 0, window_at = now()');
    const watch = watching();
    await stateIs(moveId, 'switched');
    await watch.end();
    expect(await hostedAt(multi.env, tenantId)).toEqual(['moved', 'active']);
    expect(await read()).toEqual(before);
  });
});
