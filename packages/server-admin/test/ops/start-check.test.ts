// A staff API that finds rights it must not have holds back (T12HS15b; Q12.97, Q12.101): in a database
// whose rights `erp_ops` holds (state B) `erp_admin` may hold none. Its own processes
// (apps/admin/server/{index,worker}.ts) end with the reason; the hosted function, which never starts
// that way, answers every call but the cron route's 503, and serves again once the right is gone.
// Nothing is refused for a planted default privilege, in state A, without `OPS_*` or for an `erp_ops`
// that is not safe. The two databases are those of `packages/db/test/ops-role/world.ts`; the time is set.
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type Server, type Socket } from 'node:net';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHostedFetch } from '../../../../apps/admin/server/index.ts';
import { flipToOps } from '../../../db/src/ops-reach.ts';
import { makeOps, on, roleCluster, run, tenantUrl } from '../../../db/test/ops-role/support.ts';
import { makeWorld, WORLD_MS, type World } from '../../../db/test/ops-role/world.ts';
import { HEALTH_TTL_MS, UNSAFE_TTL_MS } from '../../src/app.ts';
import { ADMIN_TEST_HOST } from '../../src/testing.ts';
import { newProcess } from './looks.ts';

const root = resolve(__dirname, '../../../..');
const API = resolve(root, 'apps/admin/server/index.ts');
const WORKER = resolve(root, 'apps/admin/server/worker.ts');
const SECRET = 'start-check-cron-secret';
/** A cold start of a child on a busy runner. */
const START_MS = 60_000;

let world: World;
let lines: string[];
/** How far this process's clock is ahead. Each case begins later than the one before it ended. */
let ahead = 0;
const children: ChildProcess[] = [];
const servers: Server[] = [];
const sockets: Socket[] = [];

beforeAll(async () => {
  world = await makeWorld('B');
}, WORLD_MS);
beforeEach(() => {
  lines = [];
  ahead += HEALTH_TTL_MS;
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.join(' ')));
  }
  const now = Date.now.bind(Date);
  vi.spyOn(Date, 'now').mockImplementation(() => now() + ahead);
  world.host(true);
  vi.stubEnv('CRON_SECRET', SECRET);
  vi.stubEnv('TENANT_SECRETS_KEYS', '');
  newProcess();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await world.bInState('B');
  await plant('revoke');
});
afterAll(async () => {
  for (const child of children) child.kill('SIGKILL');
  for (const socket of sockets) socket.destroy();
  for (const server of servers) server.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await world?.drop();
}, WORLD_MS);

/** Gives `erp_admin` a right in `b`, or takes it again. */
const plant = (verb: 'grant' | 'revoke') =>
  world.owner('b', `${verb} usage on schema tenant ${verb === 'grant' ? 'to' : 'from'} erp_admin`);

type Fetch = ReturnType<typeof createHostedFetch>;
interface Answer {
  status: number;
  body: Record<string, unknown>;
}
async function call(fetch: Fetch, path: string, init: RequestInit = {}): Promise<Answer> {
  const res = await fetch(new Request(`https://${ADMIN_TEST_HOST}${path}`, init));
  return { status: res.status, body: JSON.parse((await res.text()) || '{}') };
}
const health = (fetch: Fetch) => call(fetch, '/api/health');
const procedure = (fetch: Fetch) =>
  call(fetch, '/api/rpc/tenants/list', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `https://${ADMIN_TEST_HOST}` },
    body: '{}',
  });
/** Served: the gate of the staff API answers a call without a session. */
const SERVED = 401;
const refused = (reason: string): Answer => ({ status: 503, body: { ok: false, reason } });

/** A port that takes connections and never answers. */
async function silent(): Promise<string> {
  const server = createServer((socket) => void sockets.push(socket.on('error', () => {})));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  servers.push(server);
  return `postgres://erp_admin:x@127.0.0.1:${(server.address() as { port: number }).port}/x`;
}

describe('the hosted function', () => {
  it('answers 503 with the reason while erp_admin holds a right, but for the cron route', async () => {
    await plant('grant');
    const fetch = createHostedFetch();
    expect(await procedure(fetch)).toEqual(refused('tenant-privilege'));
    expect(await health(fetch)).toEqual(refused('tenant-privilege'));
    expect(await call(fetch, '/api/auth/get-session')).toEqual(refused('tenant-privilege'));
    expect(await call(fetch, '/api/design/default')).toEqual(refused('tenant-privilege'));
    // The route itself refuses a call without the secret, and runs one with it.
    expect((await call(fetch, '/api/internal/cron')).status).toBe(401);
    const ran = await call(fetch, '/api/internal/cron?only=staff-tasks', {
      headers: { 'x-cron-secret': SECRET },
    });
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    // Nothing that only looks like its path.
    for (const path of ['/api/internal/cron/', '/api/internal/cron/x', '/api//internal/cron']) {
      expect(await call(fetch, path), path).toEqual(refused('tenant-privilege'));
    }
    // One line for the check, not for each call.
    expect(lines.filter((l) => l.includes('refuses to serve'))).toEqual([
      'admin API refuses to serve: unsafe database role (tenant-privilege)',
    ]);
  });

  it('serves again without a restart once the right was taken', async () => {
    await plant('grant');
    const fetch = createHostedFetch();
    expect(await procedure(fetch)).toEqual(refused('tenant-privilege'));
    expect(await health(fetch)).toEqual(refused('tenant-privilege'));
    await plant('revoke');
    ahead += UNSAFE_TTL_MS;
    expect((await procedure(fetch)).status).toBe(SERVED);
    expect((await health(fetch)).status).toBe(200);
  });

  it('a right planted on a warm instance is refused within the 60 s', async () => {
    const fetch = createHostedFetch();
    expect((await procedure(fetch)).status).toBe(SERVED);
    expect((await health(fetch)).status).toBe(200);
    await plant('grant');
    // Kept for now: no call makes a check of its own.
    expect((await procedure(fetch)).status).toBe(SERVED);
    ahead += HEALTH_TTL_MS;
    expect(await procedure(fetch)).toEqual(refused('tenant-privilege'));
    expect(await health(fetch)).toEqual(refused('tenant-privilege'));
  });

  it('what was found safe is kept from the start of its check, not from its end', async () => {
    const fetch = createHostedFetch();
    // Both checks have begun, and take as long as an answer is kept.
    const first = [procedure(fetch), health(fetch)];
    await new Promise((done) => setImmediate(done));
    ahead += HEALTH_TTL_MS;
    expect((await Promise.all(first)).map((a) => a.status)).toEqual([SERVED, 200]);
    await plant('grant');
    expect(await procedure(fetch)).toEqual(refused('tenant-privilege'));
    expect(await health(fetch)).toEqual(refused('tenant-privilege'));
  });

  it('a clock that is set back keeps nothing for longer', async () => {
    const fetch = createHostedFetch();
    expect((await procedure(fetch)).status).toBe(SERVED);
    expect((await health(fetch)).status).toBe(200);
    await plant('grant');
    ahead -= HEALTH_TTL_MS / 2;
    try {
      expect(await procedure(fetch)).toEqual(refused('tenant-privilege'));
      expect(await health(fetch)).toEqual(refused('tenant-privilege'));
    } finally {
      ahead += HEALTH_TTL_MS;
    }
  });

  it('a refusal ends with a check that could not run, and stands again with the next that can', async () => {
    await plant('grant');
    const fetch = createHostedFetch();
    expect(await procedure(fetch)).toEqual(refused('tenant-privilege'));
    world.lead('ADMIN', 'b', 'postgres://erp_admin:x@127.0.0.1:1/x');
    // Kept: the refusal is not asked again yet.
    expect(await procedure(fetch)).toEqual(refused('tenant-privilege'));
    ahead += UNSAFE_TTL_MS;
    expect((await procedure(fetch)).status).toBe(SERVED);
    expect(await health(fetch)).toEqual(refused('database-unavailable'));
    world.lead('ADMIN', 'b', world.address('ADMIN', 'b'));
    expect(await procedure(fetch)).toEqual(refused('tenant-privilege'));
  });

  it('calls at the same time share one check', async () => {
    await plant('grant');
    const fetch = createHostedFetch();
    const answers = await Promise.all(Array.from({ length: 20 }, () => procedure(fetch)));
    expect(answers).toEqual(Array(20).fill(refused('tenant-privilege')));
    expect(lines.filter((l) => l.includes('refuses to serve'))).toHaveLength(1);
  });

  it('refuses nothing for a default privilege, in state A, or without OPS_*', async () => {
    const defaults = 'alter default privileges for role erp_migrator in schema tenant';
    const served = async (what: string) => {
      const fetch = createHostedFetch();
      expect((await procedure(fetch)).status, what).toBe(SERVED);
      expect((await health(fetch)).status, what).toBe(200);
    };
    await world.owner('b', `${defaults} grant select on tables to erp_admin`);
    try {
      await served('a default privilege');
    } finally {
      await world.owner('b', `${defaults} revoke select on tables from erp_admin`);
    }
    world.host(false);
    newProcess();
    await served('no OPS_*');
    await world.bInState('A');
    await served('state A without OPS_*');
    world.host(true);
    await served('state A');
  });

  it('a database that does not answer refuses no call, and the calls after it wait a moment only', async () => {
    world.lead('ADMIN', 'b', await silent());
    const fetch = createHostedFetch();
    expect((await procedure(fetch)).status).toBe(SERVED);
    expect(await health(fetch)).toEqual(refused('database-unavailable'));
    const began = performance.now();
    expect((await procedure(fetch)).status).toBe(SERVED);
    expect(performance.now() - began).toBeLessThan(5_000);
    // The check is made again at the next call: what it finds then is refused.
    world.lead('ADMIN', 'b', world.address('ADMIN', 'b'));
    await plant('grant');
    await vi.waitFor(
      async () => expect(await procedure(fetch)).toEqual(refused('tenant-privilege')),
      { timeout: 20_000, interval: 200 },
    );
  }, 60_000);
});

describe('a membership in pg_read_all_data planted after the flip, on a cluster of its own', () => {
  it(
    'is refused within the 60 s on a warm instance',
    async () => {
      const own = await roleCluster();
      try {
        const env = await own.migrated('warm');
        await own.sql(makeOps());
        await run(env);
        await on(tenantUrl(env), (sql) => flipToOps(sql, 'main'));
        for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
        vi.stubEnv('ADMIN_TENANT_DATABASE_URL_B', undefined);
        vi.stubEnv('OPS_TENANT_DATABASE_URL_B', undefined);
        newProcess();
        const fetch = createHostedFetch();
        expect((await procedure(fetch)).status).toBe(SERVED);
        await own.sql('grant pg_read_all_data to erp_admin');
        ahead += HEALTH_TTL_MS;
        expect(await procedure(fetch)).toEqual(refused('tenant-privilege'));
      } finally {
        await own.stop();
      }
    },
    WORLD_MS,
  );
});

interface Child {
  text(): string;
  ended: Promise<number | null>;
  stop(): Promise<void>;
}
function start(file: string, env: Record<string, string> = {}): Child {
  let text = '';
  const child = spawn(process.execPath, ['--import', 'tsx', file], {
    cwd: root,
    env: {
      ...process.env,
      TENANT_SECRETS_KEYS: '',
      PORT: '0',
      FLEET_TICKS: 'off',
      LIFECYCLE_TICKS: 'off',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (d) => {
      text += String(d);
    });
  }
  const ended = once(child, 'exit').then(([code]) => code as number | null);
  return {
    text: () => text,
    ended,
    async stop() {
      child.kill('SIGKILL');
      await ended;
    },
  };
}
const opsLines = (child: Child) =>
  child
    .text()
    .split('\n')
    .filter((l) => l.startsWith('db.ops_'));

describe('the processes of the staff side', () => {
  it(
    'end with the reason while erp_admin holds a right',
    async () => {
      await plant('grant');
      const api = start(API);
      const worker = start(WORKER);
      expect(await api.ended).toBe(1);
      expect(api.text()).toContain(
        'admin API refuses to start: unsafe database role (tenant-privilege)',
      );
      expect(api.text()).not.toContain('listening');
      expect(await worker.ended).toBe(1);
      expect(worker.text()).toContain(
        'staff worker refuses to start: unsafe database role (tenant-privilege)',
      );
    },
    START_MS,
  );

  it.each([
    ['leads in as erp_admin', 'ADMIN', ['db.ops_unsafe {"kind":"ops","reason":"wrong-role"}']],
    ['is safe', 'OPS', []],
    ['is not set', null, []],
  ] as const)(
    'start when OPS_* %s, and say what there is to say',
    async (_, role, said) => {
      world.host(role !== null);
      if (role === 'ADMIN') {
        for (const side of ['platform', 'main', 'b'] as const) {
          world.lead('OPS', side, world.address('ADMIN', side));
        }
      }
      const api = start(API);
      const worker = start(WORKER);
      try {
        // The looks at the databases run beside the check of erp_ops and take longer.
        await vi.waitFor(
          () => {
            expect(api.text()).toContain('admin API listening');
            expect(opsLines(api), api.text()).toEqual(said);
            expect(worker.text()).toMatch(/"databaseId":"main"/);
            expect(opsLines(worker), worker.text()).toEqual(said);
          },
          { timeout: START_MS, interval: 100 },
        );
        await new Promise((done) => setTimeout(done, 1_000));
        expect(opsLines(api)).toEqual(said);
        expect(opsLines(worker)).toEqual(said);
      } finally {
        await Promise.all([api.stop(), worker.stop()]);
      }
    },
    START_MS * 1.2,
  );
});
