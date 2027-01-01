// The standby commands over the registry without a database (TS7CS04, docs/design/part-31.md 2.13):
// the two options in every command, what a region without a pair is told, what a status says in the
// row of a standby, the watcher's writes, its list read again and its heartbeat, and that nothing any
// command prints holds a password that stands only in the registry's credentials. The configuration is
// the real one over injected rows; the same commands on servers: registry-commands.slow.test.ts.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCleanupArgs, runCleanup } from '../cleanup.mjs';
import {
  commandConfig,
  recordStatuses,
  registryConfigOf,
  statusRow,
  takeRegistryArgs,
} from '../registry.mjs';
import { checkStandbyLogins, runCheck } from '../roles.mjs';
import { runInit } from '../setup.mjs';
import { runStatus } from '../status.mjs';
import { runResume, runWatch, standbyWatch } from '../watch.mjs';
import { leaksOf } from './support.ts';

const MARKER = `Marker${randomBytes(6).toString('hex')}`;

/** A server that refuses every login with a message that holds the password and a URL. */
const hostile = createServer((socket) => {
  socket.on('error', () => {});
  socket.once('data', () => {
    const text = `no entry for ${MARKER}-x at postgres://erp_x:${MARKER}-x@h/x`;
    const fields = Buffer.from(`SFATAL\0VFATAL\0C28P01\0M${text}\0\0`);
    const head = Buffer.alloc(5);
    head.write('E', 0, 'ascii');
    head.writeInt32BE(fields.length + 4, 1);
    socket.end(Buffer.concat([head, fields]));
  });
});
let port = 0;
beforeAll(async () => {
  hostile.listen(0, '127.0.0.1');
  await once(hostile, 'listening');
  port = (hostile.address() as AddressInfo).port;
});
afterAll(() => {
  hostile.close();
});

const url = (role: string, db: string, password = 'pw-env') =>
  `postgres://erp_${role}:${password}@127.0.0.1:${port}/${db}`;
const env = () => ({
  MIGRATOR_PLATFORM_DATABASE_URL: url('migrator', 'main'),
  MIGRATOR_TENANT_DATABASE_URL: url('migrator', 'main'),
  STANDBY_URLS: `main=${url('migrator', 'main_2')}`,
  STANDBY_REPLICATOR_URLS: `main=${url('replicator', 'main_2')}`,
  STANDBY_SOURCE_URLS: `main=${url('replicator', 'main')}`,
});

type Rows = { id: string; region?: string; state?: string }[];
type Selection = Parameters<typeof registryConfigOf>[2] & { registry?: boolean };
/** The configuration a command gets: `rows` are the served databases with the state of their standby. */
async function registryConfig(rows: Rows, selection: Selection = {}) {
  const config = await registryConfigOf(
    env(),
    {
      databases: rows.map(({ id, region = 'eu' }) => ({
        id,
        kind: 'shared',
        region,
        state: 'active',
      })),
      standbys: rows.flatMap(({ id, state }) => (state ? [{ id, state }] : [])),
      open: async (id, table, roles = ['migrator', 'replicator']) => {
        const db = table === 'database_credentials' ? id : `${id}_2`;
        // One password for all: the hostile server answers with it.
        const has = ['migrator', 'replicator', 'client', 'admin'];
        const given = roles.filter((role) => has.includes(role));
        return new Map(given.map((role) => [role, url(role, db, `${MARKER}-x`)]));
      },
    },
    selection,
  );
  const platform = { name: 'main', side: 'primary', url: url('migrator', 'main'), warning: null };
  return { ...config, platform };
}
const b = { id: 'b', state: 'streaming' };

/** Runs a command over `rows`; what it asked `commandConfig` for, its exit code and its lines. */
async function run(
  command: (options: Record<string, unknown>) => Promise<number>,
  argv: string[],
  rows: Rows = [b],
  more: Record<string, unknown> = {},
) {
  const lines: string[] = [];
  const asked: Record<string, unknown>[] = [];
  const load = async (_env: unknown, selection: Selection) => {
    asked.push(selection);
    return registryConfig(rows, selection);
  };
  const log = (line: string) => lines.push(line);
  const code = await command({ argv, env: env(), load, log, ...more });
  expect(leaksOf(lines.join('\n'), MARKER)).toEqual([]);
  return { code, lines, asked, text: lines.join('\n') };
}
const commands = {
  'standby:check': runCheck,
  'standby:init': runInit,
  'standby:status': runStatus,
  'standby:watch': runWatch,
  'standby:resume': runResume,
  'standby:cleanup': runCleanup,
} as Record<string, (options: Record<string, unknown>) => Promise<number>>;
/** What each command needs besides the two options to come as far as its configuration. */
const needs: Record<string, string[]> = {
  'standby:watch': ['--once'],
  'standby:cleanup': ['--old-primary', 'b'],
};

const NOW = '2026-12-23T12:00:00.000Z';
const status = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  state: 'streaming',
  lagSeconds: 0 as number | null,
  dataUpTo: NOW,
  slot: { active: true, walStatus: 'reserved', retainedBytes: 0 },
  behind: [],
  unpublished: [],
  ...over,
});

describe('--registry and --region', () => {
  it('are taken out of the arguments; --region alone means the registry too', () => {
    const take = (...argv: string[]) => takeRegistryArgs(argv, 'u', () => {});
    expect(take('--json')).toEqual({
      selection: { registry: false, region: undefined },
      rest: ['--json'],
    });
    expect(take('--names', 'b', '--registry')).toEqual({
      selection: { registry: true, region: undefined },
      rest: ['--names', 'b'],
    });
    for (const argv of [['--region', 'na'], ['--region=na']]) {
      expect(take(...argv)).toEqual({ selection: { registry: true, region: 'na' }, rest: [] });
    }
  });

  it('refuse a region that is none, without repeating it', () => {
    for (const value of [undefined, '', 'EU', '1a', 'e', '--json', `x${'y'.repeat(16)}`, 'e_u']) {
      const lines: string[] = [];
      const argv = value === undefined ? ['--region'] : ['--region', value];
      expect(takeRegistryArgs(argv, 'u', (l: string) => lines.push(l))).toBeUndefined();
      expect(lines).toEqual(['--region needs the name of a serving region', 'usage: u']);
    }
  });

  for (const [name, command] of Object.entries(commands)) {
    it(`${name} passes them on, and asks for the environment alone without them`, async () => {
      const own = needs[name] ?? [];
      const plain = await run(command, own);
      expect(plain.asked[0]).not.toMatchObject({ registry: true });
      expect((await run(command, [...own, '--registry'])).asked[0]).toMatchObject({
        registry: true,
      });
      const region = await run(command, ['--region', 'eu', ...own]);
      expect(region.asked[0]).toMatchObject({ registry: true, region: 'eu' });
      const wrong = await run(command, [...own, '--region', `P${MARKER}`]);
      expect(wrong).toMatchObject({ code: 2, asked: [] });
      expect(wrong.lines.at(-1)).toMatch(new RegExp(`^usage: pnpm ${name} .*--registry`));
      // The option stays unknown where a typing mistake makes it another.
      expect((await run(command, [...own, '--registri'])).code).toBe(2);
    });
  }

  it('init loads a switched side for --rebuild only, cleanup always, check the logins', async () => {
    expect((await run(runInit, ['--registry'])).asked[0]).toMatchObject({ purpose: 'use' });
    const rebuild = await run(runInit, ['--registry', '--rebuild']);
    expect(rebuild.asked[0]).toMatchObject({ purpose: 'rebuild' });
    const cleanup = await run(runCleanup, ['--registry', '--old-primary', 'b']);
    expect(cleanup.asked[0]).toMatchObject({ purpose: 'rebuild' });
    expect((await run(runCheck, ['--registry'])).asked[0]).toMatchObject({ logins: true });
  });

  it('without them the configuration is that of the environment, and no registry is read', async () => {
    const config = await commandConfig(env());
    expect(config.pairs.map((p: { name: string }) => p.name)).toEqual(['main']);
    expect(config).not.toHaveProperty('unprotected');
    expect(config).not.toHaveProperty('platform');
  });

  it('a configuration knows the regions that have a pair, whichever is asked for', async () => {
    const rows = [
      b,
      { id: 'c', region: 'ca', state: 'copying' },
      { id: 'd', region: 'au', state: 'switched' },
      { id: 'e', region: 'uk' },
    ];
    expect((await registryConfig(rows)).regions).toEqual(['eu', 'na']);
    expect((await registryConfig(rows, { region: 'uk' })).regions).toEqual(['eu', 'na']);
    const rebuild = await registryConfig(rows, { region: 'uk', purpose: 'rebuild' });
    expect(rebuild.regions).toEqual(['au', 'eu', 'na']);
  });
});

describe('--retire', () => {
  const parse = (...argv: string[]) => {
    const lines: string[] = [];
    return { options: parseCleanupArgs(argv, (l: string) => lines.push(l)), why: lines[0] };
  };

  it('takes one name, repeated by --confirm, with --registry or --region', () => {
    const selection = { registry: true, region: undefined };
    expect(parse('--registry', '--retire', 'b', '--confirm', 'b').options).toEqual({
      name: 'b',
      retire: true,
      selection,
    });
    expect(parse('--retire=b', '--confirm=b', '--region=na').options).toMatchObject({
      retire: true,
      selection: { registry: true, region: 'na' },
    });
    expect(parse('--registry', '--old-primary', 'b').options).toEqual({ name: 'b', selection });
  });

  it('is refused otherwise', () => {
    for (const [argv, why] of [
      [['--retire', 'b', '--confirm', 'b'], /needs --registry/],
      [['--registry', '--retire', 'b'], /needs --confirm with the same name/],
      [['--registry', '--retire', 'b', '--confirm', 'c'], /needs --confirm with the same name/],
      [['--registry', '--retire', 'b,c', '--confirm', 'b,c'], /takes one pair name/],
      [['--registry', '--retire', 'b', '--old-primary', 'b'], /do not go together/],
      [['--registry', '--old-primary', 'b', '--confirm', 'b'], /goes with --retire only/],
    ] as const) {
      const r = parse(...argv);
      expect(r.options).toBeUndefined();
      expect(r.why).toMatch(why);
    }
  });
});

describe('what a status says in the row of a standby', () => {
  const same = (t: string) => t;
  for (const [state, over, row] of [
    ['streaming', { lagSeconds: 0.2 }, { state: 'streaming', lagSeconds: 1, error: null }],
    ['streaming', { lagSeconds: 90.4 }, { state: 'streaming', lagSeconds: 91, error: null }],
    ['streaming', { lagSeconds: null }, { state: 'streaming', lagSeconds: null, error: null }],
    ['copying', { lagSeconds: 7 }, { state: 'copying', lagSeconds: 7, error: null }],
    ['disabled', { lagSeconds: 8 }, { state: 'disabled', lagSeconds: 8, error: null }],
    ['broken', { lagSeconds: 9 }, { state: 'disabled', lagSeconds: 9, error: 'broken' }],
    [
      'unreachable',
      { lagSeconds: 3, error: 'the standby could not be read: gone' },
      {
        state: null,
        lagSeconds: null,
        error: 'unreachable: the standby could not be read: gone',
      },
    ],
  ] as const) {
    it(`${state} with ${JSON.stringify(over)}`, () => {
      expect(statusRow('b_2', status('b-2', { state, ...over }), same)).toEqual({
        id: 'b_2',
        ...row,
      });
    });
  }

  it('cleans the reason before it cuts it at 500 characters', () => {
    // Cut first, the start of the password would be left at the end.
    const error = `${'x'.repeat(480)}${MARKER}${'y'.repeat(200)}`;
    const clean = (t: string) => t.replaceAll(MARKER, '***');
    const row = statusRow('b', status('b', { state: 'unreachable', error }), clean);
    expect(row.error).toHaveLength(500);
    expect(row.error).not.toContain(MARKER.slice(0, 5));
  });

  it('the write is one statement for all pairs, under their database ids', async () => {
    const config = await registryConfig([{ id: 'b_2', state: 'streaming' }]);
    const written: { url: string; text: string; rows: unknown }[] = [];
    const connect = (to: string) => ({
      unsafe: async (text: string, [rows]: [string]) => {
        written.push({ url: to, text, rows: JSON.parse(rows) });
        return [];
      },
      end: async () => {},
    });
    await recordStatuses(config, [status('main'), status('b-2', { state: 'broken' })], {
      connect: connect as never,
    });
    expect(written).toHaveLength(1);
    expect(written[0]?.url).toBe(config.platform.url);
    expect(written[0]?.rows).toEqual([
      { id: 'main', state: 'streaming', lagSeconds: 0, error: null },
      { id: 'b_2', state: 'disabled', lagSeconds: 0, error: 'broken' },
    ]);
  });
});

describe('standby:status --registry', () => {
  const statusFn = async (p: { name: string }) => status(p.name);

  it('names each database without a standby and exits 1, also when there is no pair at all', async () => {
    const whole = await run(runStatus, ['--registry'], [b], { statusFn });
    expect(whole.code).toBe(0);
    const rows = [b, { id: 'c_1' }, { id: 'd', state: 'retired' }];
    const r = await run(runStatus, ['--registry'], rows, { statusFn });
    expect(r.code).toBe(1);
    expect(r.lines.slice(2)).toEqual([
      'c_1: no standby',
      'd: no standby',
      'standby:status: every pair streams within 60 s; 2 without a standby',
    ]);
    const json = await run(runStatus, ['--registry', '--json'], rows, { statusFn });
    expect(json.code).toBe(1);
    expect(JSON.parse(json.text)).toMatchObject({ healthy: false, unprotected: ['c_1', 'd'] });

    const none = await run(runStatus, ['--region', 'na'], [{ id: 'c', region: 'na' }]);
    expect(none).toMatchObject({ code: 1 });
    expect(none.lines[0]).toBe('c: no standby');
  });
});

describe('standby:watch --registry', () => {
  type Config = Awaited<ReturnType<typeof registryConfig>>;
  type Row = { at: number; pairs: string[] };
  /** The watcher until `endMs` on a clock that only moves when it sleeps, with everything it did. */
  async function watch(
    config: Config,
    endMs: number,
    over: Record<string, unknown> = {},
    statusOf: (name: string) => ReturnType<typeof status> = (n) => status(n),
  ) {
    const stop = new AbortController();
    let now = 0;
    const clock = {
      now: () => now,
      sleep: async (ms: number) => {
        now += ms;
        if (now >= endMs) stop.abort();
      },
    };
    const lines: string[] = [];
    const [records, syncs]: [Row[], Row[]] = [[], []];
    let beats: string[] = [];
    let heartbeats = 0;
    const code = await standbyWatch({ ...config, heartbeatUrl: 'https://beats.example.test/x' }, {
      clock,
      signal: stop.signal,
      log: (l: string) => lines.push(l),
      statusFn: async (p: { name: string }) => statusOf(p.name),
      beatFn: async (pairs: { name: string }[]) => {
        beats = pairs.map((p) => p.name);
        return new Map();
      },
      syncFn: async (p: { name: string }) => {
        const last = syncs.at(-1);
        if (last?.at === now) last.pairs.push(p.name);
        else syncs.push({ at: now, pairs: [p.name] });
        return { partsCreated: [], partsDropped: [], tablesAdded: [], sequencesSet: [] };
      },
      fetch: (async () => {
        heartbeats += 1;
        return new Response('ok');
      }) as typeof fetch,
      recordFn: async (_config: unknown, list: { name: string }[]) => {
        records.push({ at: now, pairs: list.map((s) => s.name) });
      },
      ...over,
    } as never);
    expect(code).toBe(0);
    expect(leaksOf(lines.join('\n'), MARKER)).toEqual([]);
    const events = lines.map((l) => JSON.parse(l));
    const of = (event: string) => events.filter((e) => e.event === event);
    return { events, of, records, syncs, beats, heartbeats };
  }
  const HOUR = 3600_000;

  it('writes the rows of all pairs at each check', async () => {
    const r = await watch(await registryConfig([b]), 180_000);
    expect(r.records).toEqual([
      { at: 60_000, pairs: ['main', 'b'] },
      { at: 120_000, pairs: ['main', 'b'] },
    ]);
    expect(r.heartbeats).toBe(2);
  });

  it('a write that fails is one line; the watch and the heartbeat go on', async () => {
    const recordFn = async () => {
      throw new Error(`cannot write at ${url('migrator', 'b', `${MARKER}-x`)}`);
    };
    const r = await watch(await registryConfig([b]), 180_000, { recordFn });
    expect(r.of('standby.record_failed')).toEqual([
      { event: 'standby.record_failed', error: 'cannot write at ***' },
      { event: 'standby.record_failed', error: 'cannot write at ***' },
    ]);
    expect(r.heartbeats).toBe(2);
    expect(r.of('standby.status').map((e) => e.healthy)).toEqual([true, true]);
  });

  it('withholds the heartbeat while a database has no standby, though every pair streams', async () => {
    const r = await watch(await registryConfig([b, { id: 'c' }]), 120_000);
    expect(r.heartbeats).toBe(0);
    expect(r.of('standby.status')[0]).toMatchObject({
      healthy: false,
      heartbeat: 'withheld',
      unprotected: ['c'],
    });
  });

  it('reads the list again before each hourly sync: a new pair is watched, a lost one dropped', async () => {
    const lists: Rows[] = [
      [b, { id: 'c', state: 'streaming' }],
      [b, { id: 'c', state: 'switched' }],
    ];
    const reloadFn = async () => registryConfig(lists.shift() ?? []);
    const r = await watch(await registryConfig([b]), 2 * HOUR + 120_000, { reloadFn });
    expect(r.syncs).toEqual([
      { at: 0, pairs: ['main', 'b'] },
      { at: HOUR, pairs: ['main', 'b', 'c'] },
      { at: 2 * HOUR, pairs: ['main', 'b'] },
    ]);
    expect(r.records.find((x) => x.at === HOUR + 60_000)?.pairs).toEqual(['main', 'b', 'c']);
    expect(r.beats).toEqual(['main', 'b']);
    // Switched, it protects nothing any more.
    expect(r.of('standby.status').at(-1)).toMatchObject({ healthy: false, unprotected: ['c'] });
  });

  it('keeps the known list when it cannot be read again, and says so', async () => {
    const reloadFn = async () => {
      throw new Error(`no answer from ${url('migrator', 'b', `${MARKER}-x`)}`);
    };
    const r = await watch(await registryConfig([b]), HOUR + 120_000, { reloadFn });
    expect(r.of('standby.registry_failed')).toEqual([
      { event: 'standby.registry_failed', error: 'no answer from ***' },
    ]);
    expect(r.syncs.at(-1)).toEqual({ at: HOUR, pairs: ['main', 'b'] });
    expect(r.of('standby.status').at(-1)).toMatchObject({ healthy: true, heartbeat: 'sent' });
  });

  it('prints through the cleaner of the list in use', async () => {
    const fresh = await registryConfig([b, { id: 'c', state: 'streaming' }]);
    const start = { ...(await registryConfig([b])), clean: (t: string) => t };
    const failing = (name: string) =>
      name === 'c'
        ? status(name, { state: 'unreachable', error: `gone: ${MARKER}-x` })
        : status(name);
    const r = await watch(start, HOUR + 120_000, { reloadFn: async () => fresh }, failing);
    expect(r.of('standby.broken').at(-1)).toMatchObject({ pair: 'c', error: 'gone: ***' });
  });
});

describe('no secret of the registry in what a command prints', () => {
  for (const [name, command] of Object.entries(commands)) {
    it(`${name} against a server that answers with the password`, async () => {
      // `run` looks for the marker in every line; only the registry's credentials hold it.
      const own = needs[name] ?? [];
      const r = await run(command, [...own, '--registry']);
      expect(r.code).toBe(1);
      expect(r.text).toContain('***');
    });
  }

  it('checkStandbyLogins names the role and not the URL', async () => {
    const config = await registryConfig([b], { logins: true });
    const [, pair] = config.pairs;
    if (!pair) throw new Error('no pair b');
    const items = await checkStandbyLogins(pair, config.clean);
    expect(items).toEqual([
      expect.stringMatching(/^b standby erp_client: its credential does not log in \(/),
      expect.stringMatching(/^b standby erp_admin: its credential does not log in \(/),
    ]);
    expect(leaksOf(items.join('\n'), MARKER)).toEqual([]);
  });

  it('checkStandbyLogins logs in with no credential the registry would not take (finding TS7C-merge-2 M2)', async () => {
    let connections = 0;
    const count = () => {
      connections++;
    };
    hostile.on('connection', count);
    try {
      const config = await registryConfig([b], { logins: true });
      const [, pair] = config.pairs;
      if (!pair) throw new Error('no pair b');
      const remote = `postgres://erp_admin:${MARKER}-x@db.example.test:5432/b_2`;
      const logins = [
        { role: 'client', url: `${url('client', 'b_2', `${MARKER}-x`)}?user=erp_migrator` },
        { role: 'admin', url: `${remote}?sslmode=require` },
      ];
      const items = await checkStandbyLogins({ ...pair, logins }, config.clean);
      expect(items).toEqual([
        'b standby erp_client: its credential may have no parameter but sslmode, channel_binding and connect_timeout, each once',
        'b standby erp_admin: its credential must have sslmode=verify-full, because its server is not this machine',
      ]);
      expect(connections).toBe(0);
    } finally {
      hostile.off('connection', count);
    }
  });
});
