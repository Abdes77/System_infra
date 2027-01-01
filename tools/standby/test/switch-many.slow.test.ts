// Six databases switched side by side (TS7CS09d; tools/standby/switch.mjs, docs/design/part-31.md 2.14,
// Q31.34, Q31.35) on two private clusters: the platform and `main` of the environment, each a database of
// its own, and `b`, `c`, `d` and `e` of the registry. First a planned switch from A to B while a client
// writes to every one of them; then A is rebuilt as the standby and B is lost, not refusing but silent: a
// port that takes every connection and never says a word. The disaster switch goes back to A. The model of
// 25 such pairs, with a clock of its own: switch-many.test.ts.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../packages/db/src/migrate.ts';
import { loadSecretKeys } from '../../../packages/db/src/seal.ts';
import {
  type CredentialTable,
  openCredentials,
} from '../../../packages/db/src/standby-registry.ts';
import { waitFor } from '../pg-local.mjs';
import { runInit } from '../setup.mjs';
import { runSwitch } from '../switch.mjs';
import {
  addRegistryPair,
  captureOutput,
  leaksOf,
  onDatabase,
  PAIR_START_MS,
  usePair,
} from './support.ts';

const CASE_MS = 180_000;
/** One after the other the fences alone would take 66 s here. */
const LOST_LIMIT_MS = 60_000;
const IDS = ['b', 'c', 'd', 'e'];
const NAMES = ['platform', 'main', ...IDS];
const databaseOf = (name: string) => (name === 'platform' ? 'erp' : `erp_${name}`);
const MARKER = `Mk${randomBytes(6).toString('hex')}`;
const pair = usePair({
  passwords: Object.fromEntries(
    ['migrator', 'client', 'admin', 'dispatch', 'replicator', 'backup'].map((role) => [
      role,
      `${MARKER}${role}`,
    ]),
  ),
});
type Side = 'a' | 'b';
type Env = Record<string, string | undefined>;
const SECRET_KEYS = `k1:${randomBytes(32).toString('base64')}`;
const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: SECRET_KEYS });
const SYNTH = [
  'set role erp_migrator',
  'create schema synth',
  'create table synth.items (id bigserial primary key, note text not null)',
  'grant usage on schema synth to erp_client',
  'grant select, insert on synth.items to erp_client',
  'grant usage on sequence synth.items_id_seq to erp_client',
  'reset role',
].join('; ');

const folder = mkdtempSync(join(tmpdir(), 'standby-many-'));
const held = new Set<Socket>();
const silence = createServer((socket) => {
  held.add(socket);
  socket.on('error', () => {});
  socket.on('close', () => held.delete(socket));
});
afterAll(async () => {
  rmSync(folder, { recursive: true, force: true });
  for (const socket of held) socket.destroy();
  if (silence.listening) await new Promise((resolve) => silence.close(resolve));
});

/** The databases of the environment on `side`: the platform and `main` apart. */
const ownEnv = (side: Side): Record<string, string> => ({
  ...(side === 'a' ? pair().primaryEnv : pair().standbyEnv),
  MIGRATOR_TENANT_DATABASE_URL: pair()[side].url('erp_main', 'migrator'),
  CLIENT_TENANT_DATABASE_URL: pair()[side].url('erp_main', 'client'),
  ADMIN_TENANT_DATABASE_URL: pair()[side].url('erp_main', 'admin'),
});
const standbyVars = (from: Side, to: Side) => {
  const list = (side: Side, role: string) =>
    ['platform', 'main'].map((n) => `${n}=${pair()[side].url(databaseOf(n), role)}`).join(',');
  return {
    STANDBY_URLS: list(to, 'migrator'),
    STANDBY_REPLICATOR_URLS: list(to, 'replicator'),
    STANDBY_SOURCE_URLS: list(from, 'replicator'),
  };
};
/** The apps get their new addresses, and with them the after-commands. */
const target = {
  name: 'client',
  driver: 'local',
  region: 'eu',
  healthUrl: 'http://127.0.0.1:1/api/health',
  variables: ['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL'],
};
/** The admin's: `jobs:rebuild --staff`, one of the after-commands, writes on its new databases. */
const adminTarget = { ...target, name: 'admin' };
const shell = (from: Side, to: Side): Env => ({
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  DATABASE_SECRET_KEYS: SECRET_KEYS,
  ...ownEnv(from),
  ...standbyVars(from, to),
  SWITCH_CLIENT_PLATFORM_DATABASE_URL: pair()[to].url('erp', 'client'),
  SWITCH_CLIENT_TENANT_DATABASE_URL: pair()[to].url('erp_main', 'client'),
  SWITCH_ADMIN_PLATFORM_DATABASE_URL: pair()[to].url('erp', 'admin'),
  SWITCH_ADMIN_TENANT_DATABASE_URL: pair()[to].url('erp_main', 'admin'),
});

async function run(command: () => Promise<number>) {
  const started = performance.now();
  const { value: code, text } = await captureOutput(command);
  expect(leaksOf(text, MARKER)).toEqual([]);
  return { code, text, ms: Math.round(performance.now() - started) };
}
type Stage = { id: string; ms: number; result: Record<string, Record<string, unknown>> };
async function switchAll(mode: 'planned' | 'disaster', env: Env) {
  const file = join(folder, `${mode}.json`);
  const argv = [`--${mode}`, '--region', 'eu', '--confirm', NAMES.join(','), '--state', file];
  const hosting = { local: () => {}, healthFetch: async () => new Response('ok') };
  const r = await run(() => runSwitch({ argv, env, targets: [target, adminTarget], hosting }));
  expect(r.code, r.text).toBe(0);
  const state = readFileSync(file, 'utf8');
  expect(leaksOf(state, MARKER)).toEqual([]);
  const { stages } = JSON.parse(state) as { stages: Stage[] };
  const took = stages.filter((s) => s.ms >= 100).map((s) => `${s.id} ${s.ms} ms`);
  process.stderr.write(`switch-many ${mode}: wall ${r.ms} ms; ${took.join(', ')}\n`);
  return { ...r, resultOf: (id: string) => stages.find((s) => s.id === id)?.result ?? {} };
}
/** The side each credential of `id` names, read on the platform of `side`. */
const placesOf = (side: Side, id: string, table: CredentialTable) =>
  onDatabase(pair()[side].url('erp', 'migrator'), async (sql) => {
    const urls = await openCredentials(sql, id, keys, table);
    return Object.fromEntries(
      [...urls].map(([role, url]) => [
        role,
        Number(new URL(url).port) === pair().a.port ? 'a' : 'b',
      ]),
    );
  });
const allOn = (side: Side) => ({ migrator: side, replicator: side, client: side, admin: side });
async function expectServedOn(side: Side) {
  const other = side === 'a' ? 'b' : 'a';
  for (const name of NAMES) {
    const [row] = await onDatabase(
      pair()[side].url(databaseOf(name), 'client'),
      (sql) => sql`select inet_server_port() as port`,
    );
    expect(row?.port, name).toBe(pair()[side].port);
  }
  for (const id of IDS) {
    expect(await placesOf(side, id, 'database_credentials'), id).toEqual(allOn(side));
    expect(await placesOf(side, id, 'standby_credentials'), id).toEqual(allOn(other));
  }
}

/** Writes rows as erp_client, one after another, until an error; the ids the server acknowledged. */
function startWriter(url: string) {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const acked: string[] = [];
  const done = (async () => {
    try {
      for (;;) {
        const [row] =
          await sql`insert into synth.items (note) values ('load') returning id::text as id`;
        acked.push(row?.id);
      }
    } catch {
      // The fence ended the connection.
    } finally {
      await sql.end({ timeout: 1 }).catch(() => {});
    }
  })();
  return { acked, done };
}

beforeAll(async () => {
  // Six subscriptions on a server, each with up to two more for its first copy: PostgreSQL's
  // default of 4 workers would copy a table every few seconds.
  await Promise.all(
    [pair().a, pair().b].map(async (cluster) => {
      for (const [name, value] of [
        ['max_worker_processes', 40],
        ['max_logical_replication_workers', 30],
        ['max_replication_slots', 30],
        ['max_wal_senders', 30],
      ]) {
        await cluster.query('postgres', `alter system set ${name} = ${value}`);
      }
      await cluster.restart();
      await cluster.createDatabase('erp_main');
    }),
  );
  await Promise.all(
    (['a', 'b'] as const).map((side) => migrate({ env: ownEnv(side), log: () => {} })),
  );
  const own = {
    ...pair(),
    primaryEnv: ownEnv('a'),
    standbyEnv: ownEnv('b'),
    standbyVars: standbyVars('a', 'b'),
  };
  for (const id of IDS) await addRegistryPair(own, id, SECRET_KEYS);
  await Promise.all(
    NAMES.flatMap((name) => [pair().a, pair().b].map((c) => c.query(databaseOf(name), SYNTH))),
  );
  const init = await run(() => runInit({ argv: ['--registry'], env: shell('a', 'b') }));
  expect(init.code, init.text).toBe(0);
}, PAIR_START_MS);

describe('six databases side by side', () => {
  it('a planned switch under load loses no row and swaps each once', {
    timeout: CASE_MS,
  }, async () => {
    const writers = NAMES.map((n) => startWriter(pair().a.url(databaseOf(n), 'client')));
    await waitFor(async () => writers.every((w) => w.acked.length > 0), {
      label: 'every writer to have written',
    });
    const r = await switchAll('planned', shell('a', 'b'));
    await Promise.all(writers.map((w) => w.done));
    for (const [i, name] of NAMES.entries()) {
      const acked = writers[i]?.acked ?? [];
      const rows = await pair().b.query(
        databaseOf(name),
        'select id::text as id from synth.items order by synth.items.id',
      );
      const there = new Set(rows.map((x: { id: string }) => x.id));
      expect(acked.length, name).toBeGreaterThan(0);
      expect(
        acked.filter((id) => !there.has(id)),
        name,
      ).toEqual([]);
      expect(r.resultOf('fence')[name]).toMatchObject({ result: 'fenced' });
      expect(r.resultOf('open')[name]).toMatchObject({
        result: 'opened',
        oldPrimary: { result: 'cleaned' },
      });
    }
    for (const id of IDS) expect(r.resultOf('registry')[id]).toMatchObject({ result: 'swapped' });
    await expectServedOn('b');
  });

  it('a region that takes connections and never answers: all open and swapped, in one round of waits', {
    timeout: CASE_MS,
  }, async () => {
    const env = shell('b', 'a');
    const init = await run(() => runInit({ argv: ['--registry', '--rebuild'], env }));
    expect(init.code, init.text).toBe(0);
    // What init wrote last has to reach the copy of the registry.
    await waitFor(
      async () => {
        const rows = await pair().a.query(
          'erp',
          `select count(*)::int as n from platform.database_standbys where state = 'streaming'`,
        );
        return rows[0]?.n >= IDS.length;
      },
      { timeoutMs: 60_000, label: 'the rows of the registry to reach A' },
    );
    const { port } = pair().b;
    await pair().b.kill();
    await new Promise<void>((resolve, reject) => {
      silence.once('error', reject).listen(port, '127.0.0.1', resolve);
    });

    const r = await switchAll('disaster', env);
    for (const name of NAMES) {
      expect(r.resultOf('fence')[name], name).toMatchObject({ result: 'unreachable' });
      expect(r.resultOf('open')[name], name).toMatchObject({ result: 'opened' });
    }
    for (const id of IDS) expect(r.resultOf('registry')[id]).toMatchObject({ result: 'swapped' });
    await expectServedOn('a');
    expect(r.ms).toBeLessThan(LOST_LIMIT_MS);
  });
});
