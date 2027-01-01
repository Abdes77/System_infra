// After a switch-over no read is served from a copy of the old primary as if it were current
// (TS7CS09c; finding F3 of the second bundle, finding TS7C-M3). Two private clusters: A holds the
// registry database `b` and has a physical replica, B holds the same database after the switch, with a
// row of its own, and the platform database. The replica of A stays in recovery and lets `erp_client`
// in when A is gone, because no fence reached it. One process, with the replica as its reporting copy;
// the credential of `b` is replaced as a switch does it. Time is the clock of reporting.ts, so nothing
// waits for the 10 seconds of a kept state. The reads of a credential are counted by a module mock of
// platform-api.ts; everything else is real.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asPostgres } from '../../../../tools/db/lib.mjs';
import { findBinDir, startPair, stopAll, waitFor } from '../../../../tools/standby/pg-local.mjs';
import type { TenantReadTx } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { reportingState, setReportingClock } from '../../src/reporting.ts';
import { credentialAad, loadSecretKeys, type RingKey, sealSecret } from '../../src/seal.ts';
import {
  endReportingPools,
  endTenantPools,
  getTenantDb,
  openTenantPool,
  reportingPool,
} from '../../src/tenant-db.ts';
import { setReportingProbeForTests } from '../../src/testing.ts';

const endpoint = vi.hoisted(() => ({ reads: 0 }));
vi.mock('../../src/platform-api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/platform-api.ts')>();
  return {
    ...actual,
    platformApi: (...args: Parameters<typeof actual.platformApi>) => {
      const api = actual.platformApi(...args);
      return {
        ...api,
        database_endpoint: (databaseId: string) => {
          endpoint.reads += 1;
          return api.database_endpoint(databaseId);
        },
      };
    },
  };
});

type Cluster = Awaited<ReturnType<typeof startPair>>['a'];
type Replica = Awaited<ReturnType<typeof startReplica>>;

/** Two clusters, two migrations and two base backups. */
const START_MS = 240_000;
const CASE_MS = 40_000;
const VARIABLE = 'REPORTING_TENANT_DATABASE_URL_B';
const TOPIC = 'test.switched';
const KEPT_STATE_MS = 10_000;

const exec = promisify(execFile);
async function pg(name: string, args: string[]): Promise<void> {
  const [command, commandArgs] = asPostgres(join(findBinDir(), name), args) as [string, string[]];
  await exec(command, commandArgs, { cwd: '/' });
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (!address || typeof address === 'string') throw new Error('no port');
  return address.port;
}

/**
 * A physical replica of `cluster` made with `pg_basebackup`, as tools/db/replica.mjs makes the one of
 * the shared cluster. It lives in the folder of its cluster, which removes it.
 */
async function startReplica(cluster: Cluster) {
  const dir = join(cluster.dir, 'replica');
  await pg('pg_basebackup', [
    ...['-D', dir, '-R', '-X', 'stream', '-c', 'fast', '--no-sync'],
    ...['-h', cluster.dir, '-p', String(cluster.port), '-U', 'postgres'],
  ]);
  const port = await freePort();
  await pg('pg_ctl', [
    ...['-D', dir, '-l', join(dir, 'startup.log'), '-w', '-t', '60'],
    ...['-o', `-p ${port} -k ${dir}`, 'start'],
  ]);
  const root = postgres({ host: dir, port, user: 'postgres', database: 'erp', max: 1 });
  return {
    root,
    /** The `erp_client` URL of the copy, the password as it was when the clusters were made. */
    url: (() => {
      const url = new URL(cluster.url('erp', 'client'));
      url.port = String(port);
      url.searchParams.set('application_name', 'erp_reporting');
      return url.toString();
    })(),
    async replayed(): Promise<string> {
      const [row] = await root`select pg_last_wal_replay_lsn()::text as lsn`;
      return String(row?.lsn);
    },
    async stop(): Promise<void> {
      await root.end({ timeout: 5 });
      await pg('pg_ctl', ['-D', dir, '-m', 'immediate', '-w', 'stop']);
    },
  };
}

let pair: Awaited<ReturnType<typeof startPair>>;
let a: Cluster;
let b: Cluster;
let replicaOfA: Replica;
let replicaOfB: Replica;
let keys: RingKey[] = [];
const tenantId = newId();
let warn: ReturnType<typeof vi.spyOn>;
let now = Date.now();

/** The credential of `b` names `url` from now on, as after a switch. */
const seal = async (url: string): Promise<void> => {
  const sealed = sealSecret(url, credentialAad('b', 'client'), keys);
  await b.query(
    'erp',
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ('b', 'client', '${sealed}', '${keys[0]?.kid}')
     on conflict (database_id, role) do update set sealed = excluded.sealed`,
  );
};

const addRow = (cluster: Cluster, side: string) =>
  cluster.query(
    'erp',
    `insert into tenant.outbox (tenant_id, id, topic, payload)
     values ('${tenantId}', '${newId()}', '${TOPIC}', '{"side":"${side}"}')`,
  );

/** Moves the log position of a cluster far ahead. */
const advance = async (cluster: Cluster): Promise<void> => {
  for (let i = 0; i < 4; i++) {
    await cluster.query('postgres', `select pg_logical_emit_message(false, 'test', 'x')`);
    await cluster.query('postgres', 'select pg_switch_wal()');
  }
};
const positionOf = async (cluster: Cluster): Promise<string> =>
  String((await cluster.query('postgres', 'select pg_current_wal_lsn()::text as lsn'))[0]?.lsn);
/** Whether the position `x` is behind `y`. */
const isBehind = async (x: string, y: string): Promise<boolean> =>
  (await b.query('postgres', `select '${x}'::pg_lsn < '${y}'::pg_lsn as behind`))[0]?.behind;

/** `CONNECT` taken from the application role and its connections ended, as a switch fences. */
const fence = async (cluster: Cluster): Promise<void> => {
  await cluster.query('postgres', 'revoke connect on database erp from public, erp_client');
  await cluster.query(
    'postgres',
    `select pg_terminate_backend(pid) from pg_stat_activity where usename = 'erp_client'`,
  );
};

/** Waits until the replica has replayed what its primary has written so far. */
const follow = async (replica: Replica, cluster: Cluster): Promise<void> => {
  const position = await positionOf(cluster);
  await waitFor(async () => !(await isBehind(await replica.replayed(), position)), {
    label: 'the replica to follow',
  });
};

/** Every state kept until now is over; a proof made just before is still kept. */
const nextCheck = (): void => {
  now += KEPT_STATE_MS;
};

let runs = 0;
/** One reporting read: where it ran, whether that server is in recovery, and the rows it saw. */
const read = () =>
  getTenantDb(tenantId, 'client', { copy: 'reporting' }).read(async (tx: TenantReadTx) => {
    runs += 1;
    const [server] = await tx.query<{ recovery: boolean }>(
      'select pg_is_in_recovery() as recovery',
    );
    const rows = await tx.query<{ side: string }>(
      `select payload->>'side' as side from tenant.outbox where topic = $1 order by 1`,
      [TOPIC],
    );
    return { source: tx.source, recovery: server?.recovery, rows: rows.map((r) => r.side) };
  });
const FROM_A_COPY = { source: 'reporting', recovery: true, rows: ['old'] };
const FROM_A = { source: 'main', recovery: false, rows: ['old'] };
const FROM_B = { source: 'main', recovery: false, rows: ['new'] };
const REFUSED = { usable: false, reason: 'error' };

const lines = (event: string): unknown[] =>
  warn.mock.calls
    .map((call: unknown[]) => String(call[0]))
    .filter((line: string) => line.startsWith(`${event} `))
    .map((line: string) => JSON.parse(line.slice(event.length + 1)));

beforeAll(async () => {
  pair = await startPair();
  ({ a, b } = pair);
  const ring = `k1:${randomBytes(32).toString('base64')}`;
  keys = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
  // The platform database (and `main`, which nothing here reads) is on B, which is never lost.
  for (const [name, value] of Object.entries(pair.standbyEnv)) vi.stubEnv(name, value as string);
  vi.stubEnv('DATABASE_SECRET_KEYS', ring);
  await b.query(
    'erp',
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing;
     insert into platform.databases (id, region, kind, host, state)
     values ('b', 'eu', 'shared', 'local', 'active');
     insert into platform.tenants (id, name, subdomain, status, database_id, plan_key, created_at)
     values ('${tenantId}', 'Switched', 'switched', 'active', 'b', 'testing', now())`,
  );
  await Promise.all(
    [a, b].map(async (cluster) => {
      // A copy says it is `main`; without the id it serves `b`.
      await cluster.query('erp', `delete from hosting.settings where key = 'database_id'`);
      await addRow(cluster, cluster === a ? 'old' : 'new');
    }),
  );
  [replicaOfA, replicaOfB] = await Promise.all([startReplica(a), startReplica(b)]);
}, START_MS);

afterAll(async () => {
  setReportingClock();
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  try {
    await endTenantPools();
    await Promise.allSettled([replicaOfA?.stop(), replicaOfB?.stop()]);
    await pair?.stop();
  } finally {
    await stopAll();
    resetRegistryCaches();
  }
}, START_MS);

describe('the reporting copy of a registry database that is switched over', () => {
  /** `b` is on A, whose replica is the copy and has just served a read. */
  beforeEach(async () => {
    await a.query('postgres', 'select 1').catch(() => a.restart());
    await a.query('postgres', 'grant connect on database erp to public, erp_client');
    await seal(a.url('erp', 'client'));
    await Promise.all([endReportingPools(), endTenantPools()]);
    resetRegistryCaches();
    setReportingProbeForTests(null);
    // Later than every proof of the case before.
    now += 3_600_000;
    setReportingClock(() => now);
    vi.stubEnv(VARIABLE, replicaOfA.url);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await follow(replicaOfA, a);
    expect(await read()).toEqual(FROM_A_COPY);
    endpoint.reads = 0;
    runs = 0;
    return () => warn.mockRestore();
  }, CASE_MS);

  it(
    'A is lost and its replica was never fenced: from the next check on the read gives the row of B, whether the log position of B is behind the one of the replica or ahead',
    async () => {
      await advance(a);
      await follow(replicaOfA, a);
      await a.kill();
      await seal(b.url('erp', 'client'));
      // The copy of the lost primary still lets the role in, in recovery, with the frozen row.
      expect(await isBehind(await positionOf(b), await replicaOfA.replayed())).toBe(true);
      const [frozen] = await replicaOfA.root`select pg_is_in_recovery() as recovery`;
      expect(frozen?.recovery).toBe(true);

      nextCheck();
      expect(await read()).toEqual(FROM_B);
      expect(await reportingState('b')).toMatchObject(REFUSED);

      while (!(await isBehind(await replicaOfA.replayed(), await positionOf(b)))) await advance(b);
      nextCheck();
      expect(await read()).toEqual(FROM_B);
      expect(await reportingState('b')).toMatchObject(REFUSED);
      expect(endpoint.reads).toBe(1);
    },
    CASE_MS,
  );

  it(
    'A is fenced: the read gives the row of B from the next check on, and a replica of B named by the variable is used again',
    async () => {
      await fence(a);
      await seal(b.url('erp', 'client'));
      nextCheck();
      expect(await read()).toEqual(FROM_B);
      expect(await reportingState('b')).toMatchObject(REFUSED);

      await follow(replicaOfB, b);
      vi.stubEnv(VARIABLE, replicaOfB.url);
      expect(await read()).toEqual({ source: 'reporting', recovery: true, rows: ['new'] });
      expect(await reportingState('b')).toMatchObject({ usable: true });
    },
    CASE_MS,
  );

  it(
    'a copy that refuses CONNECT while its kept state is usable: the first read is answered from the database itself, and the state is an error at once (TS7C-M3)',
    async () => {
      // The fence reaches the replica too: it has the catalog of A.
      await fence(a);
      await follow(replicaOfA, a);
      await seal(b.url('erp', 'client'));
      // An ordinary read renews the credential, so that nothing is left to read again.
      await getTenantDb(tenantId, 'client').read(async (tx) => tx.query('select 1'));
      endpoint.reads = 0;
      warn.mockClear();
      expect(await reportingState('b')).toMatchObject({ usable: true });
      await (await reportingPool('b')).close();

      expect(await read()).toEqual(FROM_B);
      expect(runs).toBe(1);
      expect(await reportingState('b')).toMatchObject(REFUSED);
      expect(lines('reporting.fallback')).toEqual([{ databaseId: 'b', reason: 'error' }]);
      expect(endpoint.reads).toBe(0);
      expect(lines('db.credential_refetch')).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'a copy that refuses the password while its kept state is usable: the same (TS7C-M3)',
    async () => {
      const url = new URL(a.url('erp', 'client'));
      const before = decodeURIComponent(url.password);
      url.password = 'rotated-in-the-test';
      try {
        await a.query('postgres', `alter role erp_client password '${url.password}'`);
        await follow(replicaOfA, a);
        await seal(url.toString());
        await (await openTenantPool('b', 'client')).close();
        await getTenantDb(tenantId, 'client').read(async (tx) => tx.query('select 1'));
        endpoint.reads = 0;
        warn.mockClear();
        expect(await reportingState('b')).toMatchObject({ usable: true });
        await (await reportingPool('b')).close();

        expect(await read()).toEqual(FROM_A);
        expect(runs).toBe(1);
        expect(await reportingState('b')).toMatchObject(REFUSED);
        expect(lines('reporting.fallback')).toEqual([{ databaseId: 'b', reason: 'error' }]);
        expect(endpoint.reads).toBe(0);
        expect(lines('db.credential_refetch')).toEqual([]);
      } finally {
        await a.query('postgres', `alter role erp_client password '${before}'`);
      }
    },
    CASE_MS,
  );
});
