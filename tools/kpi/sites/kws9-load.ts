// KWS9 (./kws9.mjs), part (e): what a flood that reaches the door's table does to the sign-in.
// `node --import tsx tools/kpi/sites/kws9-load.ts <json>` with `{ run, minutes, quiet }`, its
// environment pointed at the measurement's own database; prints `KWS9_LOAD <json>`. In this order:
//
//  1. a workspace with the people who will sign in, and the bodies of all sendings
//     (./kws9-tickets.ts);
//  2. the client API, the door with its load (./kws9-flood.ts) and the people (./kws9-signins.mjs),
//     each a process of its own and on cores of its own where the machine has them: on the host the
//     sites are a project of their own and share only the database with the sign-in; every core is
//     kept awake from here on (./kws9-awake.mjs), and what the seeding left is written away;
//  3. sign-ins from the first second to the last, and beside them the load by the plan
//     (./kws9-load-plan.mjs): in turns with no load, then unbroken, then in turns again;
//     without load the door still works, but asks no table (./kws9-flood.ts);
//  4. the rows counted, the clock 25 hours on (every end in the table 25 hours back), and the
//     cron's own job at once and after a minute; after two minutes what is still there is counted.
//
// `quiet`: a trial of the measurement itself. Nothing reaches the table, both states are the same.
//
// Every sign-in's times stay in `.tmp/kws9-signins.json` until the next run.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:net';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { newId } from '../../../packages/db/src/id.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import { jobs } from '../../../packages/server/src/cron.ts';
import { CRON_BUDGET_MS } from '../../../packages/server/src/routes/cron.ts';
import { DOOR_CLEAN_JOB } from '../../../packages/server/src/sites/door/clean-job.ts';
import type { DoorRule, SiteRef } from '../../../packages/server/src/sites/door/index.ts';
import { seedTenant } from '../../../packages/server/src/testing.ts';
import { psql } from '../../db/lib.mjs';
import { hostRequest, sleep } from '../../rehearse/lib.mjs';
import { repoRoot } from '../lib.mjs';
import type { FloodResult } from './kws9-flood.ts';
import { coresFor, LOAD_RULE, loadPlan, mailOf } from './kws9-load-plan.mjs';
import { p95, signInTimes } from './kws9-ratio.mjs';
import { running } from './lib.mjs';

interface People {
  signIns: { at: number; ask: number; enter: number }[];
  failed: Record<string, number>;
  latestMs: number;
}

const { run, minutes, quiet } = JSON.parse(process.argv[2] ?? '{}') as {
  run: string;
  minutes: number;
  quiet: boolean;
};
const plan = loadPlan(minutes);
const started = Date.now();
const say = (line: string) =>
  console.log(`(e) ${line} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
const TSX = ['--import', 'tsx'];

/** The busy share of each core since `before`, in percent; what keeps it awake is not work. */
function busySince(before: number[][] | null): { now: number[][]; busy: number[] } {
  const now = readFileSync('/proc/stat', 'utf8')
    .split('\n')
    .filter((line) => /^cpu\d/.test(line))
    .map((line) => {
      const times = line.split(/\s+/).slice(1).map(Number);
      const all = times.slice(0, 8).reduce((sum, n) => sum + n, 0);
      // Idle, waiting for a disk, and nice.
      return [all, (times[3] ?? 0) + (times[4] ?? 0) + (times[1] ?? 0)];
    });
  const busy = now.map(([all = 0, idle = 0], core) => {
    const [allThen = 0, idleThen = 0] = before?.[core] ?? [];
    return Math.round(100 * (1 - (idle - idleThen) / Math.max(1, all - allThen)));
  });
  return { now, busy };
}

const platform = <T>(text: string, values: unknown[] = []): Promise<T[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, values)) as Promise<T[]>;
const countOf = async (what: string): Promise<number> => {
  const [row] = await platform<{ n: number }>(`select count(*)::int as n from ${what}`);
  return row?.n ?? Number.NaN;
};
const USED = `platform.door_marks where key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-'`;
const EXPIRED = 'platform.door_marks where expires_at <= now()';
/** What the sign-in itself keeps there: its codes, and its counters by address and by mail. */
const NOT_OF_THE_SIGN_IN = `auth.verification
  where identifier not like '%@kws9.test' and identifier !~ '^rate-limit:30[.][0-9.]+[|]/'`;

async function seedPeople(): Promise<{ tenantId: string; host: string }> {
  const owner = 'owner@kws9.test';
  const { tenantId, host } = await seedTenant({
    subdomain: `kws9${run}`,
    users: [owner],
    plan: 'kws9',
  });
  const emails = Array.from({ length: plan.signIns }, (_, i) => mailOf(i));
  const ids = emails.map(() => newId());
  await platform(
    `insert into auth."user" (id, name, email, email_verified)
     select id, 'Person', email, true from unnest($1::uuid[], $2::text[]) as p (id, email)`,
    [ids, emails],
  );
  await platform(
    `insert into auth.member (id, organization_id, user_id, role, created_at)
     select id, $1::uuid, user_id, 'member', now() from unnest($2::uuid[], $3::uuid[]) as m (id, user_id)`,
    [tenantId, emails.map(() => newId()), ids],
  );
  // What the seeding left to be tidied up is done now, and not in the middle of the measurement.
  for (const table of ['auth."user"', 'auth.member']) await platform(`vacuum analyze ${table}`);
  return { tenantId, host };
}

/** Whether a command that only tries whether there is one ends well. */
const has = (command: string, ...args: string[]) => spawnSync(command, args).status === 0;

const pinned = has('taskset', '-c', '0', 'true');
const cores = pinned ? coresFor(availableParallelism()) : null;
const canWake = pinned && has('chrt', '--idle', '0', 'nice', '-n', '19', 'true');

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

await running(async (defer: (end: () => unknown) => void) => {
  const folder = join(repoRoot, '.tmp', `kws9-${run}`);
  const inbox = join(folder, 'inbox');
  mkdirSync(inbox, { recursive: true });
  defer(() => rmSync(folder, { recursive: true, force: true }));

  /** A process on `core`, ended with this one; `failed` rejects when it ends badly. */
  const start = (args: string[], core?: string, env = process.env, behind = false) => {
    const command = [
      ...(behind ? ['chrt', '--idle', '0', 'nice', '-n', '19'] : []),
      ...(core === undefined ? [] : ['taskset', '-c', core]),
      process.execPath,
    ];
    const child = spawn(command[0] as string, [...command.slice(1), ...args], {
      cwd: repoRoot,
      env,
      detached: behind,
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    const over = once(child, 'exit') as Promise<[number | null, string | null]>;
    defer(async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      const late = setTimeout(() => child.kill('SIGKILL'), 5_000);
      await over;
      clearTimeout(late);
    });
    const failed = over.then(([code, signal]) => {
      if (code !== 0) throw new Error(`${args.at(-1)?.slice(0, 80)} ended with ${code ?? signal}`);
    });
    failed.catch(() => {});
    return { child, failed };
  };
  type Started = ReturnType<typeof start>;
  /** The next message of a process, which is an error when it ends first. */
  const answerOf = async <T>({ child, failed }: Started): Promise<T> => {
    const message = once(child as ChildProcess, 'message').then(([said]) => said as T);
    const ended = failed.then(() => {
      throw new Error('a process of (e) ended without an answer');
    });
    ended.catch(() => {});
    return Promise.race([message, ended]);
  };

  const port = await freePort();
  Object.assign(process.env, {
    APP_DOMAIN: `localhost:${port}`,
    APP_ENV: 'development',
    FAKE_INBOX_DIR: inbox,
    RESEND_API_KEY: '',
    STRIPE_SECRET_KEY: '',
    MIN_CLIENT_BUILD: '',
  });
  const workspace = await seedPeople();
  const host = `${workspace.host}:${port}`;
  const rule: DoorRule = { ...LOAD_RULE, usedBy: 'door', name: `kws9-load-${run}` };
  const sites: SiteRef[] = Array.from({ length: plan.sites }, (_, i) => ({
    tenantId: newId(),
    siteId: newId(),
    host: `s${i}.kws9.test`,
  }));
  const file = join(folder, 'sendings');
  const order = { file, minutes, sites, rule, quiet };
  const holds = Math.ceil(plan.seconds) + 3600;
  await start([...TSX, 'tools/kpi/sites/kws9-tickets.ts', JSON.stringify({ ...order, holds })])
    .failed;
  say(`${plan.sendings} tickets and sums made`);

  start([...TSX, 'apps/client/server/index.ts'], cores?.api, {
    ...process.env,
    PORT: String(port),
  });
  const isUp = () =>
    hostRequest(port, `localhost:${port}`, '/api/health', { timeoutMs: 2_000 }).then(
      ({ status }: { status: number }) => status === 200,
      () => false,
    );
  for (let tries = 0; !(await isUp()); tries += 1) {
    if (tries >= 240) throw new Error('the client API does not answer');
    await sleep(250);
  }
  const flood = start(
    [...TSX, 'tools/kpi/sites/kws9-flood.ts', JSON.stringify(order)],
    cores?.door,
  );
  const guests = { minutes, port, host, inbox };
  const signing = start(
    ['tools/kpi/sites/kws9-signins.mjs', JSON.stringify(guests)],
    cores?.people,
  );
  await Promise.all([answerOf(flood), answerOf(signing)]);
  for (let core = 0; canWake && core < availableParallelism(); core += 1) {
    start(['tools/kpi/sites/kws9-awake.mjs'], String(core), process.env, true);
  }
  // As the superuser: nobody else may.
  psql('checkpoint');
  const usedBefore = await countOf(USED);

  const zero = Date.now() + 1_000;
  const answers = Promise.all([
    answerOf<{ result: FloodResult }>(flood),
    answerOf<{ result: People }>(signing),
  ]);
  answers.catch(() => {});
  signing.child.send({ start: zero });
  flood.child.send({ start: zero });
  /** Waits for that second; a process that breaks ends the run now, and not when its time is over. */
  const until = (seconds: number) => {
    const reached = sleep(Math.max(0, zero + seconds * 1000 - Date.now()));
    return Promise.race([reached, answers.then(() => reached)]);
  };
  const busy: Record<string, number[]> = {};
  const { warm, long, gap } = plan;
  let longMarks = 0;
  for (const [name, from, to] of [
    ['before', warm, long.from - gap],
    ['load', long.from, long.to],
    ['after', long.to + gap, plan.seconds],
  ] as [string, number, number][]) {
    await until(from);
    const then = busySince(null).now;
    await until(to);
    busy[name] = busySince(then).busy;
    // In the seconds without a sending on both sides of the unbroken load.
    if (name !== 'after') {
      await sleep(1_000);
      longMarks = (await countOf(USED)) - longMarks;
    }
    say(`${name}: over`);
  }
  const [{ result: sent }, { result: signed }] = await answers;
  const { value: times, also } = signInTimes(plan, signed.signIns);
  writeFileSync(
    join(repoRoot, '.tmp', 'kws9-signins.json'),
    JSON.stringify({ minutes, quiet, value: times, also, signIns: signed.signIns }),
  );
  const people = { failed: signed.failed, latestMs: signed.latestMs };
  if (Object.keys(sent.refused).length > 0) {
    throw new Error(
      `the door refused of ${sent.sent} sendings ${JSON.stringify(sent.refused)}: the tickets or sums made are not real`,
    );
  }
  if (quiet) {
    const result = { quiet, value: times, also, people, cores, awake: canWake, busy };
    console.log(`KWS9_LOAD ${JSON.stringify(result)}`);
    return;
  }
  const authRows = await countOf(NOT_OF_THE_SIGN_IN);
  const marks = (await countOf(USED)) - usedBefore;

  // The clock 25 hours on. `door-clean` as the cron route calls it, for a tenant and with its time.
  await platform(`update platform.door_marks set expires_at = expires_at - interval '25 hours'`);
  const shifted = Date.now();
  const expired = await countOf(EXPIRED);
  const job = jobs.find(({ name }) => name === DOOR_CLEAN_JOB);
  if (job === undefined) throw new Error(`the cron has no job ${DOOR_CLEAN_JOB}`);
  const clean = async (): Promise<void> => {
    const began = Date.now();
    const remainingMs = () => Math.max(0, CRON_BUDGET_MS - (Date.now() - began));
    await job.run(workspace.tenantId, { remainingMs, expired: () => remainingMs() === 0 });
  };
  await clean();
  const leftAtOnce = await countOf(EXPIRED);
  await sleep(shifted + 60_000 - Date.now());
  await clean();
  await sleep(shifted + 120_000 - Date.now());
  const expiredLeft = await countOf(EXPIRED);
  say('cleaned');

  const { doorMs, long: unbroken, ...flooded } = sent;
  const result = {
    value: {
      ...unbroken,
      perSecond: unbroken.sent / unbroken.seconds,
      marks: longMarks,
      ...times,
      authRows,
      expiredLeft,
    },
    also,
    flood: { ...flooded, marks, doorP95: p95(doorMs) },
    people,
    cores,
    awake: canWake,
    busy,
    expired,
    leftAtOnce,
  };
  console.log(`KWS9_LOAD ${JSON.stringify(result)}`);
});
process.exit(0);
