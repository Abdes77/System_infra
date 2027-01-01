// KSB5, first part (docs/design/part-31.md 5.1): no URL or password leaves the standby's
// configuration and secret handling. A marker password made at run time sits in every map, every
// database URL variable, a SWITCH_ value, VERCEL_TOKEN and the heartbeat address; every refusal of
// `loadStandbyConfig`, every line through `standbyCleaner` and every error through `cleanError`
// must then carry neither the marker (as written or percent-encoded) nor any `postgres://` text.
// Later steps add their commands to this file; TS7AS03 added standby:check and standby:init,
// TS7AS04 standby:migrate, TS7AS05 standby:status, standby:watch and standby:resume, TS7AS06
// standby:switch (its plan, refusals, stops, report and state file), TS7AS07 its hosting stages (the
// Vercel driver's errors against the stand-in, its command-line fallback, the drivers manual and
// local, the refusal of a missing SWITCH_ value), TS7AS09 standby:cleanup, TS7AS04b the look of
// standby:migrate at its standbys and the failures of its seed steps, TS7AS11a a fence that a server
// refused and the look at the function region before a planned switch, TS7AS11b the table of every command
// at the end (rehearse:standby and pnpm seed included), run as the command line runs it, with everything
// it prints on either stream searched, also for the start of the marker. The same commands on a real
// pair are in no-leak.slow.test.ts.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { parseRehearseArgs } from '../../rehearse/standby.mjs';
import { runSeed } from '../../seed/index.mjs';
import { runCleanup, standbyCleanup } from '../cleanup.mjs';
import { loadStandbyConfig } from '../config.mjs';
import { readTargets } from '../hosting.mjs';
import { standbyMigrate } from '../migrate.mjs';
import { runCheck } from '../roles.mjs';
import {
  cleanError,
  errorText,
  StandbyConfigError,
  StandbyError,
  standbyCleaner,
  withoutSecrets,
} from '../secrets.mjs';
import { runInit } from '../setup.mjs';
import { runStatus } from '../status.mjs';
import { DEFAULT_STATE_FILE, runSwitch } from '../switch.mjs';
import { runResume, runWatch, standbyWatch } from '../watch.mjs';
import { type FakeVercel, startFakeVercel } from './fake-vercel.ts';
import { captureOutput } from './support.ts';

const hex = randomBytes(8).toString('hex');
/** The marker as a password: with characters that a URL must percent-encode. */
const MARKER = `Mk${hex}/+=,`;
const ENCODED = encodeURIComponent(MARKER);
const HEARTBEAT_TOKEN = `hb${hex}`;
const forms = [
  MARKER,
  ENCODED,
  `Mk${hex}`,
  // The start alone: what a message shows that cuts a value short.
  `Mk${hex.slice(0, 6)}`,
  HEARTBEAT_TOKEN,
  `beats.example.test/ping/${HEARTBEAT_TOKEN}`,
];

const url = (role: string, port: number, db: string) =>
  `postgres://${role}:${ENCODED}@127.0.0.1:${port}/${db}?connect_timeout=2`;

/** An environment with the marker in every place that holds a secret. */
function env(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp_platform'),
    MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 1, 'erp_tenant'),
    TENANT_DATABASE_URL_B: url('erp_client', 1, 'erp_tenant_b'),
    CLIENT_PLATFORM_DATABASE_URL: url('erp_client', 1, 'erp_platform'),
    STANDBY_URLS: `platform=${url('erp_migrator', 2, 'sp')},main=${url('erp_migrator', 2, 'st')},b=${url('erp_migrator', 2, 'sb')}`,
    STANDBY_REPLICATOR_URLS: `platform=${url('erp_replicator', 2, 'sp')},main=${url('erp_replicator', 2, 'st')},b=${url('erp_replicator', 2, 'sb')}`,
    STANDBY_SOURCE_URLS: `main=${url('erp_replicator', 1, 'erp_tenant')}`,
    STANDBY_HEARTBEAT_URL: `https://beats.example.test/ping/${HEARTBEAT_TOKEN}`,
    SWITCH_CLIENT_PLATFORM_DATABASE_URL: url('erp_client', 3, 'sp'),
    SWITCH_ADMIN_SECRET: `sw-${MARKER}`,
    VERCEL_TOKEN: `vt-${MARKER}`,
    DATABASE_DISPATCH_SECRET_KEYS: `k2:${MARKER}`,
    ...overrides,
  };
}

function assertClean(text: string, what: string): void {
  for (const form of forms) expect(text, what).not.toContain(form);
  expect(text, what).not.toMatch(/postgres(ql)?:\/\//i);
}

/** Every configuration `loadStandbyConfig` refuses, each with the marker in all its URLs. */
const refused: [string, Record<string, string | undefined>][] = [
  ['a bad name', { STANDBY_URLS: `Main=${url('m', 2, 'x')}` }],
  ['an entry without a name', { STANDBY_URLS: url('m', 2, 'x') }],
  ['a doubled name', { STANDBY_URLS: `main=${url('m', 2, 'x')},main=${url('m', 2, 'y')}` }],
  ['a URL of another kind', { STANDBY_URLS: `main=mysql://u:${ENCODED}@h/x` }],
  ['a pooler URL', { STANDBY_URLS: `main=postgres://u:${ENCODED}@ep-a-pooler.example.test/x` }],
  ['a malformed URL', { STANDBY_REPLICATOR_URLS: `main=postgres://u:${ENCODED}@[bad/x` }],
  ['a pooler primary', { MIGRATOR_TENANT_DATABASE_URL: `${url('m', 1, 'x')}&pgbouncer=true` }],
  ['a missing replicator URL', { STANDBY_REPLICATOR_URLS: '' }],
  ['a missing standby', { STANDBY_URLS: `main=${url('m', 2, 'st')}` }],
  ['a name without a primary', { STANDBY_SOURCE_URLS: `zz=${url('r', 1, 'x')}` }],
  [
    'platform beside a shared main',
    {
      MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp_tenant'),
      TENANT_DATABASE_URL_B: undefined,
    },
  ],
  [
    'a standby on its primary',
    {
      STANDBY_URLS: `platform=${url('m', 1, 'erp_platform')},main=${url('m', 2, 'st')},b=${url('m', 2, 'sb')}`,
    },
  ],
  [
    'a malformed platform URL',
    { MIGRATOR_PLATFORM_DATABASE_URL: `postgres://u:${ENCODED}@[bad/x` },
  ],
  [
    'a platform URL of another kind',
    { MIGRATOR_PLATFORM_DATABASE_URL: `mysql://u:${ENCODED}@h/x` },
  ],
  ['a tenant database named platform', { TENANT_DATABASE_URL_PLATFORM: url('m', 1, 'erp_p') }],
  ['no database environment', { MIGRATOR_PLATFORM_DATABASE_URL: undefined }],
  ['a bad lag limit', { STANDBY_LAG_LIMIT_SECONDS: `x${MARKER}` }],
  ['a bad sequence margin', { STANDBY_SEQUENCE_MARGIN: ENCODED }],
];

describe('no secret in the output of the standby configuration (KSB5)', () => {
  it('accepts the full environment and cleans what it would print', () => {
    const config = loadStandbyConfig(env());
    expect(config.pairs.map((p) => p.name)).toEqual(['platform', 'main', 'b']);
    const line = config.pairs
      .map(
        (p) => `${p.name}: ${p.primaryUrl} ${p.standbyUrl} ${p.replicatorUrl} ${p.sourceUrl ?? ''}`,
      )
      .join('; ');
    assertClean(config.clean(`${line} ${config.heartbeatUrl}`), 'the pairs through clean');
  });

  for (const [label, overrides] of refused) {
    it(`refuses ${label} with a clean message`, () => {
      let caught: unknown;
      try {
        loadStandbyConfig(env(overrides));
      } catch (e) {
        caught = e;
      }
      expect(caught, label).toBeInstanceOf(StandbyConfigError);
      const e = caught as StandbyConfigError;
      assertClean(e.message, label);
      assertClean(String(e.stack), `${label}, stack`);
      const cleaned = cleanError(e, standbyCleaner(env(overrides)));
      expect(cleaned).toBeInstanceOf(StandbyConfigError);
      expect(cleaned.message).toBe(e.message);
    });
  }

  it('removes every secret of the environment from a line', () => {
    const e = env();
    const clean = standbyCleaner(e);
    const lines = [
      ...Object.values(e).filter((v): v is string => typeof v === 'string'),
      `password=${MARKER} and ${ENCODED}`,
      `connecting to ${url('erp_migrator', 2, 'st').replace('?connect_timeout=2', '')} failed`,
      `postgresql://u:${ENCODED}@db.example.test/x is down`,
      `POST beats.example.test/ping/${HEARTBEAT_TOKEN} answered 500`,
      `token vt-${MARKER} refused`,
    ];
    for (const line of lines) assertClean(clean(line), `the line "${clean(line)}"`);
    // Text without a secret stays as it is.
    expect(clean('pair main: lag 3 s, 1 true')).toBe('pair main: lag 3 s, 1 true');
  });

  it('cleans a driver error and any error into a StandbyError without cause or stack', async () => {
    const clean = standbyCleaner(env());
    const sql = postgres(url('erp_migrator', 1, 'st'), { max: 1, connect_timeout: 2 });
    let failure: unknown;
    try {
      await sql`select 1`;
    } catch (e) {
      failure = e;
    } finally {
      await sql.end({ timeout: 1 });
    }
    expect(failure).toBeInstanceOf(Error);
    for (const e of [
      failure,
      new Error(`could not connect with ${url('erp_migrator', 2, 'st')}`),
      Object.assign(new Error(`password ${MARKER}`), { cause: MARKER }),
      new StandbyError('SYNC', `subscription on ${url('erp_replicator', 1, 'x')} failed`),
      `a thrown string with ${ENCODED}`,
    ]) {
      const out = cleanError(e, clean);
      expect(out).toBeInstanceOf(StandbyError);
      assertClean(out.message, out.message);
      assertClean(String(out.stack), 'stack');
      expect((out as Error & { cause?: unknown }).cause).toBeUndefined();
      expect(out.code).toBe(e instanceof StandbyError ? 'SYNC' : 'FAILED');
    }
  });
});

// TS7AS03: the two commands against unreachable databases (127.0.0.1:1 and :2 refuse at once), every
// URL carrying the marker password. Each prints why it stopped, and nothing of a URL or password.
describe('no secret in the output of standby:check and standby:init (KSB5)', () => {
  it('standby:check names every unreachable side without a secret and exits 1', async () => {
    const lines: string[] = [];
    expect(await runCheck({ env: env(), log: (l: string) => lines.push(l) })).toBe(1);
    expect(lines).toHaveLength(6);
    for (const name of ['platform', 'main', 'b']) {
      for (const side of ['primary', 'standby']) {
        expect(lines.some((l) => l.startsWith(`${name} ${side}: not reachable`))).toBe(true);
      }
    }
    for (const line of lines) assertClean(line, line);
  });

  for (const argv of [
    [],
    ['--names', 'main'],
    ['--names=main,b', '--rebuild'],
    ['--names', 'zz'],
  ]) {
    it(`standby:init ${argv.join(' ')} stops with a clean message and exits 1`, async () => {
      const lines: string[] = [];
      expect(await runInit({ argv, env: env(), log: (l: string) => lines.push(l) })).toBe(1);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.at(-1)).toMatch(/^standby:init failed: /);
      for (const line of lines) assertClean(line, line);
    });
  }

  it('standby:init with a bad option prints the usage only and exits 2', async () => {
    const lines: string[] = [];
    expect(
      await runInit({
        argv: [`--names`, '--x', ENCODED],
        env: env(),
        log: (l: string) => lines.push(l),
      }),
    ).toBe(2);
    expect(
      await runInit({ argv: [`--pw=${MARKER}`], env: env(), log: (l: string) => lines.push(l) }),
    ).toBe(2);
    for (const line of lines) assertClean(line, line);
  });
});

// TS7AS04: standby:migrate with an injected migrator (no shared database is reached) that prints a
// line holding every URL it was given and, where told, fails with them; the sync after it meets
// the unreachable addresses of the environment. Every line it prints is clean.
describe('no secret in the output of standby:migrate (KSB5)', () => {
  type Options = { env: Record<string, string | undefined>; log: (l: string) => void };
  function migrator(fail: boolean) {
    const calls: Options[] = [];
    const migrateFn = async (o: Options) => {
      calls.push(o);
      const urls = Object.values(o.env).filter((v): v is string => typeof v === 'string');
      o.log(`migrate: applied 0001_x.sql to ${urls.join(' ')}`);
      if (fail)
        throw Object.assign(new Error(`connect to ${urls.join(', ')} failed`), { cause: MARKER });
      return { applied: [], retries: 0 };
    };
    return { calls, migrateFn };
  }
  /** The steps for seed rows without a database; the one named `failing` fails with a URL. */
  const seedsFn = (failing?: string) => async () => {
    const step = (name: string) => async () => {
      if (name === failing) throw new Error(`${name} at ${url('erp_replicator', 1, 'x')} failed`);
    };
    return {
      mark: step('mark'),
      purge: step('purge'),
      finish: async () => [],
      unfinished: () => '; run again',
      close: async () => {},
    };
  };

  for (const [label, overrides, fail, calls] of [
    ['with standbys, the sync failing on unreachable pairs', {}, false, 2],
    ['with standbys, the standby migration failing', {}, true, 1],
    ['without a standby, the migration failing', { STANDBY_URLS: '' }, true, 1],
    ['with a refused configuration', { STANDBY_REPLICATOR_URLS: '' }, false, 0],
  ] as const) {
    it(`standby:migrate ${label} stops with a clean message and exits 1`, async () => {
      const lines: string[] = [];
      const m = migrator(fail);
      expect(
        await standbyMigrate({
          env: env(overrides),
          migrateFn: m.migrateFn,
          seedsFn: seedsFn(),
          log: (l: string) => lines.push(l),
        }),
      ).toBe(1);
      expect(m.calls).toHaveLength(calls);
      expect(lines.at(-1)).toMatch(/^standby:migrate failed at /);
      for (const line of lines) assertClean(line, line);
    });
  }

  it('standby:migrate refuses an unreachable standby before any migration, with a clean message', async () => {
    const lines: string[] = [];
    const m = migrator(false);
    const log = (l: string) => lines.push(l);
    expect(await standbyMigrate({ env: env(), migrateFn: m.migrateFn, log })).toBe(1);
    expect(m.calls).toHaveLength(0);
    expect(lines.at(-1)).toMatch(
      /^standby:migrate failed at the look at the standbys: the standby of "platform": /,
    );
    for (const line of lines) assertClean(line, line);
  });

  for (const [failing, calls] of [
    ['mark', 0],
    ['purge', 1],
  ] as const) {
    it(`standby:migrate stops at a failing ${failing} with a clean message`, async () => {
      const lines: string[] = [];
      const m = migrator(false);
      expect(
        await standbyMigrate({
          env: env(),
          migrateFn: m.migrateFn,
          seedsFn: seedsFn(failing),
          log: (l: string) => lines.push(l),
        }),
      ).toBe(1);
      expect(m.calls).toHaveLength(calls);
      expect(lines.at(-1)).toMatch(/^standby:migrate failed at .* failed; run again$/);
      for (const line of lines) assertClean(line, line);
    });
  }
});

// TS7AS05: standby:status, standby:watch --once and standby:resume against the unreachable
// addresses, with the heartbeat address carrying the marker: every line is clean, and no heartbeat
// is requested for pairs that cannot be read. A heartbeat that fails names neither its URL nor path.
describe('no secret in the output of standby:status, standby:watch and standby:resume (KSB5)', () => {
  const sources = {
    STANDBY_SOURCE_URLS: `platform=${url('erp_replicator', 1, 'erp_platform')},main=${url('erp_replicator', 1, 'erp_tenant')},b=${url('erp_replicator', 1, 'erp_tenant_b')}`,
  };

  for (const argv of [[], ['--json'], ['--names', 'main']]) {
    it(`standby:status ${argv.join(' ')} reads every pair unreachable and exits 1`, async () => {
      const lines: string[] = [];
      expect(await runStatus({ argv, env: env(), log: (l: string) => lines.push(l) })).toBe(1);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.join('\n')).toMatch(/unreachable/);
      for (const line of lines) assertClean(line, line);
    });
  }

  it('standby:status with a bad option prints the usage only and exits 2', async () => {
    const lines: string[] = [];
    expect(
      await runStatus({ argv: [`--x=${MARKER}`], env: env(), log: (l: string) => lines.push(l) }),
    ).toBe(2);
    for (const line of lines) assertClean(line, line);
  });

  for (const [label, overrides] of [
    ['every pair with its source', sources],
    ['a pair without its source', {}],
    ['a refused configuration', { STANDBY_REPLICATOR_URLS: '' }],
  ] as const) {
    it(`standby:watch --once with ${label} requests no heartbeat and exits 1`, async () => {
      const lines: string[] = [];
      const requested: string[] = [];
      const fetchSpy = (async (u: string) => {
        requested.push(u);
        return new Response('ok');
      }) as unknown as typeof fetch;
      expect(
        await runWatch({
          argv: ['--once', '--interval', '5'],
          env: env(overrides),
          log: (l: string) => lines.push(l),
          fetch: fetchSpy,
        }),
      ).toBe(1);
      expect(requested).toEqual([]);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        assertClean(line, line);
        expect(() => JSON.parse(line)).not.toThrow();
      }
    });
  }

  it('standby:watch --once logs every unreachable pair as standby.broken', async () => {
    const lines: string[] = [];
    await runWatch({ argv: ['--once'], env: env(sources), log: (l: string) => lines.push(l) });
    const events = lines.map((l) => JSON.parse(l));
    expect(events.filter((e) => e.event === 'standby.broken').map((e) => e.pair)).toEqual([
      'platform',
      'main',
      'b',
    ]);
    expect(events.filter((e) => e.event === 'standby.beat_failed')).toHaveLength(3);
    expect(events.find((e) => e.event === 'standby.status')).toMatchObject({
      healthy: false,
      heartbeat: 'withheld',
    });
  });

  it('a heartbeat that fails or answers an error is logged without its address', async () => {
    const config = loadStandbyConfig(env(sources));
    const healthy = async (pair: { name: string }) => ({
      name: pair.name,
      state: 'streaming',
      lagSeconds: 0,
      dataUpTo: new Date().toISOString(),
      slot: { active: true, walStatus: 'reserved', retainedBytes: 0 },
      behind: [],
      unpublished: [],
    });
    for (const fetchFn of [
      async (u: string) => {
        throw Object.assign(new Error(`request to ${u} failed, password ${MARKER}`), {
          cause: MARKER,
        });
      },
      async () => new Response('no', { status: 503 }),
    ]) {
      const lines: string[] = [];
      expect(
        await standbyWatch(config, {
          once: true,
          statusFn: healthy,
          beatFn: async () => new Map(),
          fetch: fetchFn as unknown as typeof fetch,
          heartbeatTimeoutMs: 500,
          log: (l: string) => lines.push(l),
        }),
      ).toBe(1);
      const status = JSON.parse(lines.at(-1) ?? '{}');
      expect(status).toMatchObject({ event: 'standby.status', healthy: true, heartbeat: 'failed' });
      for (const line of lines) assertClean(line, line);
    }
  });

  it('standby:watch with a bad interval prints the usage only and exits 2', async () => {
    const lines: string[] = [];
    for (const argv of [['--interval', ENCODED], ['--interval'], [`--y${MARKER}`]]) {
      expect(await runWatch({ argv, env: env(), log: (l: string) => lines.push(l) })).toBe(2);
    }
    for (const line of lines) assertClean(line, line);
  });

  for (const argv of [[], ['--names', 'main'], ['--names', 'zz']]) {
    it(`standby:resume ${argv.join(' ')} stops with a clean message and exits 1`, async () => {
      const lines: string[] = [];
      expect(await runResume({ argv, env: env(), log: (l: string) => lines.push(l) })).toBe(1);
      expect(lines.at(-1)).toMatch(/^standby:resume failed: /);
      for (const line of lines) assertClean(line, line);
    });
  }
});

// TS7AS06: standby:switch against the unreachable addresses. The plan, every refusal and every stop
// is clean; so is a state file a run wrote (a disaster fence that reaches nothing records its clean
// reason) and the report printed from it.
describe('no secret in the output or the state file of standby:switch (KSB5)', () => {
  const sources = {
    STANDBY_SOURCE_URLS: `platform=${url('erp_replicator', 1, 'erp_platform')},main=${url('erp_replicator', 1, 'erp_tenant')},b=${url('erp_replicator', 1, 'erp_tenant_b')}`,
  };
  const folders: string[] = [];
  afterAll(() => {
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), 'standby-switch-leak-'));
    folders.push(dir);
    return dir;
  };
  const injected = {
    preflight: async () => ({
      dataUpTo: '2026-12-18T10:00:00.000Z',
      lagSeconds: 0,
      state: 'unreachable',
      subscription: 'enabled',
    }),
    detach: async () => ({ result: 'detached', slotLeft: 'erp_standby_x' }),
    sequences: async () => ({ owned: 0, unowned: 0, margin: 1000 }),
    open: async () => ({ result: 'opened', checked: ['erp_client', 'erp_admin', 'erp_ops'] }),
  };

  for (const [label, argv, overrides, exit] of [
    ['the disaster plan', ['--disaster'], {}, 1],
    ['the planned plan', ['--planned', '--names', 'main'], sources, 1],
    ['a planned switch without a source', ['--planned', '--confirm', 'platform,main,b'], {}, 1],
    ['another confirmation', ['--disaster', '--confirm', 'zz'], {}, 1],
    ['an unknown pair', ['--disaster', '--names', 'zz', '--confirm', 'zz'], {}, 1],
    ['a refused configuration', ['--disaster'], { STANDBY_REPLICATOR_URLS: '' }, 1],
    ['a resume without a state file', ['--disaster', '--resume', '--confirm', 'main'], {}, 1],
    ['a dry run', ['--disaster', '--dry-run'], {}, 1],
    ['a confirmed disaster switch', ['--disaster', '--confirm', 'platform,main,b'], {}, 1],
    ['a confirmed planned switch', ['--planned', '--confirm', 'platform,main,b'], sources, 1],
    ['a bad option', ['--disaster', `--x=${MARKER}`], {}, 2],
    ['a bad state value', ['--disaster', '--state'], {}, 2],
  ] as const) {
    it(`standby:switch with ${label} prints clean lines and writes no state file`, async () => {
      const cwd = folder();
      const lines: string[] = [];
      expect(
        await runSwitch({
          argv: [...argv],
          env: env(overrides),
          cwd,
          root: cwd,
          log: (l: string) => lines.push(l),
        }),
      ).toBe(exit);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) assertClean(line, line);
      expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
    });
  }

  it('the state file and the report of a disaster switch that fenced nothing are clean', async () => {
    const cwd = folder();
    const lines: string[] = [];
    const run = (argv: string[], stopAfter?: string) =>
      runSwitch({
        argv,
        env: env(),
        cwd,
        root: cwd,
        stageFns: injected,
        stopAfter,
        log: (l: string) => lines.push(l),
      });
    expect(await run(['--disaster', '--confirm', 'platform,main,b'], 'fence')).toBe(0);
    const file = join(cwd, DEFAULT_STATE_FILE);
    const half = readFileSync(file, 'utf8');
    assertClean(half, 'the state file after the fence');
    const fence = JSON.parse(half).stages.find((s: { id: string }) => s.id === 'fence');
    expect(Object.values(fence.result).map((r) => (r as { result: string }).result)).toEqual([
      'unreachable',
      'unreachable',
      'unreachable',
    ]);
    expect(await run(['--disaster', '--resume', '--confirm', 'platform,main,b'])).toBe(0);
    assertClean(readFileSync(file, 'utf8'), 'the finished state file');
    expect(lines.join('\n')).toMatch(/Lost data/);
    for (const line of lines) assertClean(line, line);
  });
});

describe('no secret in the output of a failed fence (KSB5)', () => {
  it('a server that answers with the password: the reason, the report and the state file are clean', async () => {
    const message = Buffer.from(
      `SFATAL\0VFATAL\0C28P01\0Mno entry for ${MARKER} (${url('erp_migrator', 1, 'x')})\0\0`,
      'utf8',
    );
    const head = Buffer.alloc(5);
    head.write('E', 0, 'ascii');
    head.writeInt32BE(message.length + 4, 1);
    const server = createServer((socket) => {
      socket.on('error', () => {});
      socket.once('data', () => socket.end(Buffer.concat([head, message])));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as { port: number };
    const cwd = mkdtempSync(join(tmpdir(), 'standby-fence-leak-'));
    mkdirSync(join(cwd, 'docs'));
    const lines: string[] = [];
    try {
      const result = async () => ({ result: 'opened' });
      const code = await runSwitch({
        argv: ['--disaster', '--names', 'main', '--confirm', 'main', '--log'],
        env: env({ MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', port, 'erp_tenant') }),
        cwd,
        root: cwd,
        stageFns: { preflight: result, detach: result, sequences: result, open: result },
        log: (l: string) => lines.push(l),
      });
      expect(code, lines.join('\n')).toBe(0);
      const state = readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8');
      expect(state).toMatch(/"result": "failed"/);
      expect(lines.join('\n')).toMatch(/the fence failed: no entry for \*\*\*/);
      for (const line of lines) assertClean(line, line);
      assertClean(state, 'the state file');
      assertClean(readFileSync(join(cwd, 'docs', 'KPI_LOG.md'), 'utf8'), 'the KSB2 row');
    } finally {
      server.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});

describe('no secret in the output or the state file of the hosting stages of standby:switch (KSB5)', () => {
  const folders: string[] = [];
  const servers: FakeVercel[] = [];
  afterAll(async () => {
    for (const s of servers) await s.stop();
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), 'standby-hosting-leak-'));
    folders.push(dir);
    return dir;
  };
  /** Every new value of both targets carries the marker; so do the token and the project ids. */
  const hostingEnv = (overrides: Record<string, string | undefined> = {}) => {
    const values: Record<string, string> = {};
    for (const target of ['CLIENT', 'ADMIN']) {
      for (const [name, db] of [
        ['PLATFORM_DATABASE_URL', 'sp'],
        ['TENANT_DATABASE_URL', 'st'],
        ['TENANT_DATABASE_URL_B', 'sb'],
      ]) {
        values[`SWITCH_${target}_${name}`] = url(`erp_${target.toLowerCase()}`, 3, db);
        values[`SWITCH_ADMIN_OPS_${name}`] = url('erp_ops', 3, db);
      }
    }
    return env({
      ...values,
      VERCEL_ORG_ID: 'team_leak',
      VERCEL_CLIENT_PROJECT_ID: 'prj_client',
      VERCEL_ADMIN_PROJECT_ID: 'prj_admin',
      STANDBY_HOSTING_REGION: 'lhr1',
      APP_DOMAIN: 'example.test',
      ...overrides,
    });
  };
  const names = 'platform,main,b';
  /** A state file whose database stages are done, so the hosting stages run next. */
  const databaseDone = (cwd: string) => {
    const at = '2026-12-18T10:00:00.000Z';
    const ids = ['preflight', 'fence', 'detach', 'sequences', 'open'];
    writeFileSync(
      join(cwd, DEFAULT_STATE_FILE),
      JSON.stringify({
        kind: 'standby-switch',
        version: 1,
        mode: 'disaster',
        names: names.split(','),
        startedAt: at,
        dataUpTo: {},
        stages: ids.map((id) => ({ id, startedAt: at, finishedAt: at, ms: 1, result: {} })),
      }),
    );
  };
  const resume = ['--disaster', '--resume', '--confirm', names];
  const ok = async () => new Response('{}', { status: 200 });

  async function switchLines(
    argv: string[],
    cwd: string,
    o: { env?: Record<string, string | undefined>; hosting?: Record<string, unknown> } = {},
  ) {
    const lines: string[] = [];
    const code = await runSwitch({
      argv,
      env: o.env ?? hostingEnv(),
      cwd,
      root: cwd,
      targets: readTargets(),
      hosting: { healthFetch: ok, run: async () => 0, ...o.hosting },
      waits: { deployPollMs: 1, healthIntervalMs: 5 },
      log: (l: string) => lines.push(l),
    });
    return { code, lines };
  }

  for (const [label, fail] of [
    ['a 401 that echoes the token and the value', { method: 'POST', path: /\/env$/, status: 401 }],
    [
      'a 500 that echoes the deployment request',
      { method: 'POST', path: /^\/v13\/deployments$/, status: 500 },
    ],
  ] as const) {
    it(`the Vercel driver's message of ${label} is clean`, async () => {
      const api = await startFakeVercel({ fail });
      servers.push(api);
      const cwd = folder();
      databaseDone(cwd);
      const r = await switchLines(resume, cwd, { hosting: { vercelBaseUrl: api.url } });
      expect(r.code).toBe(1);
      expect(r.lines.join('\n')).toMatch(/Vercel answered (401|500)/);
      // The stand-in really received the marker: the cleaning is what keeps it out.
      expect(JSON.stringify(api.calls)).toContain(`vt-${MARKER}`);
      for (const line of r.lines) assertClean(line, line);
      assertClean(readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8'), 'the state file');
    });
  }

  it('a refused look at the function region before a planned switch is clean', async () => {
    const api = await startFakeVercel({
      fail: { method: 'GET', path: /^\/v7\/deployments$/, status: 403 },
    });
    servers.push(api);
    const cwd = folder();
    const source = (db: string) => url('erp_replicator', 1, db);
    const r = await switchLines(['--planned', '--confirm', names], cwd, {
      env: hostingEnv({
        STANDBY_SOURCE_URLS: `platform=${source('p')},main=${source('m')},b=${source('b')}`,
      }),
      hosting: { vercelBaseUrl: api.url },
    });
    expect(r.code).toBe(1);
    expect(r.lines.at(-1)).toMatch(/standby:switch refused: Vercel answered 403 to GET/);
    for (const line of r.lines) assertClean(line, line);
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
  });

  it('a deployment through the command line fallback prints the token as ***', async () => {
    const api = await startFakeVercel({ placeIn: () => ['fra1'] });
    servers.push(api);
    const cwd = folder();
    databaseDone(cwd);
    const r = await switchLines(resume, cwd, {
      hosting: {
        vercelBaseUrl: api.url,
        run: async (_c: string, _a: string[], o: { log?: (l: string) => void }) => {
          o.log?.(`echo of the token vt-${MARKER} and ${url('erp_client', 3, 'sp')}`);
          return 0;
        },
      },
    });
    expect(r.code, r.lines.join('\n')).toBe(0);
    expect(r.lines.join('\n')).toContain('--token=***');
    for (const line of r.lines) assertClean(line, line);
    assertClean(readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8'), 'the finished state file');
  });

  it('the manual driver, the local driver and a missing value print names only', async () => {
    const cwd = folder();
    databaseDone(cwd);
    const manual = await switchLines([...resume, '--driver', 'manual'], cwd);
    expect(manual.code).toBe(1);
    expect(manual.lines.join('\n')).toContain('SWITCH_CLIENT_<NAME>');
    for (const line of manual.lines) assertClean(line, line);
    assertClean(readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8'), 'the waiting state file');

    const local = folder();
    databaseDone(local);
    const done = await switchLines([...resume, '--driver', 'local'], local, {
      hosting: { local: async () => {} },
    });
    expect(done.code).toBe(0);
    for (const line of done.lines) assertClean(line, line);
    assertClean(readFileSync(join(local, DEFAULT_STATE_FILE), 'utf8'), 'the local state file');

    const missing = await switchLines(['--disaster', '--confirm', names], folder(), {
      env: hostingEnv({ SWITCH_ADMIN_TENANT_DATABASE_URL: undefined }),
    });
    expect(missing.code).toBe(1);
    expect(missing.lines.join('\n')).toMatch(/not set: SWITCH_ADMIN_TENANT_DATABASE_URL/);
    for (const line of missing.lines) assertClean(line, line);
  });
});

// TS7AS09: standby:cleanup with the marker in every URL; each database address is refused.
describe('no secret in the output of standby:cleanup (KSB5)', () => {
  for (const [label, argv, exit] of [
    ['an old primary that is not reachable', ['--old-primary', 'main'], 1],
    ['a pair without a source', ['--old-primary', 'b'], 1],
    ['a name that is not a pair', ['--old-primary', 'zz'], 1],
    ['the marker as a name (it holds a comma)', [`--old-primary=${MARKER}`], 2],
    ['the marker without its comma as a name', [`--old-primary=Mk${hex}`], 1],
    ['a bad option', ['--old-primary', 'main', `--x=${MARKER}`], 2],
    ['no value', ['--old-primary'], 2],
  ] as const) {
    it(`standby:cleanup with ${label} prints clean lines and exits ${exit}`, async () => {
      const lines: string[] = [];
      expect(
        await runCleanup({ argv: [...argv], env: env(), log: (l: string) => lines.push(l) }),
      ).toBe(exit);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) assertClean(line, line);
    });
  }

  it('standbyCleanup throws a clean StandbyError for an unreachable database', async () => {
    const e = env();
    const config = loadStandbyConfig(e);
    const main = config.pairs.find((p) => p.name === 'main');
    let caught: unknown;
    try {
      await standbyCleanup({
        name: 'main',
        url: String(main?.primaryUrl),
        replicatorUrl: String(main?.sourceUrl),
        standbyUrl: String(main?.standbyUrl),
        clean: standbyCleaner(e),
        log: () => {},
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(StandbyError);
    assertClean((caught as Error).message, 'the message');
    assertClean(String((caught as Error).stack), 'the stack');
  });
});

// TS7AS11b: every command as its command line runs it (no `log` is passed), so what it prints by itself
// on stdout or stderr counts too. Each gets the marker where an operator could paste it by mistake.
describe('no secret in anything any command prints (KSB5)', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'standby-every-leak-'));
  afterAll(() => rmSync(cwd, { recursive: true, force: true }));
  const source = (db: string) => url('erp_replicator', 1, db);
  const e = env({
    STANDBY_SOURCE_URLS: `platform=${source('p')},main=${source('m')},b=${source('b')}`,
  });
  const all = 'platform,main,b';
  const pasted = url('erp_replicator', 2, 'st');
  const seedEnv = (overrides: Record<string, string | undefined> = {}) => {
    const out: Record<string, string | undefined> = {};
    for (const role of ['MIGRATOR', 'ADMIN', 'CLIENT']) {
      for (const db of ['PLATFORM', 'TENANT']) {
        out[`${role}_${db}_DATABASE_URL`] = url(`erp_${role.toLowerCase()}`, 1, 'erp');
      }
    }
    return { ...out, ...overrides };
  };
  const seed = (argv: string[], overrides?: Record<string, string | undefined>) =>
    runSeed({
      argv,
      env: seedEnv(overrides),
      seed: async () => {
        throw new Error('the seed may not start');
      },
    });
  const switched = (...argv: string[]) => runSwitch({ argv, env: e, cwd, root: cwd });

  const commands: [string, (argv: string[]) => unknown, string[][]][] = [
    ['standby:check', (argv) => runCheck({ argv, env: e }), [[]]],
    ['standby:init', (argv) => runInit({ argv, env: e }), [[], ['--rebuild'], ['--names', MARKER]]],
    [
      'standby:migrate',
      (argv) => standbyMigrate({ argv, env: e }),
      [[], ['--target', MARKER], ['--extra', pasted]],
    ],
    [
      'standby:status',
      (argv) => runStatus({ argv, env: e }),
      [[], ['--json'], ['--names', MARKER]],
    ],
    [
      'standby:watch',
      (argv) => runWatch({ argv, env: e }),
      [['--once'], ['--once', '--interval', MARKER]],
    ],
    ['standby:resume', (argv) => runResume({ argv, env: e }), [[], ['--names', `main,${MARKER}`]]],
    [
      'standby:switch',
      (argv) => switched(...argv),
      [
        ['--disaster'],
        ['--planned'],
        ['--disaster', '--confirm', all],
        ['--planned', '--confirm', all],
        ['--planned', '--confirm', MARKER],
        ['--disaster', '--names', MARKER, '--confirm', MARKER],
        ['--disaster', '--driver', MARKER],
        ['--disaster', '--resume', '--state', pasted],
      ],
    ],
    [
      'standby:cleanup',
      (argv) => runCleanup({ argv, env: e }),
      [
        ['--old-primary', 'main'],
        ['--old-primary', pasted],
      ],
    ],
    ['rehearse:standby', (argv) => parseRehearseArgs(argv), []],
  ];
  /** What an option error shows of an argument is its name at most, for every command that has one. */
  const mistakes = [[`--pw=${MARKER}`], [`--pw${MARKER}`], [MARKER], [pasted], ['--x', MARKER]];

  for (const [name, run, argvs] of commands) {
    it(name, async () => {
      const cases = name === 'standby:migrate' ? argvs : [...argvs, ...mistakes];
      for (const argv of cases) {
        const r = await captureOutput(() => run(argv));
        expect(r.text.trim(), argv.length > 0 ? 'an error or usage' : name).not.toBe('');
        expect(r.value, r.text).not.toBe(0);
        assertClean(r.text, r.text);
      }
      expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
    });
  }

  it('standby:switch repeats no URL given as --state, also one whose password the environment lacks (review)', async () => {
    // No cleaner knows this password: only a message that does not repeat the value keeps it.
    const unknown = `Zz${hex}new`;
    const given = `postgres://erp_replicator:${unknown}@127.0.0.1:2/st`;
    for (const argv of [
      ['--disaster', '--resume'],
      ['--planned'],
      ['--planned', '--confirm', all],
    ]) {
      const r = await captureOutput(() => switched(...argv, '--state', given));
      expect(r.value).toBe(1);
      expect(r.text).toMatch(/--state takes the path of a file, not a URL/);
      expect(r.text).not.toContain(unknown);
      assertClean(r.text, r.text);
    }
  });

  it('pnpm seed --urls-from-env refuses a missing URL, one elsewhere, and --target beside it', async () => {
    const elsewhere = `postgres://erp_admin:${ENCODED}@db.example.test/erp`;
    for (const [argv, overrides, why] of [
      [[], { ADMIN_PLATFORM_DATABASE_URL: undefined }, /ADMIN_PLATFORM_DATABASE_URL/],
      [
        [],
        { ADMIN_TENANT_DATABASE_URL: elsewhere },
        /ADMIN_TENANT.* does not point at this machine/,
      ],
      [[], { TENANT_DATABASE_URL_B: `x ${ENCODED}` }, /TENANT_DATABASE_URL_B is not a URL/],
      [['--target', 'e2e'], {}, /do not go together/],
      [['--target', MARKER], {}, /do not go together/],
      [['--storage', MARKER], {}, /--storage takes 1 or 2/],
      [[], {}, /the seed may not start/],
    ] as const) {
      const r = await captureOutput(() => seed(['--urls-from-env', ...argv], overrides));
      expect(r.value).toBe(1);
      expect(r.text).toMatch(why);
      assertClean(r.text, r.text);
    }
  });

  it('an unexpected error is printed without the URL Node adds to it, its causes included', () => {
    let invalid: unknown;
    try {
      new URL(`postgres://u:${MARKER}@[bad/x`);
    } catch (error) {
      invalid = error;
    }
    expect((invalid as { input?: string }).input).toContain(MARKER);
    const text = errorText(new Error('outer', { cause: invalid }), standbyCleaner(e));
    expect(text).toMatch(/outer[\s\S]*cause: TypeError: Invalid URL[\s\S]*input: <url>/);
    assertClean(text, text);
  });
});

describe('where the replicator credential never goes', () => {
  it('no build gets the secrets of a switch', () => {
    expect(withoutSecrets({ ...env(), PATH: '/bin' })).toEqual({ PATH: '/bin' });
  });

  it("the watcher's image holds no setting of the build machine", () => {
    const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const dockerfile = read('Dockerfile');
    expect(dockerfile).not.toMatch(/^\s*(ENV|ARG)\b/m);
    assertClean(dockerfile, 'the Dockerfile');
    const ignored = read('Dockerfile.dockerignore').split('\n');
    for (const name of ['**/.env', '**/.env.*', '.tmp', '.git', '**/standby-switch*.json*']) {
      expect(ignored, name).toContain(name);
    }
  });
});
