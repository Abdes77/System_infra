// The first region is lost and stays down (TS7CS09b; docs/design/part-31.md 2.14, Q31.34) on two private
// clusters: `main` of the environment with the platform in it, `b` and `c` of the registry. The sealed
// password of the standby's client of `c` is wrong. The registry is read on the platform's standby, the
// platform, `main` and `b` are opened on B and `c` is named as lost, without stopping anything. While A
// stays down the commands that look at the registry answer within seconds, with the variables of before
// and with those of after; and a second switch, once the credential of `c` was put right, moves `c`
// alone and does not stop on what was switched before.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { loadKeyRings } from '../../../packages/db/src/seal.ts';
import {
  listStandbyRows,
  openCredentials,
  setStandbyCredential,
} from '../../../packages/db/src/standby-registry.ts';
import { setCredential } from '../../db/databases.mjs';
import { waitFor } from '../pg-local.mjs';
import { runInit } from '../setup.mjs';
import { runStatus } from '../status.mjs';
import { runSwitch } from '../switch.mjs';
import { runWatch } from '../watch.mjs';
import {
  addRegistryPair,
  captureOutput,
  leaksOf,
  onDatabase,
  PAIR_START_MS,
  usePair,
} from './support.ts';

const CASE_MS = 180_000;
/** Both sides of the platform are given 5 s, the lost one refuses at once: seconds, not minutes. */
const ANSWER_MS = 20_000;
const MARKER = `Mk${randomBytes(6).toString('hex')}`;
const pair = usePair({
  passwords: Object.fromEntries(
    ['migrator', 'client', 'admin', 'dispatch', 'replicator', 'backup'].map((role) => [
      role,
      `${MARKER}${role}`,
    ]),
  ),
});
type Env = Record<string, string | undefined>;
let fixture: Awaited<ReturnType<typeof addRegistryPair>>;
let before: Env;
let after: Env;
const tenants = { b: newId(), c: newId() };
const events = { b: newId(), c: newId() };

const folder = mkdtempSync(join(tmpdir(), 'standby-lost-region-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const file = (name: string) => join(folder, `${name}.json`);
type State = {
  names: string[];
  lost: { databaseId: string; reason: string; switched?: boolean }[];
};
const stateOf = (name: string) => JSON.parse(readFileSync(file(name), 'utf8')) as State;

const target = {
  name: 'client',
  driver: 'local',
  region: 'eu',
  healthUrl: 'http://127.0.0.1:1/api/health',
  variables: ['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL'],
  copyVariables: ['REPORTING_TENANT_DATABASE_URL', 'REPORTING_TENANT_DATABASE_URL_*'],
};

/** The admin's: `jobs:rebuild --staff`, one of the after-commands, writes on its new databases. */
const adminTarget = { ...target, name: 'admin', copyVariables: undefined };

async function run(command: () => Promise<number>) {
  const started = performance.now();
  const { value: code, text } = await captureOutput(command);
  expect(leaksOf(text, MARKER)).toEqual([]);
  return { code, text, ms: performance.now() - started };
}
/** A disaster switch of `eu`; what the client was given. */
async function disaster(env: Env, argv: string[], state: string) {
  const given: Record<string, string>[] = [];
  const r = await run(() =>
    runSwitch({
      argv: ['--disaster', '--region', 'eu', ...argv, '--state', file(state)],
      env,
      targets: [target, adminTarget],
      hosting: {
        local: ({ name }: { name: string }, variables: Record<string, string>) => {
          if (name === 'client') given.push(variables);
        },
        healthFetch: async () => new Response('ok'),
      },
    }),
  );
  return { ...r, given };
}
const onB = <T>(work: Parameters<typeof onDatabase<T>>[1]) =>
  onDatabase(pair().b.url('erp', 'migrator'), work);
const stateOnB = async (id: string) =>
  (await onB((sql) => listStandbyRows(sql))).find((r) => r.id === id)?.state;
/** The port the registry's client credential of `id` names, on the platform of B. */
const servedAt = async (id: string) => {
  const urls = await onB((sql) => openCredentials(sql, id, fixture.keys, 'database_credentials'));
  return Number(new URL(urls.get('client') as string).port);
};
/** How many sealed `dispatch` credentials of `b` there are in both tables, on the platform of B. */
const queuesOfB = async () => {
  const [row] = await onB(
    (sql) => sql`
      select (select count(*) from platform.database_credentials
               where database_id = 'b' and role = 'dispatch')::int
           + (select count(*) from platform.standby_credentials
               where database_id = 'b' and role = 'dispatch')::int as n`,
  );
  return row?.n;
};
async function traceOnB(id: 'b' | 'c') {
  const [row] = await pair().b.query(
    `erp_${id}`,
    `select coalesce((select epoch from tenant.change_feed_epoch
                       where tenant_id = '${tenants[id]}'), 1)::int as epoch,
            (select count(*)::int from jobs.due where outbox_id = '${events[id]}') as pointers`,
  );
  return row;
}
async function refusal(url: string): Promise<string> {
  const sql = postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 5 });
  try {
    await sql`select 1`;
    return 'ok';
  } catch (e) {
    return String((e as { code?: string }).code ?? 'unknown');
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

beforeAll(async () => {
  const { a, b } = pair();
  // Three subscriptions on B: with the 4 workers of the default one is left to copy tables.
  await b.query('postgres', 'alter system set max_worker_processes = 24');
  await b.query('postgres', 'alter system set max_logical_replication_workers = 16');
  await b.restart();
  fixture = await addRegistryPair(pair(), 'b');
  await addRegistryPair(pair(), 'c', fixture.env.DATABASE_SECRET_KEYS);
  const shell = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    DATABASE_SECRET_KEYS: fixture.env.DATABASE_SECRET_KEYS,
    SWITCH_CLIENT_PLATFORM_DATABASE_URL: b.url('erp', 'client'),
    SWITCH_CLIENT_TENANT_DATABASE_URL: b.url('erp', 'client'),
    SWITCH_ADMIN_PLATFORM_DATABASE_URL: b.url('erp', 'admin'),
    SWITCH_ADMIN_TENANT_DATABASE_URL: b.url('erp', 'admin'),
  };
  before = { ...shell, ...pair().primaryEnv, ...pair().standbyVars };
  after = {
    ...shell,
    ...pair().standbyEnv,
    STANDBY_URLS: `main=${a.url('erp', 'migrator')}`,
    STANDBY_REPLICATOR_URLS: `main=${a.url('erp', 'replicator')}`,
    STANDBY_SOURCE_URLS: `main=${b.url('erp', 'replicator')}`,
  };
  await onDatabase(a.url('erp', 'migrator'), async (sql) => {
    await sql`insert into platform.plans (key, name) values ('testing', 'Testing')
              on conflict (key) do nothing`;
    await sql`update platform.databases set accepts_new = true where id in ('b', 'c')`;
    for (const id of ['b', 'c'] as const) {
      await sql`insert into platform.tenants
                  (id, name, subdomain, status, database_id, plan_key, created_at)
                values (${tenants[id]}, ${id}, ${`tenant-${id}`}, 'active', ${id}, 'testing', now())`;
    }
    const wrong = new URL(b.url('erp_c', 'client'));
    wrong.password = `${MARKER}wrong`;
    await setStandbyCredential(sql, { id: 'c', role: 'client' }, wrong.toString(), fixture.keys);
    // `b` has a job queue on both sides; the ring of its credentials is not in the operator's shell.
    const rings = loadKeyRings({
      DATABASE_SECRET_KEYS: fixture.env.DATABASE_SECRET_KEYS,
      DATABASE_DISPATCH_SECRET_KEYS: `q1:${randomBytes(32).toString('base64')}`,
    });
    const queue = { id: 'b', role: 'dispatch' };
    await setCredential(sql, queue, a.url('erp_b', 'dispatch'), rings);
    await setStandbyCredential(sql, queue, b.url('erp_b', 'dispatch'), rings);
  });
  for (const id of ['b', 'c'] as const) {
    await a.query(
      `erp_${id}`,
      `insert into tenant.outbox (tenant_id, id, topic, payload)
       values ('${tenants[id]}', '${events[id]}', 'test.before', '{}')`,
    );
  }
  const init = await run(() => runInit({ argv: ['--registry'], env: before }));
  expect(init.code, init.text).toBe(0);
  // What init wrote last, the state of the last pair, has to reach the copy of the registry.
  await waitFor(async () => (await stateOnB('c')) === 'streaming', {
    timeoutMs: 60_000,
    label: 'the rows of the registry to reach B',
  });
  await a.kill();
}, PAIR_START_MS);

describe('the first region is lost', () => {
  it('the plan reads the registry on the copy, names c as lost and changes nothing', {
    timeout: CASE_MS,
  }, async () => {
    const r = await disaster(before, [], 'first');
    expect(r.code).toBe(1);
    expect(r.text).toContain('the registry is read from the copy at its standby');
    expect(r.text).toMatch(
      /lost: c is not switched and stays on its old side: c standby erp_client: its credential does not log in/,
    );
    expect(r.text).toContain('run again with --confirm main,b to switch');
    // What the switch costs b is said before it is confirmed (finding TS7C-merge-2 M6).
    for (const which of ['', 'standby ']) {
      expect(r.text).toContain(
        `deleted for good at the swap: the sealed ${which}dispatch credential of b`,
      );
    }
    expect(r.text).toMatch(/no jobs run for b after the switch, until a new one is stored/);
    expect(r.text).toMatch(/the gate of b ends with the swap: .*set --id b --state active/);
    expect(await queuesOfB()).toBe(2);
    // A name more than the run switches confirms nothing.
    const wrong = await disaster(before, ['--confirm', 'main,b,c'], 'first');
    expect(wrong.code).toBe(1);
    expect(wrong.text).toContain('--confirm does not name the pairs of this switch (main, b)');
    expect(await refusal(pair().b.url('erp', 'client'))).toBe('42501');
  });

  it('the platform, main and b are served on B, c is named as lost, exit 0', {
    timeout: CASE_MS,
  }, async () => {
    const { b } = pair();
    const r = await disaster(before, ['--confirm', 'main,b'], 'first');
    expect(r.code, r.text).toBe(0);
    expect(stateOf('first')).toMatchObject({ names: ['main', 'b'], lost: [{ databaseId: 'c' }] });
    expect(r.text).toMatch(/registry \(region eu\): b swapped in [\d.]+ s/);
    expect(r.text).toMatch(
      /no jobs run for b: its new primary has no credential for role dispatch/,
    );
    expect(r.text.match(/the gate of b ends with the swap: /g)).toHaveLength(2);
    expect(await queuesOfB()).toBe(0);
    for (const db of ['erp', 'erp_b']) expect(await refusal(b.url(db, 'client'))).toBe('ok');
    expect(await refusal(b.url('erp_c', 'admin'))).toBe('42501');
    expect(await servedAt('b')).toBe(b.port);
    expect(await servedAt('c')).toBe(pair().a.port);
    expect([await stateOnB('main'), await stateOnB('b'), await stateOnB('c')]).toEqual([
      'switched',
      'switched',
      'streaming',
    ]);
    // The after-commands ran over b's tenant and left out the one of c, which nothing serves.
    expect(await traceOnB('b')).toEqual({ epoch: 2, pointers: 1 });
    expect(await traceOnB('c')).toEqual({ epoch: 1, pointers: 0 });
    // The reporting copies of what was switched are gone from the app, and c's is not touched.
    expect(r.given).toHaveLength(1);
    expect(r.given[0]).toMatchObject({
      REPORTING_TENANT_DATABASE_URL: '',
      REPORTING_TENANT_DATABASE_URL_B: '',
    });
    expect(r.given[0]).not.toHaveProperty('REPORTING_TENANT_DATABASE_URL_C');
  });

  for (const [label, env] of [
    ['before', () => before],
    ['after', () => after],
  ] as const) {
    it(`while it is down, status and watch answer within seconds with the variables of ${label}`, {
      timeout: CASE_MS,
    }, async () => {
      const status = await run(() => runStatus({ argv: ['--registry'], env: env() }));
      expect(status.ms).toBeLessThan(ANSWER_MS);
      expect(status.code).toBe(1);
      expect(status.text).toMatch(/^c: unreachable, /m);
      expect(status.text).toContain('b: no standby');
      expect(status.text).toContain('main: no standby');
      const argv = ['--registry', '--once', '--interval', '1'];
      const watch = await run(() => runWatch({ argv, env: env() }));
      expect(watch.ms).toBeLessThan(ANSWER_MS);
      expect(watch.code).toBe(1);
      expect(watch.text).toContain('"unprotected":["b","main"]');
      // A watcher does not undo what the switch wrote.
      expect(await stateOnB('b')).toBe('switched');
    });
  }

  it('a second switch does not stop on what is switched: c alone, once its credential is right', {
    timeout: CASE_MS,
  }, async () => {
    const { b } = pair();
    // Nothing is left to switch: said so, with every reason, and no half run.
    const none = await disaster(before, ['--confirm', 'c'], 'second');
    expect(none.code).toBe(1);
    expect(none.text).toMatch(/no database can be switched: .*b \(its standby is the old side/);

    await onB((sql) =>
      setStandbyCredential(
        sql,
        { id: 'c', role: 'client' },
        b.url('erp_c', 'client'),
        fixture.keys,
      ),
    );
    const r = await disaster(before, ['--confirm', 'c'], 'second');
    expect(r.code, r.text).toBe(0);
    expect(r.text).toContain('left out: b: its standby is the old side of an earlier switch');
    expect(stateOf('second').names).toEqual(['c']);
    expect(await servedAt('c')).toBe(b.port);
    expect(await servedAt('b')).toBe(b.port);
    expect(await refusal(b.url('erp_c', 'client'))).toBe('ok');
    // The after-commands reached the platform on B although the variables still name A.
    expect(await traceOnB('c')).toEqual({ epoch: 2, pointers: 1 });
  });
});
