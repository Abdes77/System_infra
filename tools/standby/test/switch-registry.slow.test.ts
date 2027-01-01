// A region switched over with the databases of the registry (TS7CS09b; tools/standby/switch.mjs and
// swap.mjs, docs/design/part-31.md 2.14, Q31.34, Q31.36) on two private clusters: `main` of the
// environment with the platform in it, and `b` and `d`, which only the registry leads to. One story, in
// this order: a wrong password is found before the fence; a planned switch of `eu`, stopped between two
// swaps, then after a commit that the state file does not know, then at the hosting; the after-commands
// on B; a tenant of `b` in a process that had its pools open on A; the way back, after which every
// credential stands where it started; and a switch of another region, which leaves `eu` alone.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type Change,
  type TenantReadTx,
  WrongRegionError,
} from '../../../packages/db/src/contract.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { resetRegistryCaches } from '../../../packages/db/src/registry.ts';
import {
  credentialAad,
  type KeyRings,
  loadSecretKeys,
  openSecret,
  ringOf,
  sealSecret,
  standbyCredentialAad,
} from '../../../packages/db/src/seal.ts';
import {
  type CredentialTable,
  setStandbyCredential,
} from '../../../packages/db/src/standby-registry.ts';
import { endTenantPools, getTenantDb } from '../../../packages/db/src/tenant-db.ts';
import { commitChange } from '../../../packages/db/src/write-path.ts';
import { setCredential } from '../../db/databases.mjs';
import { runCleanup } from '../cleanup.mjs';
import { runCheck } from '../roles.mjs';
import { runInit } from '../setup.mjs';
import { runSwitch, STAGE_FNS } from '../switch.mjs';
import {
  addRegistryPair,
  captureOutput,
  leaksOf,
  onDatabase,
  PAIR_START_MS,
  usePair,
} from './support.ts';

const CASE_MS = 180_000;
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
type Side = 'a' | 'b';
type Fixture = Awaited<ReturnType<typeof addRegistryPair>>;
let fixture: Fixture;
let forward: Env;
/** The ring of the queue's credential (TS6BS14d); its key has the name of the other ring's on purpose. */
const QUEUE_RING = `k1:${randomBytes(32).toString('base64')}`;
const rings = (): KeyRings => ({
  keys: fixture.keys,
  dispatchKeys: () => loadSecretKeys({ DATABASE_SECRET_KEYS: QUEUE_RING }),
});
/** One tenant on each registered database, and one unprocessed event of it, written on A. */
const tenants = { b: newId(), d: newId() };
const events = { b: newId(), d: newId() };

const folder = mkdtempSync(join(tmpdir(), 'standby-region-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const file = (name: string) => join(folder, `${name}.json`);

/** The client's target: its new values name the side the switch opens. */
const target = {
  name: 'client',
  driver: 'manual',
  region: 'eu',
  variables: ['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL'],
  copyVariables: ['REPORTING_TENANT_DATABASE_URL', 'REPORTING_TENANT_DATABASE_URL_*'],
};
/** The admin's: `jobs:rebuild --staff`, one of the after-commands, writes on its new databases. */
const adminTarget = { ...target, name: 'admin', copyVariables: undefined };
/** What the operator's shell holds while `from` is the first side and `to` its standby. */
function shell(from: Side, to: Side): Env {
  const p = pair();
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    ...(from === 'a' ? p.primaryEnv : p.standbyEnv),
    STANDBY_URLS: `main=${p[to].url('erp', 'migrator')}`,
    STANDBY_REPLICATOR_URLS: `main=${p[to].url('erp', 'replicator')}`,
    STANDBY_SOURCE_URLS: `main=${p[from].url('erp', 'replicator')}`,
    DATABASE_SECRET_KEYS: fixture.env.DATABASE_SECRET_KEYS,
    DATABASE_DISPATCH_SECRET_KEYS: QUEUE_RING,
    SWITCH_CLIENT_PLATFORM_DATABASE_URL: p[to].url('erp', 'client'),
    SWITCH_CLIENT_TENANT_DATABASE_URL: p[to].url('erp', 'client'),
    SWITCH_ADMIN_PLATFORM_DATABASE_URL: p[to].url('erp', 'admin'),
    SWITCH_ADMIN_TENANT_DATABASE_URL: p[to].url('erp', 'admin'),
    BACKUP_DATABASES: `main=${p[from].url('erp', 'backup')}`,
  };
}

/** Runs a command as its command line does; what it printed is searched for URLs and passwords. */
async function run(command: () => Promise<number>) {
  const { value: code, text } = await captureOutput(command);
  expect(leaksOf(text, MARKER)).toEqual([]);
  return { code, text };
}
type StageFn = (typeof STAGE_FNS)['registry'];
async function switchRegion(
  env: Env,
  argv: string[],
  state: string,
  registry?: StageFn,
  stopAfter?: string,
) {
  const r = await run(() =>
    runSwitch({
      argv: [...argv, '--state', file(state)],
      env,
      targets: [target, adminTarget],
      stopAfter,
      ...(registry && { stageFns: { registry } }),
    }),
  );
  if (existsSync(file(state))) {
    expect(leaksOf(readFileSync(file(state), 'utf8'), MARKER)).toEqual([]);
  }
  return r;
}
type State = { stages: { id: string; result: Record<string, Record<string, unknown>> }[] };
const stagesOf = (state: string) => (JSON.parse(readFileSync(file(state), 'utf8')) as State).stages;
const EU = ['--planned', '--region', 'eu', '--confirm', 'main,b,d'];

const TABLES: [CredentialTable, typeof credentialAad][] = [
  ['database_credentials', credentialAad],
  ['standby_credentials', standbyCredentialAad],
];
/** Which side each sealed value of `id` names, read on the platform of `side`: `role: a | b`. */
async function placesOf(side: Side, id: string) {
  const p = pair();
  const out: Record<string, Record<string, Side>> = {};
  for (const [table, aad] of TABLES) {
    const rows = await p[side].query(
      'erp',
      `select role, sealed from platform.${table} where database_id = '${id}' order by role`,
    );
    out[table] = Object.fromEntries(
      rows.map((r: { role: string; sealed: string }) => {
        // Each under the ring of its role, on either side of a swap.
        const keys = ringOf(r.role, rings());
        const url = new URL(openSecret(r.sealed, aad(id, r.role), keys));
        expect(url.username).toBe(`erp_${r.role}`);
        // It opens in this place only.
        const other = aad === credentialAad ? standbyCredentialAad : credentialAad;
        expect(() => openSecret(r.sealed, other(id, r.role), keys)).toThrow();
        return [r.role, Number(url.port) === p.a.port ? 'a' : 'b'];
      }),
    );
  }
  return out;
}
const allOn = (side: Side, more: Record<string, Side> = {}) => ({
  admin: side,
  client: side,
  migrator: side,
  replicator: side,
  ...more,
});
/** The two rows of `id` in the registry on the platform of `side`. */
async function rowsOf(side: Side, id: string) {
  const [row] = await pair()[side].query(
    'erp',
    `select d.region, d.host, d.provider_ref->>'at' as at,
            s.state, s.region as standby_region, s.host as standby_host,
            s.provider_ref->>'at' as standby_at
       from platform.databases d join platform.database_standbys s on s.database_id = d.id
      where d.id = '${id}'`,
  );
  return row;
}
/** The feed epoch of the tenant of `id` and how many pointers its event has, in `erp_<id>` on `side`. */
async function traceOf(side: Side, id: 'b' | 'd') {
  const [row] = await pair()[side].query(
    `erp_${id}`,
    `select coalesce((select epoch from tenant.change_feed_epoch
                       where tenant_id = '${tenants[id]}'), 1)::int as epoch,
            (select count(*)::int from jobs.due where outbox_id = '${events[id]}') as pointers`,
  );
  return row;
}
/** The error code of connecting with `url` and running one statement, or `ok`. */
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

/**
 * Puts `url` into the sealed standby credential of (`id`, `role`) on the platform of `side` as it stands,
 * past the rule `setStandbyCredential` has: what an older tool or a hand may have left there. Answers
 * what puts the row back.
 */
async function forceStandby(side: Side, id: string, role: string, url: string) {
  const write = (sealed: string) =>
    onDatabase(
      pair()[side].url('erp', 'migrator'),
      (sql) => sql`
        insert into platform.standby_credentials (database_id, role, sealed, key_id)
        values (${id}, ${role}, ${sealed}, 'k1')
        on conflict (database_id, role) do update set sealed = excluded.sealed
        returning (select s.sealed from platform.standby_credentials s
                    where s.database_id = ${id} and s.role = ${role}) as was`,
    );
  const aad = standbyCredentialAad(id, role);
  const [row] = await write(sealSecret(url, aad, ringOf(role, rings())));
  const was = row?.was as string | null;
  return async () => {
    if (was !== null) await write(was);
    else {
      await onDatabase(
        pair()[side].url('erp', 'migrator'),
        (sql) => sql`delete from platform.standby_credentials
                      where database_id = ${id} and role = ${role}`,
      );
    }
  };
}

type Connect = (url: string, application: string) => ReturnType<typeof postgres>;
/**
 * `connect` whose transactions end with an error at their `n`-th statement by text (those of the swap
 * itself), or before the commit when they have fewer.
 */
function stopping(connect: Connect, n: number): Connect {
  return (url, application) => {
    const sql = connect(url, application);
    const begin = (work: (tx: unknown) => Promise<unknown>) =>
      sql.begin(async (tx) => {
        let count = 0;
        const unsafe = (...args: Parameters<typeof tx.unsafe>) => {
          count += 1;
          if (count === n) throw new Error('stopped at a statement');
          return tx.unsafe(...args);
        };
        const watched = new Proxy(tx, {
          get: (from, key) => (key === 'unsafe' ? unsafe : Reflect.get(from, key)),
        });
        const out = await work(watched);
        // Another transaction (of the proof) has no statement by text.
        if (count > 0) throw new Error('stopped at a statement: the commit');
        return out;
      });
    return new Proxy(sql, {
      get: (from, key) => (key === 'begin' ? begin : Reflect.get(from, key)),
    });
  };
}

// ---------- a process that serves the tenant ----------

/** The variables of an app whose platform database is on `side`. */
function serveFrom(side: Side) {
  const p = pair();
  for (const [name, value] of Object.entries(side === 'a' ? p.primaryEnv : p.standbyEnv)) {
    vi.stubEnv(name, value as string);
  }
}
const seen = async (tx: TenantReadTx) => {
  const [server] = await tx.query<{ port: number }>('select inet_server_port() as port');
  const rows = await tx.query<{ topic: string }>(
    `select topic from tenant.outbox where topic like 'test.%'
      union all select topic from tenant.outbox_v2 where topic like 'test.%' order by 1`,
  );
  const side: Side = server?.port === pair().a.port ? 'a' : 'b';
  return { side, source: tx.source, topics: rows.map((r) => r.topic) };
};
const write = (topic: string): Change<string> => ({
  actor: { userId: null, staffId: null, requestId: topic },
  action: 'test.written',
  object: { kind: 'test', id: topic },
  authorize: async () => {},
  validate: async () => {},
  apply: async () => 'written',
  audit: () => ({}),
  events: () => [{ topic, payload: {} }],
});

beforeAll(async () => {
  // Three subscriptions on a server: with the 4 workers of the default one is left to copy tables.
  await Promise.all(
    [pair().a, pair().b].map(async (cluster) => {
      await cluster.query('postgres', 'alter system set max_worker_processes = 24');
      await cluster.query('postgres', 'alter system set max_logical_replication_workers = 16');
      await cluster.restart();
    }),
  );
  fixture = await addRegistryPair(pair(), 'b');
  await addRegistryPair(pair(), 'd', fixture.env.DATABASE_SECRET_KEYS);
  const { a } = pair();
  await onDatabase(a.url('erp', 'migrator'), async (sql) => {
    await sql`insert into platform.plans (key, name) values ('testing', 'Testing')
              on conflict (key) do nothing`;
    // A new tenant is placed only where new ones are taken.
    await sql`update platform.databases set accepts_new = true where id in ('b', 'd')`;
    for (const id of ['b', 'd'] as const) {
      await sql`insert into platform.tenants
                  (id, name, subdomain, status, database_id, plan_key, created_at)
                values (${tenants[id]}, ${id}, ${`tenant-${id}`}, 'active', ${id}, 'testing', now())`;
      await sql`update platform.databases set host = 'postgres', provider_ref = '{"at":"first"}'
                 where id = ${id}`;
      await sql`update platform.database_standbys set provider_ref = '{"at":"second"}'
                 where database_id = ${id}`;
    }
    // `b` has a queue on both sides, and a nightly copy on its first side only.
    for (const role of ['dispatch', 'backup'] as const) {
      await setCredential(sql, { id: 'b', role }, a.url('erp_b', role), rings());
    }
    const queue = { id: 'b', role: 'dispatch' };
    await setStandbyCredential(sql, queue, pair().b.url('erp_b', 'dispatch'), rings());
  });
  for (const id of ['b', 'd'] as const) {
    await a.query(
      `erp_${id}`,
      `insert into tenant.outbox (tenant_id, id, topic, payload)
       values ('${tenants[id]}', '${events[id]}', 'test.before', '{}')`,
    );
  }
  forward = shell('a', 'b');
  vi.stubEnv('DATABASE_SECRET_KEYS', fixture.env.DATABASE_SECRET_KEYS as string);
}, PAIR_START_MS);

afterAll(async () => {
  await endTenantPools();
  resetRegistryCaches();
  vi.unstubAllEnvs();
});

describe('a planned switch of a region with the databases of the registry', () => {
  it('starts from three streaming pairs, whose logins are proven', {
    timeout: CASE_MS,
  }, async () => {
    const init = await run(() => runInit({ argv: ['--registry'], env: forward }));
    expect(init.code, init.text).toBe(0);
    expect((await run(() => runCheck({ argv: ['--registry'], env: forward }))).code).toBe(0);
    expect(await placesOf('a', 'b')).toEqual({
      database_credentials: allOn('a', { backup: 'a', dispatch: 'a' }),
      standby_credentials: allOn('b', { dispatch: 'b' }),
    });
  });

  it("a wrong password of the standby's client: refused before the fence", {
    timeout: CASE_MS,
  }, async () => {
    const { a, b } = pair();
    const put = (url: string) =>
      onDatabase(a.url('erp', 'migrator'), (sql) =>
        setStandbyCredential(sql, { id: 'b', role: 'client' }, url, fixture.keys),
      );
    const wrong = new URL(b.url('erp_b', 'client'));
    wrong.password = `${MARKER}wrong`;
    await put(wrong.toString());
    try {
      for (const argv of [EU, [...EU, '--dry-run']]) {
        const r = await switchRegion(forward, argv, 'wrong');
        expect(r.code).toBe(1);
        expect(r.text).toMatch(/b standby erp_client: its credential does not log in \(password/);
        expect(r.text).toContain('nothing was changed');
      }
      expect(existsSync(file('wrong'))).toBe(false);
      for (const db of ['erp', 'erp_b']) expect(await refusal(a.url(db, 'client'))).toBe('ok');
    } finally {
      await put(b.url('erp_b', 'client'));
    }
    const right = await switchRegion(forward, [...EU, '--dry-run'], 'wrong');
    expect(right.code, right.text).toBe(0);
  });

  it("without the ring of the queue's credential: the check names it, and nothing is changed", {
    timeout: CASE_MS,
  }, async () => {
    const env = { ...forward, DATABASE_DISPATCH_SECRET_KEYS: '' };
    const item =
      'b standby erp_dispatch: DATABASE_DISPATCH_SECRET_KEYS is not set, so the registry credential of b for role dispatch cannot be opened';
    const check = await run(() => runCheck({ argv: ['--registry'], env }));
    expect(check.code).toBe(1);
    expect(check.text).toContain(item);
    const r = await switchRegion(env, EU, 'ringless');
    expect(r.code).toBe(1);
    expect(r.text).toContain(item);
    expect(existsSync(file('ringless'))).toBe(false);
  });

  it("without the standby's dispatch credential, which the registry has: the check names it, and nothing is changed (finding TS7C-merge-2 M3)", {
    timeout: CASE_MS,
  }, async () => {
    const { a, b } = pair();
    await a.query('erp', `delete from platform.standby_credentials where role = 'dispatch'`);
    try {
      const was = await placesOf('a', 'b');
      const item = 'b standby erp_dispatch: its credential is missing, and the registry has one';
      const check = await run(() => runCheck({ argv: ['--registry'], env: forward }));
      expect(check.code).toBe(1);
      expect(check.text).toContain(item);
      for (const argv of [EU, [...EU, '--dry-run']]) {
        const r = await switchRegion(forward, argv, 'queueless');
        expect(r.code).toBe(1);
        expect(r.text).toContain(item);
        expect(r.text).toContain('nothing was changed');
      }
      expect(existsSync(file('queueless'))).toBe(false);
      expect(await refusal(a.url('erp_b', 'client'))).toBe('ok');
      expect(await placesOf('a', 'b')).toEqual(was);
    } finally {
      await onDatabase(a.url('erp', 'migrator'), (sql) =>
        setStandbyCredential(
          sql,
          { id: 'b', role: 'dispatch' },
          b.url('erp_b', 'dispatch'),
          rings(),
        ),
      );
    }
  });

  it('a standby credential the gate of the registry would refuse: the preflight names database, role and rule, and nothing is changed (finding TS7C-merge-2 M2)', {
    timeout: CASE_MS,
  }, async () => {
    const { a, b } = pair();
    const refused = async (why: RegExp) => {
      const check = await run(() => runCheck({ argv: ['--registry'], env: forward }));
      expect(check.code).toBe(1);
      expect(check.text).toMatch(why);
      const planned = await switchRegion(forward, EU, 'ungated');
      expect(planned.code).toBe(1);
      expect(planned.text).toMatch(why);
      expect(planned.text).toMatch(/nothing was changed|^standby:switch refused/m);
      // A disaster leaves the database out before --confirm is asked for, and says why.
      const plan = await switchRegion(forward, ['--disaster', '--region', 'eu'], 'ungated');
      expect(plan.code).toBe(1);
      expect(plan.text).toMatch(new RegExp(`lost: b is not switched.*${why.source}`));
      expect(existsSync(file('ungated'))).toBe(false);
      expect(await refusal(a.url('erp_b', 'client'))).toBe('ok');
    };
    const elsewhere = new URL(b.url('erp_b', 'client'));
    elsewhere.hostname = 'db.example.test';
    for (const [role, url, why] of [
      ['client', elsewhere.toString(), /erp_client: its credential must have sslmode=verify-full/],
      [
        'client',
        `${b.url('erp_b', 'client')}?user=erp_admin`,
        /erp_client: its credential may have/,
      ],
      ['admin', `${b.url('erp_b', 'admin')}?options=-c%20a.b%3D1`, /erp_admin: its credential may/],
      [
        'migrator',
        `${b.url('erp_b', 'migrator')}?user=erp_backup`,
        /the standby migrator credential of b may have no parameter but/,
      ],
      [
        'dispatch',
        b.url('erp_b', 'client'),
        /erp_dispatch: its credential logs in as another role/,
      ],
    ] as const) {
      const back = await forceStandby('a', 'b', role, url);
      try {
        await refused(why);
      } finally {
        await back();
      }
    }
    // The URL is right and the role is not. Closed, the standby refuses its login, so its catalog is asked.
    for (const [role, more, less, why] of [
      ['erp_client', 'createdb', 'nocreatedb', /b standby erp_client: .*an attribute it must not/],
      ['erp_admin', 'bypassrls', 'nobypassrls', /b standby erp_admin: .* not safe \(bypassrls\)/],
    ] as const) {
      await b.query('postgres', `alter role ${role} ${more}`);
      try {
        const check = await run(() => runCheck({ argv: ['--registry'], env: forward }));
        expect(check.code).toBe(1);
        expect(check.text).toMatch(why);
        const planned = await switchRegion(forward, EU, 'ungated');
        expect(planned.text).toMatch(why);
        const plan = await switchRegion(forward, ['--disaster', '--region', 'eu'], 'ungated');
        expect(plan.text).toMatch(new RegExp(`lost: b is not switched.*${why.source}`));
        expect(existsSync(file('ungated'))).toBe(false);
      } finally {
        await b.query('postgres', `alter role ${role} ${less}`);
      }
    }
    expect((await run(() => runCheck({ argv: ['--registry'], env: forward }))).code).toBe(0);
  });

  it('stopped between two swaps: one database moved, the other did not', {
    timeout: CASE_MS,
  }, async () => {
    // A process that serves the tenant of `b` with its pools open on A, its reporting copy too.
    serveFrom('a');
    vi.stubEnv(
      'REPORTING_TENANT_DATABASE_URL_B',
      `${pair().a.url('erp_b', 'client')}?application_name=copy`,
    );
    const db = getTenantDb(tenants.b, 'client');
    expect(await db.read(seen)).toMatchObject({ side: 'a', topics: ['test.before'] });
    let statements = 0;
    expect(await getTenantDb(tenants.b, 'client', { copy: 'reporting' }).read(seen)).toMatchObject({
      side: 'a',
      source: 'reporting',
    });

    // A run of the same switch that nobody goes on with: see the way back.
    expect((await switchRegion(forward, EU, 'old', undefined, 'preflight')).code).toBe(0);

    const r = await switchRegion(forward, EU, 'there', async (p, ctx) => {
      if (p.name !== 'd') return STAGE_FNS.registry(p, ctx);
      // Stopped at each statement of its swap in turn, `d` is as it was every time.
      const was = [await placesOf('b', 'd'), await rowsOf('b', 'd')];
      for (statements = 1; ; statements++) {
        const failure = await STAGE_FNS.registry(p, {
          ...ctx,
          connect: stopping(ctx.connect, statements),
        }).then(
          () => 'swapped',
          (e: Error) => e.message,
        );
        if (failure === 'swapped') throw new Error('the last statement was not reached');
        expect(failure).toContain('stopped at a statement');
        expect([await placesOf('b', 'd'), await rowsOf('b', 'd')]).toEqual(was);
        if (failure.includes('commit')) break;
      }
      throw new Error('the process was stopped');
    });
    expect(r.code).toBe(1);
    // Two rows and two tables locked and read, eight credentials moved, two rows written, the commit.
    expect(statements).toBeGreaterThan(15);
    expect(r.text).toContain('stopped at registry of "d"');
    expect(stagesOf('there').at(-1)?.id).toBe('open');
    expect((await placesOf('b', 'b')).database_credentials).toEqual(allOn('b', { dispatch: 'b' }));
    expect((await placesOf('b', 'd')).database_credentials).toEqual(allOn('a'));
    expect(await rowsOf('b', 'd')).toMatchObject({ at: 'first', state: 'streaming' });
  });

  it('stopped after the commit and before the file, then resumed: each swapped once', {
    timeout: CASE_MS,
  }, async () => {
    const argv = [...EU, '--resume'];
    const stopped = await switchRegion(forward, argv, 'there', async (p, ctx) => {
      if (p.name !== 'd') return STAGE_FNS.registry(p, ctx);
      // A credential that went wrong since the preflight, that of another tenant's database among them:
      // proven on the opened side before the commit, so nothing moves.
      const { b } = pair();
      const wrong = new URL(b.url('erp_d', 'admin'));
      wrong.password = `${MARKER}wrong`;
      const was = [(await placesOf('b', 'd')).database_credentials, await rowsOf('b', 'd')];
      for (const [role, url, why] of [
        ['client', b.url('erp_b', 'client'), /d standby erp_client: .* reaches the database b;/],
        ['admin', wrong.toString(), /d standby erp_admin: its credential does not log in/],
        [
          'replicator',
          b.url('erp_b', 'replicator'),
          /for role replicator reaches another database/,
        ],
        [
          'migrator',
          b.url('erp_b', 'migrator'),
          /the side of "d" that this switch opened does not/,
        ],
      ] as const) {
        const put = (value: string) =>
          onDatabase(b.url('erp', 'migrator'), (sql) =>
            setStandbyCredential(sql, { id: 'd', role }, value, fixture.keys),
          );
        await put(url);
        await expect(STAGE_FNS.registry(p, ctx)).rejects.toThrow(why);
        await put(b.url('erp_d', role));
        expect([(await placesOf('b', 'd')).database_credentials, await rowsOf('b', 'd')]).toEqual(
          was,
        );
      }
      // And what the gate of a credential of the registry refuses, whoever put it there since.
      const elsewhere = new URL(b.url('erp_d', 'client'));
      elsewhere.hostname = 'db.example.test';
      for (const [role, url, why] of [
        ['client', elsewhere.toString(), /standby client credential of d must have sslmode=verify/],
        [
          'client',
          `${b.url('erp_d', 'client')}?user=erp_client`,
          /client credential of d may have/,
        ],
        [
          'admin',
          `${b.url('erp_d', 'admin')}?options=-c%20a.b%3D1`,
          /admin credential of d may have/,
        ],
        [
          'dispatch',
          b.url('erp_d', 'client'),
          /standby dispatch credential of d .*not erp_dispatch/,
        ],
        [
          'dispatch',
          b.url('erp_b', 'dispatch'),
          /dispatch credential of d reaches another database/,
        ],
        ['backup', b.url('erp_d', 'replicator'), /standby backup credential of d .*not erp_backup/],
      ] as const) {
        const back = await forceStandby('b', 'd', role, url);
        await expect(STAGE_FNS.registry(p, ctx)).rejects.toThrow(why);
        await back();
        expect([(await placesOf('b', 'd')).database_credentials, await rowsOf('b', 'd')]).toEqual(
          was,
        );
      }
      // The login says it is erp_client, and its session is another role's.
      await b.query(
        'postgres',
        `alter role erp_dispatch in database erp_d set role = 'erp_client'`,
      );
      await b.query('postgres', 'grant erp_client to erp_dispatch');
      const back = await forceStandby('b', 'd', 'dispatch', b.url('erp_d', 'dispatch'));
      try {
        await expect(STAGE_FNS.registry(p, ctx)).rejects.toThrow(/of d .*not erp_dispatch/);
      } finally {
        await back();
        await b.query('postgres', 'revoke erp_client from erp_dispatch');
        await b.query('postgres', 'alter role erp_dispatch in database erp_d reset role');
      }
      await b.query('postgres', 'alter role erp_admin createrole');
      try {
        await expect(STAGE_FNS.registry(p, ctx)).rejects.toThrow(
          /standby admin credential of d logs in as a role with an attribute/,
        );
      } finally {
        await b.query('postgres', 'alter role erp_admin nocreaterole');
      }
      expect([(await placesOf('b', 'd')).database_credentials, await rowsOf('b', 'd')]).toEqual(
        was,
      );
      // Two runs at the same moment: the second waits for the first and finds its work done.
      const both = await Promise.all([STAGE_FNS.registry(p, ctx), STAGE_FNS.registry(p, ctx)]);
      expect(both.map((x) => x.result).sort()).toEqual(['swapped', 'unchanged']);
      throw new Error('the process was stopped');
    });
    expect(stopped.code).toBe(1);
    expect(stagesOf('there').at(-1)?.id).toBe('open');
    const after = await Promise.all(['b', 'd'].map((id) => placesOf('b', id)));

    const r = await switchRegion(forward, argv, 'there');
    expect(r.code).toBe(1);
    expect(r.text).toContain('waiting for the operator after hosting');
    expect(r.text).toContain(
      'unset REPORTING_TENANT_DATABASE_URL, REPORTING_TENANT_DATABASE_URL_B',
    );
    expect(stagesOf('there').find((s) => s.id === 'registry')?.result).toMatchObject({
      main: { result: 'recorded', backup: true },
      b: { result: 'unchanged', missing: ['backup'] },
      d: { result: 'unchanged' },
    });
    expect(await Promise.all(['b', 'd'].map((id) => placesOf('b', id)))).toEqual(after);
    expect(after).toEqual([
      {
        database_credentials: allOn('b', { dispatch: 'b' }),
        standby_credentials: allOn('a', { backup: 'a', dispatch: 'a' }),
      },
      { database_credentials: allOn('b'), standby_credentials: allOn('a') },
    ]);
  });

  it('host and provider_ref went along, the regions stayed, every standby says switched', {
    timeout: CASE_MS,
  }, async () => {
    for (const id of ['b', 'd']) {
      expect(await rowsOf('b', id)).toEqual({
        region: 'eu',
        host: 'local',
        at: 'second',
        state: 'switched',
        standby_region: 'eu-second',
        standby_host: 'postgres',
        standby_at: 'first',
      });
    }
    const [main] = await pair().b.query(
      'erp',
      `select state from platform.database_standbys where database_id = 'main'`,
    );
    expect(main?.state).toBe('switched');
  });

  it('resumed after the hosting: the after-commands wrote on B, and nothing on A', {
    timeout: CASE_MS,
  }, async () => {
    const before = await traceOf('a', 'b');
    const r = await switchRegion(forward, [...EU, '--resume'], 'there');
    expect(r.code, r.text).toBe(0);
    for (const id of ['b', 'd'] as const) {
      expect(await traceOf('b', id)).toEqual({ epoch: 2, pointers: 1 });
      expect(await traceOf('a', id)).toEqual({ epoch: 1, pointers: 0 });
    }
    expect(await traceOf('a', 'b')).toEqual(before);
    expect(r.text).toMatch(/registry \(region eu\): b, d swapped in [\d.]+ s/);
    expect(r.text).not.toContain('no jobs run for b');
    expect(r.text).toMatch(
      /the gate of b, d ends with the swap: .*pnpm db:databases set --id <id>/,
    );
    expect(r.text).toContain('b has no nightly copy now');
    expect(r.text).toContain('BACKUP_DATABASES still names the old side of main: change it');
  });

  it('the tenant of b reads and writes on B in the process that had its pools open on A', {
    timeout: CASE_MS,
  }, async () => {
    serveFrom('b');
    const db = getTenantDb(tenants.b, 'client');
    expect(await commitChange(db, write('test.after'))).toBe('written');
    const there = { side: 'b', topics: ['test.after', 'test.before'] };
    expect(await db.read(seen)).toMatchObject(there);
    expect(await getTenantDb(tenants.b, 'client', { copy: 'reporting' }).read(seen)).toMatchObject({
      ...there,
      source: 'main',
    });
  });

  it('the old side refuses both application roles, the new one lets them in', {
    timeout: CASE_MS,
  }, async () => {
    const { a, b } = pair();
    for (const db of ['erp', 'erp_b', 'erp_d']) {
      for (const role of ['client', 'admin'] as const) {
        expect(await refusal(a.url(db, role))).toBe('42501');
        expect(await refusal(b.url(db, role))).toBe('ok');
      }
    }
  });
});

describe('the way back', () => {
  it('cleanup, a rebuild and a planned switch: every credential stands where it started', {
    timeout: CASE_MS,
  }, async () => {
    const back = shell('b', 'a');
    const cleaned = await run(() =>
      runCleanup({ argv: ['--registry', '--old-primary', 'b'], env: back }),
    );
    expect(cleaned.code, cleaned.text).toBe(0);
    expect(cleaned.text).toContain('nothing changed');
    const init = await run(() => runInit({ argv: ['--registry', '--rebuild'], env: back }));
    expect(init.code, init.text).toBe(0);
    expect(await rowsOf('b', 'b')).toMatchObject({ state: 'streaming' });

    // The file of the first way, resumed now, would close the live side and open the copy on A.
    for (const env of [forward, back]) {
      const old = await switchRegion(env, [...EU, '--resume'], 'old');
      expect(old.code).toBe(1);
      expect(old.text).toMatch(
        /is not known to be the one this switch began with.*says standby of/,
      );
    }
    expect(stagesOf('old').at(-1)?.id).toBe('preflight');
    expect(await refusal(pair().b.url('erp_b', 'client'))).toBe('ok');

    // Stopped once before the opening too: the standbys are the ones it began with.
    expect((await switchRegion(back, EU, 'back', undefined, 'detach')).code).toBe(0);
    const first = await switchRegion(back, [...EU, '--resume'], 'back');
    expect(first.text).toContain('waiting for the operator after hosting');
    const r = await switchRegion(back, [...EU, '--resume'], 'back');
    expect(r.code, r.text).toBe(0);
    expect(r.text).not.toContain('no jobs run for b');
    expect(await placesOf('a', 'b')).toEqual({
      database_credentials: allOn('a', { backup: 'a', dispatch: 'a' }),
      standby_credentials: allOn('b', { dispatch: 'b' }),
    });
    expect(await placesOf('a', 'd')).toEqual({
      database_credentials: allOn('a'),
      standby_credentials: allOn('b'),
    });
    expect(await rowsOf('a', 'b')).toMatchObject({
      host: 'postgres',
      at: 'first',
      state: 'switched',
      standby_at: 'second',
    });
    serveFrom('a');
    expect(await getTenantDb(tenants.b, 'client').read(seen)).toMatchObject({
      side: 'a',
      topics: ['test.after', 'test.before'],
    });
  });
});

describe('a switch of another region', () => {
  it('--region na moves d alone: b in eu and the platform stay', { timeout: CASE_MS }, async () => {
    const { a } = pair();
    // The region of a database never changes (`databases_region_fixed`, TS7B): this stands for a
    // database that was registered there, so what the process remembers of it goes as well.
    await a.query(
      'erp',
      `set session_replication_role = replica;
       update platform.databases set region = 'na' where id = 'd';
       update platform.tenants set region = 'na' where database_id = 'd'`,
    );
    resetRegistryCaches();
    const init = await run(() =>
      runInit({ argv: ['--registry', '--rebuild', '--names', 'd,b,main'], env: forward }),
    );
    expect(init.code, init.text).toBe(0);
    const before = await placesOf('a', 'b');
    const r = await switchRegion(
      forward,
      ['--planned', '--region', 'na', '--confirm', 'd'],
      'other',
    );
    expect(r.code, r.text).toBe(0);
    expect(r.text).toContain(
      'no hosting target in region na could be changed: unset REPORTING_TENANT_DATABASE_URL_D',
    );
    expect(await placesOf('a', 'b')).toEqual(before);
    expect((await placesOf('a', 'd')).database_credentials).toEqual(allOn('b'));
    expect(await rowsOf('a', 'b')).toMatchObject({ region: 'eu', state: 'streaming' });
    expect(await rowsOf('a', 'd')).toMatchObject({ region: 'na', state: 'switched' });
    const [own] = await a.query('erp', 'select role from standby.state');
    expect(own?.role).toBe('primary');
    expect(await refusal(a.url('erp_b', 'client'))).toBe('ok');
    expect(await refusal(a.url('erp_d', 'client'))).toBe('42501');
    // The pointers of its tenants' jobs are written in its own region, not in that of the platform.
    expect(r.text).toMatch(/jobs:rebuild ok region=na \(client\)/);
    expect(r.text).not.toMatch(/jobs:rebuild ok region=eu/);
    expect(await getTenantDb(tenants.b, 'client').read(seen)).toMatchObject({ side: 'a' });
    // The deployment of `eu` is refused the database, on its new side too (TS7BS12).
    await expect(getTenantDb(tenants.d, 'client').read(seen)).rejects.toThrow(WrongRegionError);
    // That of `na` serves the tenant on B, and knows A's platform: no changed variable.
    vi.stubEnv('APP_REGION', 'na');
    expect(await getTenantDb(tenants.d, 'client').read(seen)).toMatchObject({ side: 'b' });
  });
});
