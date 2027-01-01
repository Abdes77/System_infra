// A switch-over of many pairs (TS7CS09d; tools/standby/switch.mjs, swap.mjs and connect.mjs,
// docs/design/part-31.md 2.14, Q31.34, Q31.35) without a server and on a clock of its own: `platform` and
// `main` of the environment and up to 25 databases of the registry, on servers that are objects here
// (`Server`). The stages are the real ones, over a connector that answers their statements; only the
// preflight of a planned switch is a short one. Port 1 is the first region, port 2 the second. A server
// of the first region may be silent: it takes the connection and never says a word, so that whoever asks
// waits for as long as he is ready to. On servers: switch-many.slow.test.ts.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  credentialAad,
  loadSecretKeys,
  openSecret,
  sealSecret,
  standbyCredentialAad,
} from '../../../packages/db/src/seal.ts';
import { LOOK_AT_ONCE } from '../connect.mjs';
import { registryConfigOf } from '../registry.mjs';
import {
  DEFAULT_STATE_FILE,
  DISASTER_TARGET_SECONDS,
  runSwitch,
  STAGE_FNS,
  switchStages,
} from '../switch.mjs';
import { leaksOf } from './support.ts';

const io = vi.hoisted(() => ({
  /** The connector of every module of the standby commands. */
  connect: (_url: string): unknown => {
    throw new Error('no servers');
  },
  /** The databases and roles the gate of the registry was asked for. */
  gated: [] as string[],
  /** What was done to a state file, in order. */
  files: [] as string[],
  /** The number of writes after which the disk is full. */
  room: Number.POSITIVE_INFINITY,
}));
vi.mock('../connect.mjs', async (original) => ({
  ...(await original<typeof import('../connect.mjs')>()),
  connectDb: (url: string) => io.connect(url),
}));
// The gate of a credential opens connections of its own, to servers that are not there; what it refuses
// is proven on real ones (switch-registry.slow.test.ts). Here it is only noted for whom it was asked.
vi.mock('../../../packages/db/src/registry-write.ts', async (original) => ({
  ...(await original<typeof import('../../../packages/db/src/registry-write.ts')>()),
  requireStandbyLogins: async (id: string, urls: Map<string, string>) => {
    io.gated.push(`${id} ${[...urls.keys()].sort()}`);
  },
}));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  const ofState = (path: unknown) => String(path).includes('standby-switch.json');
  const writeFile = (...args: Parameters<typeof fs.writeFileSync>) => {
    if (!ofState(args[0])) return fs.writeFileSync(...args);
    if (io.room <= 0) throw new Error('no space left on device');
    io.room -= 1;
    io.files.push('write');
    fs.writeFileSync(...args);
    io.files.push('written');
  };
  const rename = (...args: Parameters<typeof fs.renameSync>) => {
    fs.renameSync(...args);
    if (ofState(args[1])) io.files.push('renamed');
  };
  const patched = { ...fs, writeFileSync: writeFile, renameSync: rename };
  return { ...patched, default: patched };
});

const MARKER = `Marker${randomBytes(6).toString('hex')}`;
const KEYS = `k1:${randomBytes(32).toString('base64')}`;
const ring = loadSecretKeys({ DATABASE_SECRET_KEYS: KEYS });
const ROLES = ['migrator', 'replicator', 'client', 'admin'];
const AAD = { database_credentials: credentialAad, standby_credentials: standbyCredentialAad };
type Table = keyof typeof AAD;
const url = (role: string, port: number, db: string) =>
  `postgres://erp_${role}:${MARKER}-x@127.0.0.1:${port}/${db}`;
const both = (port: number, role: string) =>
  `platform=${url(role, port, 'platform')},main=${url(role, port, 'main')}`;
const ENV = {
  MIGRATOR_PLATFORM_DATABASE_URL: url('migrator', 1, 'platform'),
  MIGRATOR_TENANT_DATABASE_URL: url('migrator', 1, 'main'),
  STANDBY_URLS: both(2, 'migrator'),
  STANDBY_REPLICATOR_URLS: both(2, 'replicator'),
  STANDBY_SOURCE_URLS: both(1, 'replicator'),
  DATABASE_SECRET_KEYS: KEYS,
};

// ---------- the servers ----------

/** One database, as far as the stages look at it, with what was done to it. */
type Server = {
  port: number;
  name: string;
  silent: boolean;
  /** How long it takes to answer a new connection. */
  slowMs: number;
  /** An application role keeps a way in, whatever is revoked. */
  leaky: boolean;
  role: string;
  changedAt: Date;
  open: boolean;
  subscribed: boolean;
  /** Rows of the registry: sealed URLs by `<table> <id>`. */
  sealed: Map<string, Map<string, string>>;
  did: Record<'fenced' | 'detached' | 'opened', number>;
};
const LATENCY_MS = 10;
const START = new Date('2026-12-23T10:00:00.000Z');
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const error = (code: string, more: object = {}) =>
  Object.assign(new Error(code), { code, ...more });

class World {
  ids: string[];
  names: string[];
  servers = new Map<string, Server>();
  swaps: string[] = [];
  /** Each connection to a silent server, with the seconds its caller is ready to wait. */
  waited: { place: string; seconds: number }[] = [];
  connections = { now: new Map<number, number>(), most: 0 };

  constructor(count: number, lost: boolean) {
    this.ids = Array.from({ length: count }, (_, i) => `c${String(i + 1).padStart(2, '0')}`);
    this.names = ['platform', 'main', ...this.ids];
    for (const port of [1, 2]) {
      for (const name of this.names) {
        this.servers.set(`${port}/${name}`, {
          port,
          name,
          silent: lost && port === 1,
          slowMs: 0,
          leaky: false,
          role: port === 1 ? 'primary' : 'standby',
          changedAt: new Date(START.getTime() - 60_000),
          open: port === 1,
          subscribed: port === 2,
          sealed: new Map(),
          did: { fenced: 0, detached: 0, opened: 0 },
        });
      }
      // The copy of the registry is the primary's.
      for (const id of this.ids) {
        for (const [table, at] of [
          ['database_credentials', 1],
          ['standby_credentials', 2],
        ] as const) {
          const urls = ROLES.map(
            (r) => [r, sealSecret(url(r, at, id), AAD[table](id, r), ring)] as const,
          );
          this.at(port, 'platform').sealed.set(`${table} ${id}`, new Map(urls));
        }
      }
    }
  }

  at(port: number, name: string): Server {
    const server = this.servers.get(`${port}/${name}`);
    if (!server) throw new Error(`no server ${port}/${name}`);
    return server;
  }

  /** The opened credentials of `id` on the platform of the second region. */
  credentials(id: string, table: Table, roles: string[]) {
    const rows = this.at(2, 'platform').sealed.get(`${table} ${id}`) ?? new Map();
    return new Map(
      roles
        .filter((r) => rows.has(r))
        .map((r) => [r, openSecret(rows.get(r) as string, AAD[table](id, r), ring)]),
    );
  }

  connect = (address: string) => {
    const u = new URL(address);
    const port = Number(u.port);
    const server = this.at(port, u.pathname.slice(1));
    const user = u.username;
    const limitMs = Number(u.searchParams.get('connect_timeout') ?? 30) * 1000;
    let entering: Promise<void> | undefined;
    let state: 'new' | 'connecting' | 'live' | 'ended' = 'new';
    let destroy = () => {};

    const count = (by: number) => {
      const n = (this.connections.now.get(port) ?? 0) + by;
      this.connections.now.set(port, n);
      this.connections.most = Math.max(this.connections.most, n);
    };
    const enter = () => {
      if (state === 'ended') return Promise.reject(error('CONNECTION_ENDED'));
      entering ??= (async () => {
        state = 'connecting';
        count(1);
        const answersIn = server.silent ? Number.POSITIVE_INFINITY : server.slowMs + LATENCY_MS;
        if (server.silent)
          this.waited.push({ place: `${port}/${server.name}`, seconds: limitMs / 1000 });
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(
            () => (answersIn <= limitMs ? resolve() : reject(error('CONNECT_TIMEOUT'))),
            Math.min(answersIn, limitMs),
          );
          destroy = () => {
            clearTimeout(timer);
            reject(error('CONNECTION_DESTROYED'));
          };
        });
        if (['erp_client', 'erp_admin'].includes(user) && !server.open) {
          throw error('42501', { severity: 'FATAL' });
        }
        state = 'live';
      })();
      return entering;
    };
    const statement = async (text: string, params: unknown[], undo?: (() => void)[]) => {
      await enter();
      await later(LATENCY_MS);
      if (state === 'ended') throw error('CONNECTION_ENDED');
      return this.answer(server, user, text, params, undo ?? []);
    };
    const over = (undo?: (() => void)[]) =>
      Object.assign(
        (strings: TemplateStringsArray, ...values: unknown[]) =>
          statement(strings.join('?'), values, undo),
        {
          unsafe: (text: string, params: unknown[] = []) => {
            const pending = statement(text, params, undo);
            return Object.assign(pending, { simple: () => pending });
          },
        },
      );
    return Object.assign(over(), {
      begin: async (work: (tx: unknown) => Promise<unknown>) => {
        const undo: (() => void)[] = [];
        try {
          await enter();
          return await work(over(undo));
        } catch (e) {
          for (const back of undo.reverse()) back();
          throw e;
        }
      },
      // Like the driver: a connection that is still being opened is given up after the timeout.
      end: async ({ timeout = 0 } = {}) => {
        if (state === 'ended') return;
        const was = state;
        if (was === 'connecting') {
          await Promise.race([later(timeout * 1000), entering?.catch(() => {})]);
          destroy();
        }
        if (was !== 'new' && (state as string) !== 'ended') count(-1);
        state = 'ended';
      },
    });
  };

  private answer(
    s: Server,
    user: string,
    text: string,
    params: unknown[],
    undo: (() => void)[],
  ): unknown {
    const has = (part: string) => text.includes(part);
    const set = <K extends keyof Server>(key: K, value: Server[K]) => {
      const before = s[key];
      s[key] = value;
      undo.push(() => {
        s[key] = before;
      });
    };
    const did = (what: keyof Server['did']) => {
      s.did[what] += 1;
      undo.push(() => {
        s.did[what] -= 1;
      });
    };
    // What a stage changes.
    if (/^revoke connect on database .* from public/.test(text)) {
      set('open', false);
      did('fenced');
      return [];
    }
    if (/^grant connect on database .* to public/.test(text)) {
      set('open', true);
      return [];
    }
    if (/^drop subscription/.test(text)) {
      set('subscribed', false);
      did('detached');
      return [];
    }
    if (has('update standby.state')) {
      const role = has("role = 'primary'") ? 'primary' : 'standby';
      set('role', role);
      set('changedAt', new Date());
      if (role === 'primary') did('opened');
      return [{ changedAt: s.changedAt }];
    }
    const moved = /^(delete from|insert into) platform\.(\w+)/.exec(text);
    if (moved) {
      const [id, role, sealed] = params as string[];
      const key = `${moved[2]} ${id}`;
      const rows = s.sealed.get(key) ?? new Map<string, string>();
      undo.push(() => s.sealed.set(key, rows));
      const next = new Map(moved[1] === 'insert into' ? rows : []);
      if (moved[1] === 'insert into') next.set(role as string, sealed as string);
      else if (moved[2] === 'database_credentials') this.swaps.push(String(id));
      s.sealed.set(key, next);
      return [];
    }
    if (/^\s*update platform\./.test(text)) return Object.assign([], { count: 1 });
    // What a stage asks.
    if (has("to_regclass('standby.state')")) return [{ exists: true }];
    if (has('from standby.state')) {
      return [{ role: s.role, pair: s.name, changedAt: s.changedAt }];
    }
    if (has('pg_backend_pid() as pid')) return [{ pid: 1 }];
    if (has('from pg_catalog.pg_locks')) return [{ one: 1 }];
    if (has('s.subenabled as enabled')) {
      return s.subscribed ? [{ enabled: true, total: 3, ready: 3 }] : [];
    }
    if (has('select 1 from pg_catalog.pg_subscription')) return s.subscribed ? [{ one: 1 }] : [];
    if (has("key = 'database_id'")) return [{ value: s.name }];
    // The facts of a role the preflight names (`readLogin`).
    if (has('as "sessionUser"')) {
      const role = String(params[0]);
      const copies = role === 'erp_replicator';
      const memberOf = copies ? ['pg_read_all_data', 'pg_write_all_data'] : [];
      return [{ user: role, sessionUser: role, bypassRls: copies, replication: copies, memberOf }];
    }
    if (has('current_user')) return [{ user }];
    if (has('hosting.enter'))
      throw error('P0001', { message: 'DATABASE_MISMATCH', detail: s.name });
    if (has('from standby.beat()')) return [{ seq: '7', beatAt: new Date() }];
    if (has('max(beat_at)')) return [{ beatAt: new Date(), now: new Date() }];
    if (has('from standby.heartbeat')) return [{ seq: '7', beatAt: new Date() }];
    if (has('clock_timestamp()')) return [{ now: new Date() }];
    if (has('current_database() as db')) return [{ db: s.name }];
    if (has('has_database_privilege')) {
      return s.open || s.leaky ? [{ rolname: 'erp_admin' }, { rolname: 'erp_client' }] : [];
    }
    if (has('pg_roles where rolname =')) return [{ one: 1 }];
    if (has('r.rolsuper as superuser')) return [{ superuser: false }];
    if (has('provider_ref::text')) return [{ host: 'local', ref: '{}' }];
    const table = /select role, sealed from platform\.(\w+)/.exec(text)?.[1];
    if (table) {
      const rows = s.sealed.get(`${table} ${params[0]}`) ?? new Map();
      return [...rows].map(([role, sealed]) => ({ role, sealed }));
    }
    return [];
  }
}

// ---------- a run ----------

type Pair = { name: string };
type Ctx = Record<string, unknown>;
type StageFn = (pair: Pair, ctx: Ctx) => Promise<unknown>;
/** The stages of a run as they went: `begin` and `end` of each pair of each stage. */
class Watch {
  events: { id: string; name: string; what: 'begin' | 'end' | 'fail' }[] = [];
  most: Record<string, number> = {};
  /** `<stage>:<pair>` that fail once, before they do anything. */
  failing = new Set<string>();
  /** Called at each beginning. */
  look: (id: string, name: string) => void = () => {};

  names = (id: string, what: 'begin' | 'end' = 'end') =>
    this.events.filter((e) => e.id === id && e.what === what).map((e) => e.name);

  /** The real stages (but a short preflight in a planned switch), each watched. */
  fns(mode: string, delay: (name: string) => number = () => 0): Record<string, StageFn> {
    const quick: StageFn = async () => ({
      dataUpTo: new Date().toISOString(),
      lagSeconds: 0,
      seenAt: new Date().toISOString(),
    });
    const under: Record<string, number> = {};
    return Object.fromEntries(
      Object.entries(STAGE_FNS as unknown as Record<string, StageFn>).map(([id, real]) => {
        const fn = mode === 'planned' && id === 'preflight' ? quick : real;
        const watched: StageFn = async (pair, ctx) => {
          const { name } = pair;
          this.events.push({ id, name, what: 'begin' });
          under[id] = (under[id] ?? 0) + 1;
          this.most[id] = Math.max(this.most[id] ?? 0, under[id]);
          let what: 'end' | 'fail' = 'fail';
          try {
            this.look(id, name);
            await later(delay(name));
            if (this.failing.delete(`${id}:${name}`)) throw new Error(`broken at ${name}`);
            const result = await fn(pair, ctx);
            what = 'end';
            return result;
          } finally {
            under[id] -= 1;
            this.events.push({ id, name, what });
          }
        };
        return [id, watched];
      }),
    );
  }
}

const folders: string[] = [];
function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'standby-switch-many-'));
  folders.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  io.files.length = 0;
  io.gated.length = 0;
  io.room = Number.POSITIVE_INFINITY;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: START });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Lets the clock of the test run until `work` has ended. */
async function onClock<T>(work: Promise<T>): Promise<T> {
  let ended = false;
  const done = () => {
    ended = true;
  };
  work.then(done, done);
  while (!ended) await vi.advanceTimersByTimeAsync(LATENCY_MS);
  return work;
}

type Result = Record<string, Record<string, unknown>>;
type State = {
  names: string[];
  dataUpTo: Record<string, string>;
  stages: { id: string; ms: number; result: Result }[];
  partial?: { id: string; ms: number; result: Result };
};
const readStateOf = (cwd: string) =>
  JSON.parse(readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8')) as State;

async function run(
  world: World,
  mode: 'planned' | 'disaster',
  {
    cwd = folder(),
    watch = new Watch(),
    delay = undefined as ((n: string) => number) | undefined,
    argv = [] as string[],
    stopAfter = undefined as string | undefined,
  } = {},
) {
  const lines: string[] = [];
  io.connect = world.connect;
  // The registry as it stands on the opened side, which is where a run finds it once it was swapped.
  const load = async (env: Record<string, string>, selection: Record<string, unknown>) => {
    const config = await registryConfigOf(
      env,
      {
        databases: world.ids.map((id) => ({ id, kind: 'shared', region: 'eu', state: 'active' })),
        standbys: world.ids.map((id) => ({
          id,
          state: world.swaps.includes(id) ? 'switched' : 'streaming',
        })),
        open: async (id, table, roles = ['migrator', 'replicator']) =>
          world.credentials(id, table as Table, roles),
      },
      selection,
    );
    return {
      ...config,
      platform: { name: 'platform', side: 'primary', url: url('migrator', 1, 'platform') },
    };
  };
  const code = await onClock(
    runSwitch({
      argv: [`--${mode}`, '--region', 'eu', '--confirm', world.names.join(','), ...argv],
      env: ENV,
      cwd,
      root: cwd,
      stageFns: watch.fns(mode, delay),
      connect: world.connect,
      load,
      stopAfter,
      log: (l: string) => lines.push(l),
    }),
  );
  const text = lines.join('\n');
  const file = join(cwd, DEFAULT_STATE_FILE);
  const written = existsSync(file) ? readFileSync(file, 'utf8') : '';
  for (const secret of [MARKER, KEYS.slice(3)]) {
    expect(leaksOf(`${text}\n${written}`, secret)).toEqual([]);
  }
  return { code, lines, text, cwd, watch, state: written ? readStateOf(cwd) : undefined };
}
const stageOf = (r: { state?: State }, id: string) => r.state?.stages.find((s) => s.id === id);
const PAIR_STAGES = (mode: string) =>
  switchStages(mode, { registry: true }).filter((id) => Object.hasOwn(STAGE_FNS, id));
/** Every pair was opened and swapped once, and its subscription dropped once. */
function expectAllDone(world: World) {
  for (const name of world.names) {
    expect(world.at(2, name), name).toMatchObject({
      role: 'primary',
      open: true,
      subscribed: false,
      did: { opened: 1, detached: 1 },
    });
  }
  expect([...world.swaps].sort()).toEqual(world.ids);
  for (const id of world.ids) expect(io.gated).toContain(`${id} ${[...ROLES].sort()}`);
  for (const id of world.ids) {
    const reaches = world.credentials(id, 'database_credentials', ['client']).get('client');
    expect(reaches).toBe(url('client', 2, id));
  }
}

describe('the wait for lost sides', () => {
  it('25 silent old sides cost under a third of the limit, and hardly more than 10', async () => {
    const took: Record<number, number> = {};
    for (const count of [10, 25]) {
      const world = new World(count, true);
      const started = Date.now();
      const r = await run(world, 'disaster');
      took[count] = (Date.now() - started) / 1000;
      expect(r.code, r.text).toBe(0);
      expectAllDone(world);
      for (const name of world.names) {
        expect(stageOf(r, 'fence')?.result[name]?.result).toBe('unreachable');
      }
      // What the report counts is the time that passed.
      const total = (r.state?.stages ?? []).reduce((sum, s) => sum + s.ms, 0) / 1000;
      expect(Math.abs(total - (took[count] ?? 0))).toBeLessThan(1);
      // The fence alone waits as long as ever; before it a side has 5 s, after it 3 s.
      const limits = (name: string) =>
        world.waited.filter((w) => w.place === `1/${name}`).map((w) => w.seconds);
      for (const name of world.names) expect(limits(name), name).toEqual([5, 30, 3]);
      expect(world.connections.most).toBeLessThanOrEqual(4 * LOOK_AT_ONCE);
    }
    const third = DISASTER_TARGET_SECONDS / 3;
    expect(took[10]).toBeLessThan(third);
    expect(took[25]).toBeLessThan(third);
    // 12 pairs are one round, 27 are three: each round more costs one wait of each of the stages.
    const rounds = Math.ceil(27 / LOOK_AT_ONCE) - Math.ceil(12 / LOOK_AT_ONCE);
    expect((took[25] ?? 0) - (took[10] ?? 0)).toBeLessThan(rounds * (5 + 11 + 3 + 1));
  });

  it('a side that is late or back is noticed: fenced in its full time, and refused when it is newer', async () => {
    // It says nothing to the preflight, and to the fence only after eight seconds.
    const world = new World(3, true);
    const watch = new Watch();
    watch.look = (id, name) => {
      if (id === 'fence' && name === 'c02')
        Object.assign(world.at(1, 'c02'), { silent: false, slowMs: 8000 });
    };
    const r = await run(world, 'disaster', { watch });
    expect(r.code, r.text).toBe(0);
    expect(stageOf(r, 'fence')?.result).toMatchObject({
      c01: { result: 'unreachable' },
      c02: { result: 'fenced' },
      c03: { result: 'unreachable' },
    });
    expect(world.at(1, 'c02')).toMatchObject({ open: false, did: { fenced: 1 } });

    // Gone for the fence, back for the swap, and since then the primary of its pair again.
    const other = new World(3, true);
    const second = new Watch();
    second.look = (id, name) => {
      if (id === 'registry' && name === 'c02') {
        Object.assign(other.at(1, 'c02'), { silent: false, slowMs: 1000, changedAt: new Date() });
      }
    };
    const refused = await run(other, 'disaster', { watch: second });
    expect(refused.code).toBe(1);
    expect(refused.text).toContain(
      'stopped at registry of "c02": the other side of "c02" is not the one',
    );
    expect([...other.swaps].sort()).toEqual(['c01', 'c03']);
  });
});

describe('side by side', () => {
  for (const mode of ['planned', 'disaster'] as const) {
    it(`${mode}: never more than the bound, each stage after the last pair of the one before, the platform first`, async () => {
      const world = new World(25, mode === 'disaster');
      const r = await run(world, mode, { delay: (n) => (n.charCodeAt(2) % 5) * 300 });
      expect(r.code, r.text).toBe(0);
      expectAllDone(world);
      const { events, most } = r.watch;
      const stages = PAIR_STAGES(mode);
      for (const id of stages) expect(most[id], id).toBe(LOOK_AT_ONCE);
      expect(world.connections.most).toBeLessThanOrEqual(4 * LOOK_AT_ONCE);
      // The events of the stages stand one after the other: no `open` before the end of the last fence.
      expect(events.map((e) => e.id).filter((id, i, all) => id !== all[i - 1])).toEqual(stages);
      for (const id of ['open', 'registry']) {
        const own = events.filter((e) => e.id === id).slice(0, 2);
        expect(own).toEqual([
          { id, name: 'platform', what: 'begin' },
          { id, name: 'platform', what: 'end' },
        ]);
      }
    });
  }

  it('the lines, the state file and the report name the pairs in the order of the plan', async () => {
    const world = new World(25, true);
    world.at(2, 'c05').name = 'other';
    world.at(2, 'c20').name = 'other';
    // The later a pair stands, the sooner it is through.
    const delay = (name: string) => (30 - world.names.indexOf(name)) * 400;
    const argv = ['--confirm', world.names.filter((n) => !['c05', 'c20'].includes(n)).join(',')];
    const r = await run(world, 'disaster', { delay, argv });
    expect(r.code, r.text).toBe(0);
    const names = world.names.filter((n) => !['c05', 'c20'].includes(n));
    const ends = r.watch.names('fence');
    expect(ends).not.toEqual(names);
    expect(r.state?.names).toEqual(names);
    expect((r.state as unknown as { lost: Result[] }).lost.map((l) => l.databaseId)).toEqual([
      'c05',
      'c20',
    ]);
    expect(Object.keys(r.state?.dataUpTo ?? {})).toEqual(names);
    for (const id of PAIR_STAGES('disaster')) {
      expect(Object.keys(stageOf(r, id)?.result ?? {}), id).toEqual(names);
      const said = r.lines.map((l) => new RegExp(`^standby:switch ${id} (\\S+): `).exec(l)?.[1]);
      expect(said.filter(Boolean), id).toEqual(names);
    }
    const report = r.lines.map((l) => /^ {2}(\S+): mode disaster/.exec(l)?.[1]).filter(Boolean);
    expect(report).toEqual(names);
  });
});

describe('one pair fails in the middle', () => {
  for (const mode of ['planned', 'disaster'] as const) {
    // The fence of a disaster switch stops nothing: the last test of this block.
    const stages = PAIR_STAGES(mode).filter((id) => id !== 'preflight');
    for (const id of stages.filter((s) => mode === 'planned' || s !== 'fence')) {
      it(`${mode}, ${id}: those under way end and are recorded, and --resume does the rest once`, async () => {
        const world = new World(25, mode === 'disaster');
        const cwd = folder();
        const watch = new Watch();
        watch.failing.add(`${id}:c12`);
        const delay = (n: string) => (n === 'c12' ? 50 : 700);
        const first = await run(world, mode, { cwd, watch, delay });
        expect(first.code).toBe(1);
        expect(first.text).toContain(`stopped at ${id} of "c12": broken at c12`);
        expect(first.lines.at(-1)).toMatch(/run again with --resume$/);
        // Nobody was started after the failure, whoever was under way ended and is in the file.
        const ended = watch.names(id);
        expect(watch.names(id, 'begin')).toHaveLength(ended.length + 1);
        expect(ended.length).toBeGreaterThan(LOOK_AT_ONCE);
        expect(ended.length).toBeLessThan(world.names.length - 1);
        const inOrder = world.names.filter((n) => ended.includes(n));
        expect(first.state?.partial?.id).toBe(id);
        expect(Object.keys(first.state?.partial?.result ?? {})).toEqual(inOrder);
        expect(first.state?.stages.map((s) => s.id)).not.toContain(id);
        expect(
          PAIR_STAGES(mode)
            .filter((s) => watch.names(s).length > 0)
            .at(-1),
        ).toBe(id);

        const r = await run(world, mode, { cwd, watch, delay, argv: ['--resume'] });
        expect(r.code, r.text).toBe(0);
        expect(r.state).not.toHaveProperty('partial');
        for (const stage of stages) {
          // What only closes or asks is asked of the databases again; nothing is opened, detached or
          // swapped again (`expectAllDone`).
          const again = ['fence', 'final-beat', 'registry'].includes(stage) && id === stage;
          const asked = again ? inOrder : [];
          expect(watch.names(stage).sort(), stage).toEqual([...world.names, ...asked].sort());
          for (const name of asked.filter((n) => stage === 'registry' && world.ids.includes(n))) {
            expect(stageOf(r, stage)?.result[name], name).toMatchObject({ result: 'unchanged' });
          }
          expect(Object.keys(stageOf(r, stage)?.result ?? {}), stage).toEqual(world.names);
        }
        // The time of a stage is that of both runs.
        expect(stageOf(r, id)?.ms).toBeGreaterThan(first.state?.partial?.ms ?? 0);
        expectAllDone(world);
      });
    }
  }

  for (const mode of ['planned', 'disaster'] as const) {
    it(`${mode}: an old side opened by hand after a stop in the fence is fenced again before anything opens`, async () => {
      const world = new World(5, false);
      const cwd = folder();
      const watch = new Watch();
      watch.failing.add('fence:c05');
      const first = await run(world, mode, { cwd, watch });
      expect(first.code).toBe(1);
      expect(first.state?.partial?.result.c01).toMatchObject({ result: 'fenced' });
      expect(world.at(1, 'c01').open).toBe(false);
      // So that people can work until the cause is mended (docs/RUNBOOK.md, "Giving a switch up").
      world.at(1, 'c01').open = true;
      const stillOpen: string[] = [];
      watch.look = (id) => {
        if (id !== 'fence') stillOpen.push(...world.names.filter((n) => world.at(1, n).open));
      };
      const r = await run(world, mode, { cwd, watch, argv: ['--resume'] });
      expect(r.code, r.text).toBe(0);
      expect(stillOpen).toEqual([]);
      expect(stageOf(r, 'fence')?.result.c01).toMatchObject({ result: 'fenced' });
      expectAllDone(world);
    });
  }

  it('a planned preflight that fails leaves no state file, and nothing was fenced', async () => {
    const world = new World(25, false);
    const watch = new Watch();
    watch.failing.add('preflight:c12').add('preflight:c11');
    const r = await run(world, 'planned', { watch, delay: () => 100 });
    expect(r.code).toBe(1);
    // Both that failed are named, in the order of the plan.
    const stops = r.lines
      .filter((l) => l.includes('stopped at'))
      .map((l) => /"(\w+)"/.exec(l)?.[1]);
    expect(stops).toEqual(['c11', 'c12']);
    expect(r.lines.at(-1)).toContain('nothing was changed');
    expect(r.state).toBeUndefined();
    expect(watch.names('fence', 'begin')).toEqual([]);
  });

  it('a disaster names an old side that lets a role in, and one found gone is asked again after a crash', async () => {
    const world = new World(5, true);
    Object.assign(world.at(1, 'c03'), { silent: false, leaky: true });
    Object.assign(world.at(1, 'c04'), { silent: false });
    const cwd = folder();
    const first = await run(world, 'disaster', { cwd, stopAfter: 'fence' });
    expect(first.code, first.text).toBe(0);
    expect(first.text).toMatch(/fence c03: failed .*may still take writes/);
    const state = first.state as State;
    const fence = state.stages.at(-1);
    expect(fence?.result.c04).toMatchObject({ result: 'fenced' });

    // The process ended before the stage did: four pairs are in the file. The side of c01 is back.
    const { platform, c01, c03, c04 } = fence?.result ?? {};
    const partial = { id: 'fence', ms: 1000, result: { platform, c01, c03, c04 } };
    const crashed = { ...state, stages: state.stages.slice(0, -1), partial };
    writeFileSync(join(cwd, DEFAULT_STATE_FILE), JSON.stringify(crashed));
    world.at(1, 'c01').silent = false;
    // A resume that stops too forgets nothing of what the file said.
    const stopping = new Watch();
    stopping.failing.add('fence:platform');
    const again = await run(world, 'disaster', { cwd, watch: stopping, argv: ['--resume'] });
    expect(again.code).toBe(1);
    expect(Object.keys(again.state?.partial?.result ?? {})).toEqual(world.names);
    expect(again.state?.partial?.result.platform).toEqual(platform);

    writeFileSync(join(cwd, DEFAULT_STATE_FILE), JSON.stringify(crashed));
    const watch = new Watch();
    const r = await run(world, 'disaster', { cwd, watch, argv: ['--resume'] });
    expect(r.code, r.text).toBe(0);
    expect(watch.names('fence', 'begin')).toEqual(world.names);
    expect(stageOf(r, 'fence')?.result.c01).toMatchObject({ result: 'fenced' });
    expect(world.at(1, 'c01').open).toBe(false);
  });
});

describe('the state file', () => {
  it('is written by one at a time and says neither more nor less than what is done', async () => {
    const world = new World(25, true);
    const cwd = folder();
    const watch = new Watch();
    let looks = 0;
    watch.look = (id) => {
      if (id === 'preflight') return;
      const { stages, partial } = readStateOf(cwd);
      const recorded = partial?.id === id ? Object.keys(partial.result) : [];
      // A lane that is free takes the next pair only after it has recorded the last one.
      expect(stages.map((s) => s.id)).not.toContain(id);
      expect([...recorded].sort()).toEqual(watch.names(id).sort());
      looks += 1;
    };
    const r = await run(world, 'disaster', { cwd, watch, delay: (n) => n.charCodeAt(2) * 7 });
    expect(r.code, r.text).toBe(0);
    expect(looks).toBe(5 * world.names.length);
    // Created once; from then on a write is through, its rename too, before the next begins.
    expect(io.files.slice(0, 2)).toEqual(['write', 'written']);
    const rest = io.files.slice(2);
    expect(rest.length).toBeGreaterThan(3 * looks);
    expect(rest).toEqual(
      Array.from({ length: rest.length / 3 }, () => ['write', 'written', 'renamed']).flat(),
    );
  });

  it('that cannot be written stops the run: no other pair begins, and a resume finishes it', async () => {
    const world = new World(25, true);
    const cwd = folder();
    const watch = new Watch();
    watch.look = (id) => {
      if (id === 'detach' && watch.names('detach').length === 0) io.room = 3;
    };
    const first = await run(world, 'disaster', { cwd, watch, delay: () => 100 });
    expect(first.code).toBe(1);
    expect(first.text).toMatch(
      /could not be written \(no space left on device\); stopped in detach$/m,
    );
    expect(watch.names('detach').length).toBeLessThan(LOOK_AT_ONCE + 4);
    expect(watch.names('sequences', 'begin')).toEqual([]);
    expect(Object.keys(first.state?.partial?.result ?? {})).toHaveLength(3);
    io.room = Number.POSITIVE_INFINITY;
    const r = await run(world, 'disaster', { cwd, argv: ['--resume'] });
    expect(r.code, r.text).toBe(0);
    expectAllDone(world);
  });

  it('with a part of another stage, or of a pair that is not in the run, is refused', async () => {
    const world = new World(3, true);
    const cwd = folder();
    const first = await run(world, 'disaster', { cwd, stopAfter: 'fence' });
    for (const partial of [
      { id: 'open', result: {} },
      { id: 'fence', result: {} },
      { id: 'detach', result: { c99: { result: 'detached' } } },
      { id: 'detach' },
      null,
    ]) {
      const state = { ...first.state, partial };
      writeFileSync(join(cwd, DEFAULT_STATE_FILE), JSON.stringify(state));
      const watch = new Watch();
      const r = await run(world, 'disaster', { cwd, watch, argv: ['--resume'] });
      expect(r.code).toBe(1);
      expect(r.text).toContain('has a part of a stage that is not the next one');
      expect(watch.events).toEqual([]);
    }
  });
});
