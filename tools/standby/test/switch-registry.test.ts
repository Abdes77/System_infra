// The switch-over over the registry without a database (TS7CS09b; tools/standby/switch.mjs and swap.mjs,
// docs/design/part-31.md 2.14): the two options, the stage `registry` in the plan, the state file and a
// resume; which databases a planned switch refuses and a disaster switch leaves out; the hosting of a
// region without a target; and the decision which side a run opened, over databases that only say what
// they are. The configuration is the real one over injected rows; every address refuses a connection.
// On servers: switch-registry.slow.test.ts and switch-region-lost.slow.test.ts.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  credentialAad,
  loadSecretKeys,
  sealSecret,
  standbyCredentialAad,
} from '../../../packages/db/src/seal.ts';
import {
  type CredentialTable,
  StandbyRegistryError,
} from '../../../packages/db/src/standby-registry.ts';
import { registryConfigOf } from '../registry.mjs';
import { DEFAULT_STATE_FILE, kpiRow, reportOf, runSwitch, switchStages } from '../switch.mjs';
import { leaksOf } from './support.ts';

type Env = Record<string, string | undefined>;
type Row = {
  id: string;
  region?: string;
  state?: string;
  missing?: string;
  /** Where its credential of `dispatch` stands, and whether its ring is in this shell. */
  queue?: { tables: string[]; locked?: boolean };
};

const MARKER = `Marker${randomBytes(6).toString('hex')}`;
const KEYS = `k1:${randomBytes(32).toString('base64')}`;
const ring = loadSecretKeys({ DATABASE_SECRET_KEYS: KEYS });
/** Port 1 is the first region, port 2 the second; both refuse every connection. */
const url = (role: string, port: number, db: string) =>
  `postgres://erp_${role}:${MARKER}-x@127.0.0.1:${port}/${db}?connect_timeout=2`;
const both = (port: number, role: string) =>
  `platform=${url(role, port, 'platform')},main=${url(role, port, 'main')}`;

const env = (over: Env = {}): Env => ({
  MIGRATOR_PLATFORM_DATABASE_URL: url('migrator', 1, 'platform'),
  MIGRATOR_TENANT_DATABASE_URL: url('migrator', 1, 'main'),
  STANDBY_URLS: both(2, 'migrator'),
  STANDBY_REPLICATOR_URLS: both(2, 'replicator'),
  STANDBY_SOURCE_URLS: both(1, 'replicator'),
  DATABASE_SECRET_KEYS: KEYS,
  BACKUP_DATABASES: `main=${url('backup', 1, 'main')},b=${url('backup', 1, 'b')}`,
  ...over,
});

const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});
function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'standby-switch-over-'));
  folders.push(dir);
  return dir;
}

// ---------- databases that only say what they are ----------

type Said = { role: string; pair: string | null; changedAt: Date | null };
type Fake = {
  state?: Said;
  /** No server answers. */
  silent?: boolean;
  fenced?: boolean;
  /** Its rows of the registry: sealed URLs by table and role. */
  sealed?: Record<CredentialTable, Record<string, string>>;
  writes?: string[];
};

/** A connector over `fakes`, by `<port>/<database>`; anything else refuses. */
function connector(fakes: Record<string, Fake> = {}) {
  const opened: string[] = [];
  const connect = (address: string) => {
    const u = new URL(address);
    const place = `${u.port}${u.pathname}`;
    opened.push(place);
    const db = fakes[place];
    const answer = async (text: string, params: unknown[] = []): Promise<unknown> => {
      if (!db || db.silent) {
        throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
      }
      if (/^\s*(insert|update|delete)/.test(text)) {
        db.writes?.push(text);
        return Object.assign([], { count: 1 });
      }
      if (text.includes("to_regclass('standby.state')")) return [{ exists: true }];
      if (text.includes('from standby.state')) return db.state ? [db.state] : [];
      if (text.includes('has_database_privilege')) {
        return db.fenced ? [] : [{ rolname: 'erp_client' }];
      }
      if (text.includes('provider_ref::text')) return [{ host: 'local', ref: '{}' }];
      const table = /select role, sealed from platform\.(\w+)/.exec(text)?.[1];
      if (table && params[0] === 'b') {
        const rows = db.sealed?.[table as CredentialTable] ?? {};
        return Object.entries(rows).map(([role, sealed]) => ({ role, sealed }));
      }
      return [];
    };
    const sql = (strings: TemplateStringsArray, ...values: unknown[]) =>
      answer(strings.join('?'), values);
    return Object.assign(sql, {
      unsafe: answer,
      begin: async (work: (tx: unknown) => Promise<unknown>) => work(sql),
      end: async () => {},
    });
  };
  return { opened, connect };
}

/** The sealed credentials of `b`: `registry` and `standby` are the ports of the two sides. */
function sealedOf(registry: number, standby: number): Fake['sealed'] {
  const roles = ['migrator', 'replicator', 'client', 'admin'];
  const seal = (port: number, aad: typeof credentialAad) =>
    Object.fromEntries(roles.map((r) => [r, sealSecret(url(r, port, 'b'), aad('b', r), ring)]));
  return {
    database_credentials: seal(registry, credentialAad),
    standby_credentials: seal(standby, standbyCredentialAad),
  };
}

// ---------- a run ----------

type Pair = { name: string; state?: string | null };
type StageFn = (pair: Pair, ctx: Record<string, unknown>) => Promise<unknown>;
const OPENED = '2026-12-23T10:00:00.000Z';
const RESULTS: Record<string, unknown> = {
  preflight: { dataUpTo: '2026-12-23T09:59:00.000Z', lagSeconds: 0.1, seenAt: OPENED },
  fence: { result: 'fenced', ended: 1 },
  'final-beat': { seq: '7', dataUpTo: '2026-12-23T09:59:30.000Z', arrivedAfterSeconds: 0.1 },
  detach: { result: 'detached' },
  sequences: { owned: 1, unowned: 0, margin: 1000 },
  open: { result: 'opened', side: 'standby', openedAt: OPENED },
  registry: { result: 'swapped' },
};
/** Recording stage functions; `over` replaces a stage, `null` keeps the real one. */
function stages(over: Record<string, StageFn | null> = {}) {
  const calls: string[] = [];
  const stageFns: Record<string, StageFn> = {};
  for (const id of Object.keys(RESULTS)) {
    if (over[id] === null) continue;
    stageFns[id] = async (pair, ctx) => {
      calls.push(`${id}:${pair.name}`);
      return over[id] ? over[id](pair, ctx) : RESULTS[id];
    };
  }
  return { calls, stageFns };
}

type Options = {
  rows?: Row[];
  env?: Env;
  cwd?: string;
  root?: string;
  stageFns?: Record<string, StageFn>;
  stopAfter?: string;
  targets?: unknown[];
  hosting?: Record<string, unknown>;
  fakes?: Record<string, Fake>;
  /** The side of the platform's pair that is the primary now. */
  side?: 'primary' | 'standby';
};
const b: Row = { id: 'b', state: 'streaming' };

async function run(argv: string[], options: Options = {}) {
  const { rows = [b], side = 'primary' } = options;
  const using = options.env ?? env();
  const lines: string[] = [];
  const asked: Record<string, unknown>[] = [];
  const load = async (e: Env, selection: Record<string, unknown>) => {
    asked.push(selection);
    const config = await registryConfigOf(
      e,
      {
        databases: rows.map(({ id, region = 'eu' }) => ({
          id,
          kind: 'shared',
          region,
          state: 'active',
        })),
        standbys: rows.flatMap(({ id, state }) => (state ? [{ id, state }] : [])),
        open: async (id, table, roles = ['migrator', 'replicator']) => {
          const row = rows.find((r) => r.id === id);
          const lacks = row?.missing;
          const port = table === 'database_credentials' ? 1 : 2;
          const queue = row?.queue?.tables.includes(table) ?? false;
          if (queue && row?.queue?.locked && roles.includes('dispatch')) {
            throw new StandbyRegistryError('DATABASE_DISPATCH_SECRET_KEYS is not set');
          }
          return new Map(
            roles
              .filter((role) => `${table} ${role}` !== lacks)
              .filter((role) => role !== 'backup' && (role !== 'dispatch' || queue))
              .map((role) => [role, url(role, port, id)]),
          );
        },
      },
      selection,
    );
    const platform = {
      name: 'platform',
      side,
      url: url('migrator', side === 'primary' ? 1 : 2, 'platform'),
      warning: null,
    };
    return { ...config, platform };
  };
  const { connect, opened } = connector(options.fakes);
  const cwd = options.cwd ?? folder();
  const code = await runSwitch({
    argv,
    env: using,
    cwd,
    root: options.root ?? folder(),
    stageFns: options.stageFns ?? stages().stageFns,
    stopAfter: options.stopAfter,
    targets: options.targets,
    hosting: options.hosting,
    connect,
    load,
    log: (l: string) => lines.push(l),
  });
  const text = lines.join('\n');
  const file = join(cwd, DEFAULT_STATE_FILE);
  const stateText = existsSync(file) ? readFileSync(file, 'utf8') : '';
  // No URL, password or key in any line or in the state file.
  for (const secret of [MARKER, KEYS.slice(3)]) {
    expect(leaksOf(`${text}\n${stateText}`, secret)).toEqual([]);
  }
  return { code, lines, text, asked, opened, cwd, stateText };
}
type State = {
  names: string[];
  registry?: boolean;
  region?: string;
  registered?: string[];
  lost?: { databaseId: string; reason: string; switched?: boolean }[];
  clearedVariables?: Record<string, string[]>;
  stages: { id: string; status?: string; result: Record<string, unknown> }[];
};
const stateOf = (r: { stateText: string }) => JSON.parse(r.stateText) as State;

const ALL = ['--confirm', 'platform,main,b'];
const saysAll = (role: string, changedAt: Date): Record<string, Fake> =>
  Object.fromEntries(
    ['platform', 'main', 'b'].map((p) => [`2/${p}`, { state: { role, pair: p, changedAt } }]),
  );
/** The standbys as the run of the state file opened them; the first region is gone. */
const openedSides = saysAll('primary', new Date(OPENED));
/** The standbys as its preflight saw them. */
const standbys = saysAll('standby', new Date(0));

describe('the options', () => {
  it('without them the stages and the state file are those of the environment', async () => {
    const r = await run(['--planned', '--confirm', 'platform,main']);
    expect(r.code, r.text).toBe(0);
    expect(r.asked).toEqual([]);
    expect(r.text).not.toContain('registry');
    const state = stateOf(r);
    expect(state.stages.map((s) => s.id)).toEqual(switchStages('planned'));
    expect(Object.keys(state).sort()).toEqual(
      ['dataUpTo', 'finishedAt', 'kind', 'mode', 'names', 'stages', 'startedAt', 'version'].sort(),
    );
  });

  it('--region switches the pairs of the region, with the stage registry between open and hosting', async () => {
    const s = stages();
    const r = await run(['--planned', '--region', 'eu', ...ALL], { stageFns: s.stageFns });
    expect(r.code, r.text).toBe(0);
    expect(r.asked[0]).toMatchObject({ region: 'eu', disaster: false, purpose: 'use' });
    expect(r.text).toContain('7. registry: each registered pair');
    const ids = stateOf(r).stages.map((x) => x.id);
    expect(ids.slice(5, 8)).toEqual(['open', 'registry', 'hosting']);
    expect(stateOf(r)).toMatchObject({
      registry: true,
      region: 'eu',
      registered: ['b'],
      lost: [],
      names: ['platform', 'main', 'b'],
    });
    expect(s.calls.slice(-3)).toEqual(['registry:platform', 'registry:main', 'registry:b']);
  });

  it('--registry alone takes every region, and the stage counts to the pause', async () => {
    const rows = [b, { id: 'n', region: 'ca', state: 'streaming' }];
    const r = await run(['--planned', '--registry', '--confirm', 'platform,main,b,n'], { rows });
    expect(r.code, r.text).toBe(0);
    expect(stateOf(r)).not.toHaveProperty('region');
    expect(r.text).toContain('registry (every region): platform, main, b, n swapped');
    const at = (id: string, ms: number) => ({ id, ms, result: {} });
    const state = { mode: 'planned', names: ['b'], dataUpTo: {}, registry: true, lost: [] };
    const report = reportOf({ ...state, stages: [at('open', 1000), at('registry', 2000)] });
    expect(report.pauseSeconds).toBe(3);
  });

  it('a resume with other options than the state file records is refused', async () => {
    const cwd = folder();
    const first = await run(['--planned', '--region', 'eu', ...ALL], { cwd, stopAfter: 'fence' });
    expect(first.code).toBe(0);
    for (const other of [[], ['--registry'], ['--region', 'na']]) {
      const s = stages();
      const r = await run(['--planned', '--resume', ...other, ...ALL], {
        cwd,
        stageFns: s.stageFns,
      });
      expect(r.code).toBe(1);
      expect(r.text).toContain('records a switch with --region eu; resume it the same way');
      expect(s.calls).toEqual([]);
    }
    const plain = folder();
    await run(['--planned', '--confirm', 'platform,main'], { cwd: plain, stopAfter: 'fence' });
    const r = await run(['--planned', '--resume', '--registry', ...ALL], { cwd: plain });
    expect(r.text).toContain('records a switch without --registry and --region');
  });
});

describe('a resume over the registry', () => {
  for (const stop of switchStages('planned', { registry: true }).slice(0, -1)) {
    it(`goes on after ${stop}, every later stage once`, async () => {
      const cwd = folder();
      const argv = ['--planned', '--region', 'eu'];
      const first = await run([...argv, ...ALL], { cwd, stopAfter: stop });
      expect(first.code, first.text).toBe(0);
      // Once the stage `registry` is through, the row of `b` says so.
      const before = ['preflight', 'fence', 'final-beat', 'detach', 'sequences', 'open'];
      const rows = [{ id: 'b', state: before.includes(stop) ? 'streaming' : 'switched' }];
      const s = stages();
      const r = await run([...argv, '--resume', ...ALL], {
        cwd,
        stageFns: s.stageFns,
        rows,
        fakes: before.includes(stop) && stop !== 'open' ? standbys : openedSides,
      });
      expect(r.code, r.text).toBe(0);
      expect(r.asked[0]).toMatchObject({ purpose: 'rebuild', disaster: stop !== 'preflight' });
      const ids = switchStages('planned', { registry: true });
      expect(stateOf(r).stages.map((x) => x.id)).toEqual(ids);
      const left = ids.slice(ids.indexOf(stop) + 1).filter((id) => id in RESULTS);
      expect(s.calls).toEqual(
        left.flatMap((id) => ['platform', 'main', 'b'].map((name) => `${id}:${name}`)),
      );
    });
  }

  it('loads a switched pair after the opening only: before it another switch has moved it', async () => {
    const rows = [{ id: 'b', state: 'switched' }];
    for (const [stop, code] of [
      ['sequences', 1],
      ['open', 0],
      ['registry', 0],
    ] as const) {
      const cwd = folder();
      await run(['--planned', '--region', 'eu', ...ALL], { cwd, stopAfter: stop });
      const s = stages();
      const r = await run(['--planned', '--region', 'eu', '--resume', ...ALL], {
        cwd,
        rows,
        stageFns: s.stageFns,
        fakes: openedSides,
      });
      expect(r.code, r.text).toBe(code);
      if (code === 1) {
        expect(r.text).toContain('another switch has moved "b" since this one stopped');
        expect(s.calls).toEqual([]);
      }
    }
  });

  it('after the opening the databases say which side is new, not the variables', async () => {
    const root = folder();
    writeFileSync(join(root, 'package.json'), '{"scripts":{"jobs:rebuild":"x"}}');
    const cwd = folder();
    const argv = ['--disaster', '--region', 'eu'];
    await run([...argv, ...ALL], { cwd, stopAfter: 'registry' });
    // The old side is back, open and says primary, while the new one does not answer.
    const old: Said = { role: 'primary', pair: 'platform', changedAt: new Date(0) };
    const silent = await run([...argv, '--resume', ...ALL], {
      cwd,
      fakes: { '1/platform': { state: old } },
    });
    expect(silent.code).toBe(1);
    expect(silent.text).toContain('that this switch opened does not answer as its primary');
    expect(stateOf(silent).stages.at(-1)?.id).toBe('registry');

    // The variables were changed meanwhile: their primaries are the new ones.
    const seen: Env[] = [];
    const swapped = env({
      MIGRATOR_PLATFORM_DATABASE_URL: url('migrator', 2, 'platform'),
      MIGRATOR_TENANT_DATABASE_URL: url('migrator', 2, 'main'),
      STANDBY_URLS: both(1, 'migrator'),
      STANDBY_REPLICATOR_URLS: both(1, 'replicator'),
      STANDBY_SOURCE_URLS: both(2, 'replicator'),
    });
    const r = await run([...argv, '--resume', ...ALL], {
      cwd,
      root,
      env: swapped,
      fakes: openedSides,
      hosting: {
        run: async (_c: string, _a: string[], o: { env: Env }) => {
          seen.push(o.env);
          return 0;
        },
      },
    });
    expect(r.code, r.text).toBe(0);
    expect(seen[0]?.MIGRATOR_PLATFORM_DATABASE_URL).toBe(url('migrator', 2, 'platform'));
    expect(seen[0]?.MIGRATOR_TENANT_DATABASE_URL).toBe(url('migrator', 2, 'main'));
  });

  it('asks each pair of the environment: variables changed for main alone still give the new sides', async () => {
    const root = folder();
    writeFileSync(join(root, 'package.json'), '{"scripts":{"feed:reset":"x"}}');
    const cwd = folder();
    const argv = ['--disaster', '--region', 'eu'];
    await run([...argv, ...ALL], { cwd, stopAfter: 'registry' });
    const sides = (platform: number, main: number, role: string) =>
      `platform=${url(role, platform, 'platform')},main=${url(role, main, 'main')}`;
    const seen: Env[] = [];
    const half = {
      cwd,
      root,
      env: env({
        MIGRATOR_TENANT_DATABASE_URL: url('migrator', 2, 'main'),
        STANDBY_URLS: sides(2, 1, 'migrator'),
        STANDBY_REPLICATOR_URLS: sides(2, 1, 'replicator'),
        STANDBY_SOURCE_URLS: sides(1, 2, 'replicator'),
      }),
      hosting: {
        run: async (_c: string, _a: string[], o: { env: Env }) => {
          seen.push(o.env);
          return 0;
        },
      },
    };
    // The opened side of `main` must answer too.
    const silent = await run([...argv, '--resume', ...ALL], {
      ...half,
      fakes: { ...openedSides, '2/main': { silent: true } },
    });
    expect(silent.code).toBe(1);
    expect(silent.text).toContain('the side of "main" that this switch opened does not answer');
    expect(seen).toEqual([]);

    const r = await run([...argv, '--resume', ...ALL], { ...half, fakes: openedSides });
    expect(r.code, r.text).toBe(0);
    expect(seen[0]?.MIGRATOR_PLATFORM_DATABASE_URL).toBe(url('migrator', 2, 'platform'));
    expect(seen[0]?.MIGRATOR_TENANT_DATABASE_URL).toBe(url('migrator', 2, 'main'));
  });

  it('an old state file, resumed after another switch and its way back: nothing is touched', async () => {
    const later = new Date(Date.parse(OPENED) + 3_600_000);
    const changed: [string, Said | undefined][] = [
      // The old side of this switch was rebuilt as the standby: the other side is live.
      ['says standby of "b" since', { role: 'standby', pair: 'b', changedAt: later }],
      ['says primary of "b" since', { role: 'primary', pair: 'b', changedAt: new Date(0) }],
      ['says standby of "other" since', { role: 'standby', pair: 'other', changedAt: new Date(0) }],
      ['does not answer', undefined],
    ];
    for (const stop of ['preflight', 'fence', 'detach', 'sequences']) {
      for (const [why, state] of changed) {
        const cwd = folder();
        const argv = ['--disaster', '--region', 'eu'];
        await run([...argv, ...ALL], { cwd, stopAfter: stop });
        const s = stages();
        const r = await run([...argv, '--resume', ...ALL], {
          cwd,
          stageFns: s.stageFns,
          fakes: { ...standbys, '2/b': state ? { state } : { silent: true } },
        });
        expect(r.code, `${stop}: ${why}`).toBe(1);
        expect(r.text).toContain('the standby of "b" is not known to be the one this switch began');
        expect(r.text).toContain(why);
        expect(s.calls).toEqual([]);
        expect(stateOf(r).stages.at(-1)?.id).toBe(stop);
      }
    }
  });

  it('refuses a pair that does not load now, or that the environment names now', async () => {
    const cwd = folder();
    await run(['--disaster', '--region', 'eu', ...ALL], { cwd, stopAfter: 'fence' });
    const argv = ['--disaster', '--region', 'eu', '--resume', ...ALL];
    const broken = [{ ...b, missing: 'standby_credentials migrator' }];
    const r = await run(argv, { cwd, rows: broken });
    expect(r.code).toBe(1);
    expect(r.text).toContain(
      'the pair "b" of this switch cannot be loaded (the standby credential of b for role migrator is missing)',
    );
    const add = (name: string, port: number, role: string) =>
      `${env()[name]},b=${url(role, port, 'b')}`;
    const named = env({
      MIGRATOR_TENANT_DATABASE_URL_B: url('migrator', 1, 'b'),
      STANDBY_URLS: add('STANDBY_URLS', 2, 'migrator'),
      STANDBY_REPLICATOR_URLS: add('STANDBY_REPLICATOR_URLS', 2, 'replicator'),
    });
    const changed = await run(argv, { cwd, env: named });
    expect(changed.code).toBe(1);
    expect(changed.text).toContain('comes from the environment now, and did not');
  });
});

describe('one bad database', () => {
  const failing = (name: string, message: string) =>
    stages({
      preflight: async (pair) => {
        if (pair.name === name) throw new Error(message);
        return RESULTS.preflight;
      },
    });
  const cases: [string, Row, string | null, RegExp][] = [
    [
      'a missing credential',
      { id: 'c', state: 'streaming', missing: 'standby_credentials replicator' },
      null,
      /the standby credential of c for role replicator is missing/,
    ],
    ['a switched standby', { id: 'c', state: 'switched' }, null, /old side of an earlier switch/],
    ['no standby at all', { id: 'c' }, null, /it has no standby/],
    [
      'an unfinished first copy',
      { id: 'c', state: 'copying' },
      'the first copy of "c" has not finished (3 of 9 tables)',
      /first copy of "c" has not finished/,
    ],
    [
      'an unreachable standby',
      { id: 'c', state: 'streaming' },
      'connect ECONNREFUSED',
      /ECONNREFUSED/,
    ],
  ];
  for (const [label, c, message, why] of cases) {
    it(`${label}: a planned switch refuses, a disaster switch leaves it out and names it`, async () => {
      const rows = [b, c];
      const s = message === null ? stages() : failing('c', message);
      const confirm = ['--confirm', 'platform,main,b'];
      const planned = await run(['--planned', '--region', 'eu', '--confirm', 'platform,main,b,c'], {
        rows,
        stageFns: s.stageFns,
      });
      expect(planned.code).toBe(1);
      expect(planned.text).toMatch(why);
      expect(planned.stateText).toBe('');
      expect(s.calls.every((x) => x.startsWith('preflight:'))).toBe(true);

      const t = message === null ? stages() : failing('c', message);
      const plan = await run(['--disaster', '--region', 'eu'], { rows, stageFns: t.stageFns });
      expect(plan.text).toMatch(why);
      expect(plan.lines.at(-1)).toContain('run again with --confirm platform,main,b to switch');
      const u = message === null ? stages() : failing('c', message);
      const r = await run(['--disaster', '--region', 'eu', ...confirm], {
        rows,
        stageFns: u.stageFns,
      });
      expect(r.code, r.text).toBe(0);
      expect(stateOf(r).names).toEqual(['platform', 'main', 'b']);
      expect(stateOf(r).lost).toMatchObject([
        { databaseId: 'c', reason: expect.stringMatching(why) },
      ]);
      const report = r.lines.slice(r.lines.findIndex((l) => l.includes('switch report:')));
      expect(report.join('\n')).toMatch(why);
      // Each pair is looked at once, before the plan, and `c` is not touched afterwards.
      expect(u.calls.filter((x) => x === 'preflight:b')).toHaveLength(1);
      expect(u.calls.filter((x) => x.endsWith(':c') && !x.startsWith('preflight'))).toEqual([]);
    });
  }

  it("the platform's pair is fatal, in a disaster too", async () => {
    const s = failing('platform', 'the standby holds no copy');
    const r = await run(['--disaster', '--region', 'eu', ...ALL], { stageFns: s.stageFns });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(
      /the pair of the platform database, "platform", cannot be switched.*holds no copy; nothing was changed/,
    );
    expect(r.stateText).toBe('');
    expect(s.calls.every((x) => x.startsWith('preflight:'))).toBe(true);
  });

  it('--names picks among them, and nothing left to switch is a refusal', async () => {
    const rows = [b, { id: 'c_1' }];
    const one = await run(
      ['--planned', '--registry', '--names', 'platform,b', '--confirm', 'b,platform'],
      { rows },
    );
    expect(one.code, one.text).toBe(0);
    expect(stateOf(one).names).toEqual(['platform', 'b']);
    const none = await run(['--disaster', '--registry', '--names', 'c-1'], { rows });
    expect(none.code).toBe(1);
    expect(none.text).toContain('no database can be switched: c_1 (it has no standby)');
    const wrong = await run(['--disaster', '--registry', '--names', `b,${MARKER}`], { rows });
    expect(wrong.code).toBe(1);
    expect(wrong.text).toContain('--names holds a name that is not a pair');
  });

  it('the after-commands leave out the lost databases, not one that was switched before', async () => {
    const root = folder();
    writeFileSync(join(root, 'package.json'), '{"scripts":{"jobs:rebuild":"x"}}');
    const seen: Env[] = [];
    const runCommand = async (_c: string, _a: string[], o: { env: Env }) => {
      seen.push(o.env);
      return 0;
    };
    const rows = [b, { id: 'c' }, { id: 'd', state: 'switched' }];
    const r = await run(['--disaster', '--region', 'eu', ...ALL], {
      rows,
      root,
      hosting: { run: runCommand },
    });
    expect(r.code, r.text).toBe(0);
    // The pointers of the tenants' jobs, then those of the staff jobs.
    expect(seen.map((e) => e.STANDBY_LOST_DATABASES)).toEqual(['c', 'c']);
    expect(r.text).toContain('left out: d: its standby is the old side of an earlier switch');
    // The migrator's variables: the environment's pairs on their new side, none of a registered one.
    expect(seen[0]?.MIGRATOR_PLATFORM_DATABASE_URL).toBe(url('migrator', 2, 'platform'));
    expect(seen[0]?.MIGRATOR_TENANT_DATABASE_URL).toBe(url('migrator', 2, 'main'));
    expect(Object.keys(seen[0] ?? {}).filter((k) => /DATABASE_URL_B$/.test(k))).toEqual([]);
  });
});

describe('what a swap costs is in the plan before --confirm (findings TS7C-merge-2 M3 and M6)', () => {
  const GATE =
    /^ {2}the gate of b ends with the swap: .*pnpm db:databases set --id b --state active/m;
  const NO_JOBS = /^ {2}no jobs run for b after the switch.*set-credential --id b --role dispatch/m;
  const BOTH = ['database_credentials', 'standby_credentials'];
  const withQueue = (queue: Row['queue']) => [{ ...b, queue } as Row];

  it('a disaster without the ring: which sealed credentials are deleted, and the gate with its command', async () => {
    const s = stages();
    const rows = withQueue({ tables: BOTH, locked: true });
    const argv = ['--disaster', '--region', 'eu'];
    const plan = await run(argv, { rows, stageFns: s.stageFns });
    expect(plan.code).toBe(1);
    expect(plan.text).toContain('nothing was changed; run again with --confirm platform,main,b');
    for (const which of ['', 'standby ']) {
      expect(plan.text).toContain(
        `deleted for good at the swap: the sealed ${which}dispatch credential of b, which cannot be had back (DATABASE_DISPATCH_SECRET_KEYS is not set)`,
      );
    }
    expect(plan.text).toMatch(NO_JOBS);
    expect(plan.text).toMatch(GATE);
    expect(s.calls).toEqual(['preflight:platform', 'preflight:main', 'preflight:b']);

    // A resume before the swap says it again, one after it does not.
    for (const [stop, again] of [
      ['open', true],
      ['registry', false],
    ] as const) {
      const cwd = folder();
      await run([...argv, ...ALL], { rows, cwd, stopAfter: stop });
      const resumed = await run([...argv, '--resume'], { rows, cwd, fakes: openedSides });
      expect(/deleted for good/.test(resumed.text), resumed.text).toBe(again);
      expect(GATE.test(resumed.text)).toBe(again);
    }
  });

  it('a standby without the dispatch credential the registry has: a disaster says it and goes on, a planned switch is told by its preflight', async () => {
    const rows = withQueue({ tables: ['database_credentials'] });
    const r = await run(['--disaster', '--region', 'eu', ...ALL], { rows });
    expect(r.code, r.text).toBe(0);
    expect(r.text).toMatch(
      /no jobs run for b after the switch, because its standby has no dispatch/,
    );
    expect(r.text).not.toContain('deleted for good');
    const logins: unknown[] = [];
    const s = stages({
      preflight: async (pair, ctx) => {
        if (pair.name === 'b') logins.push(...((pair as { logins?: unknown[] }).logins ?? []));
        return ctx && RESULTS.preflight;
      },
    });
    await run(['--planned', '--region', 'eu', ...ALL], { rows, stageFns: s.stageFns });
    expect(logins).toContainEqual({
      role: 'dispatch',
      problem: expect.stringContaining('its credential is missing'),
    });
  });

  it('with everything there the plan names the gate alone, a planned one too', async () => {
    for (const mode of ['--disaster', '--planned']) {
      const r = await run([mode, '--region', 'eu'], { rows: withQueue({ tables: BOTH }) });
      expect(r.text).toMatch(GATE);
      expect(r.text).not.toMatch(/deleted for good|no jobs run/);
    }
  });
});

describe('the hosting of a region', () => {
  const na: Row = { id: 'n', region: 'na', state: 'streaming' };
  const target = {
    name: 'client',
    driver: 'manual',
    region: 'eu',
    variables: ['PLATFORM_DATABASE_URL'],
    copyVariables: ['REPORTING_TENANT_DATABASE_URL', 'REPORTING_TENANT_DATABASE_URL_*'],
  };
  const values = (over: Env = {}) =>
    env({ SWITCH_CLIENT_PLATFORM_DATABASE_URL: url('client', 2, 'platform'), ...over });
  const live = { '1/platform': { state: { role: 'primary', pair: 'platform', changedAt: null } } };

  it('without a target: the environment stays, the after-commands run, the variables to unset are named', async () => {
    const root = folder();
    writeFileSync(join(root, 'package.json'), '{"scripts":{"jobs:rebuild":"x"}}');
    const seen: Env[] = [];
    const s = stages();
    const r = await run(['--planned', '--region', 'na', '--confirm', 'n'], {
      rows: [b, na],
      root,
      env: values(),
      targets: [target],
      stageFns: s.stageFns,
      fakes: live,
      hosting: {
        run: async (_c: string, _a: string[], o: { env: Env }) => {
          seen.push(o.env);
          return 0;
        },
      },
    });
    expect(r.code, r.text).toBe(0);
    expect(s.calls.every((x) => x.endsWith(':n'))).toBe(true);
    const status = Object.fromEntries(stateOf(r).stages.map((x) => [x.id, x.status]));
    expect(status).toMatchObject({ hosting: 'skipped', after: undefined, health: 'skipped' });
    expect(seen[0]?.MIGRATOR_PLATFORM_DATABASE_URL).toBe(url('migrator', 1, 'platform'));
    expect(r.lines.slice(-20).join('\n')).toMatch(
      /no hosting target in region na could be changed: unset REPORTING_TENANT_DATABASE_URL_N by hand/,
    );
  });

  // The merge of TS7B and TS7C: the project of North America holds the platform database's address,
  // which moves with the region `eu`, and nothing of a switch of its own region.
  it('the project of another region goes with the platform database, whichever region is switched', async () => {
    const other = {
      name: 'client-na',
      driver: 'manual',
      project: 'VERCEL_CLIENT_NA_PROJECT_ID',
      region: 'na',
      hostingRegion: 'iad1',
      optional: true,
      variables: ['PLATFORM_DATABASE_URL'],
    };
    const moved = async (region: string, more: Env, rows: Row[], confirm: string[]) =>
      run(['--disaster', '--region', region, ...confirm], {
        rows,
        env: values(more),
        targets: [target, other],
        stageFns: stages().stageFns,
        fakes: live,
      });
    const project = { VERCEL_CLIENT_NA_PROJECT_ID: 'prj_na' };
    // With the platform's pair: its new address is asked for before anything is changed, then given.
    const eu = ['--confirm', 'platform,main,b'];
    const missing = await moved('eu', project, [b], eu);
    expect(missing.code).toBe(1);
    expect(missing.text).toContain('not set: SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL; nothing');
    const given = {
      ...project,
      SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL: url('client', 2, 'platform'),
    };
    const both = await moved('eu', given, [b], eu);
    expect(both.text).toContain('waiting for the operator after hosting');
    expect(both.text).toContain('hosting client-na (manual)');
    const without = await moved('eu', {}, [b], eu);
    expect(without.text).toContain(
      'hosting client-na: left out of this switch, VERCEL_CLIENT_NA_PROJECT_ID is not set',
    );
    // A switch of its own region leaves the platform where it is: nothing is asked and nothing said.
    const own = await moved('na', project, [na], ['--confirm', 'n']);
    expect(own.code, own.text).toBe(0);
    expect(own.text).not.toContain('client-na');
  });

  it('refuses before anything opens when the platform database is a copy, or fenced', async () => {
    for (const [fake, why] of [
      [{ state: { role: 'standby', pair: 'platform', changedAt: null } }, /is a standby; its own/],
      [{ ...live['1/platform'], fenced: true }, /is fenced: a switch of it is under way/],
    ] as const) {
      const s = stages();
      const r = await run(['--disaster', '--region', 'na', '--confirm', 'n'], {
        rows: [na],
        stageFns: s.stageFns,
        fakes: { '1/platform': fake },
      });
      expect(r.code).toBe(1);
      expect(r.text).toMatch(why);
      expect(s.calls).toEqual([]);
    }
  });

  it('clears the reporting copy of a registered database, not of a lost one, and a resume clears it still', async () => {
    const cwd = folder();
    const rows = [b, { id: 'c' }];
    const first = await run(['--disaster', '--region', 'eu', ...ALL], {
      cwd,
      rows,
      env: values(),
      targets: [target],
    });
    expect(first.code).toBe(1);
    expect(first.text).toContain('waiting for the operator after hosting');
    const cleared = ['REPORTING_TENANT_DATABASE_URL', 'REPORTING_TENANT_DATABASE_URL_B'];
    expect(stateOf(first).clearedVariables).toEqual({ client: cleared });
    expect(first.text).not.toContain('REPORTING_TENANT_DATABASE_URL_C');

    const root = folder();
    writeFileSync(join(root, 'package.json'), '{"scripts":{"jobs:rebuild":"x"}}');
    const seen: Env[] = [];
    const later = values({
      SWITCH_CLIENT_REPORTING_TENANT_DATABASE_URL_B: url('client', 1, 'b'),
      REPORTING_TENANT_DATABASE_URL_B: url('client', 1, 'b'),
    });
    const r = await run(['--disaster', '--region', 'eu', '--resume', ...ALL], {
      cwd,
      root,
      rows: [{ id: 'b', state: 'switched' }, { id: 'c' }],
      fakes: openedSides,
      env: later,
      targets: [target],
      hosting: {
        run: async (_c: string, _a: string[], o: { env: Env }) => {
          seen.push(o.env);
          return 0;
        },
      },
    });
    expect(r.code, r.text).toBe(0);
    expect(seen[0]?.REPORTING_TENANT_DATABASE_URL_B).toBe('');
    expect(seen[0]?.CLIENT_REPORTING_TENANT_DATABASE_URL_B).toBe('');
  });
});

describe('which side a run opened', () => {
  const at = (minutes: number) => new Date(Date.parse(OPENED) + minutes * 60_000);
  const says = (role: string, minutes: number, pair = 'b'): Said => ({
    role,
    pair,
    changedAt: at(minutes),
  });
  const platform = says('primary', -100, 'platform');

  /** The real stage `registry` of `n` region's pair `b`, on a platform database that is not switched. */
  async function stage(registry: number, a: Fake, opened: Fake, over: Fake = {}) {
    const fakes: Record<string, Fake> = {
      '1/platform': {
        state: platform,
        sealed: sealedOf(registry, 3 - registry),
        writes: [],
        ...over,
      },
      '1/b': a,
      '2/b': opened,
    };
    const rows = [{ ...b, region: 'na' }];
    const r = await run(['--disaster', '--region', 'na', '--confirm', 'b'], {
      rows,
      fakes,
      stageFns: stages({ registry: null }).stageFns,
      stopAfter: 'registry',
    });
    const last = stateOf(r).stages.at(-1);
    return { ...r, last, writes: fakes['1/platform']?.writes };
  }

  it('the opened side is silent while the old one says primary (a failed fence): nothing is written', async () => {
    const r = await stage(1, { state: says('primary', -60) }, { silent: true });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(
      /stopped at registry of "b": the side of "b" that this switch opened does not answer as its primary: .*says primary of "b".*does not answer \(connect ECONNREFUSED\); the registry was not changed/,
    );
    expect(r.last?.id).toBe('open');
    expect(r.writes).toEqual([]);
  });

  it('the opened side says anything else, or was opened by another run: nothing is written', async () => {
    for (const opened of [
      says('standby', 0),
      says('primary', 0, 'other'),
      says('primary', 5),
      { role: 'none', pair: null, changedAt: null },
    ]) {
      const r = await stage(1, { silent: true }, { state: opened });
      expect(r.code, JSON.stringify(opened)).toBe(1);
      expect(r.text).toContain('that this switch opened does not answer as its primary');
      expect(r.writes).toEqual([]);
    }
  });

  it('two primaries, the other one later, or an other side of no pair: nothing is written', async () => {
    for (const left of [says('primary', 5), says('primary', -5, 'other'), says('none', -5)]) {
      const r = await stage(1, { state: left }, { state: says('primary', 0) });
      expect(r.code, JSON.stringify(left)).toBe(1);
      expect(r.text).toContain('the other side of "b" is not the one this switch left');
      expect(r.writes).toEqual([]);
    }
  });

  it('the registry reaches the opened side already: unchanged, also with the old side gone', async () => {
    for (const left of [{ silent: true }, { state: says('standby', 1) }]) {
      const r = await stage(2, left, { state: says('primary', 0) });
      expect(r.code, r.text).toBe(0);
      expect(r.last).toMatchObject({
        id: 'registry',
        result: { b: { result: 'unchanged', backup: true } },
      });
      expect(r.writes).toEqual([]);
    }
  });

  it('a credential that is not proven to reach the database of its id: nothing is written', async () => {
    // The opened side holds no id of its own.
    const r = await stage(1, { silent: true }, { state: says('primary', 0) });
    expect(r.code).toBe(1);
    expect(r.text).toContain(
      'the standby credential of b for role migrator reaches a database that holds no id of its own',
    );
    expect(r.writes).toEqual([]);
  });
});

describe('the report and the KPI row', () => {
  const state = {
    mode: 'disaster',
    registry: true,
    region: 'eu',
    names: ['main', 'b'],
    registered: ['b'],
    lost: [
      { databaseId: 'c', reason: 'it has no standby' },
      { databaseId: 'd', reason: 'its standby is the old side', switched: true },
    ],
    dataUpTo: { main: OPENED, b: OPENED },
    stages: [
      { id: 'fence', ms: 1000, result: { main: RESULTS.fence, b: RESULTS.fence } },
      { id: 'open', ms: 1000, result: { main: RESULTS.open, b: RESULTS.open } },
      {
        id: 'registry',
        ms: 1500,
        result: {
          main: { result: 'recorded', backup: true },
          b: { result: 'swapped', missing: ['dispatch', 'backup'], backup: true },
        },
      },
    ],
  };

  it('name the region, the swapped and the lost databases, the seconds and what b lacks now', () => {
    const report = reportOf(state);
    const text = report.lines.join('\n');
    expect(text).toContain('registry (region eu): b swapped in 1.5 s');
    expect(text).toContain('lost: c is not switched and stays on its old side: it has no standby');
    expect(text).toContain('left out: d: ');
    expect(text).toContain('no jobs run for b');
    expect(text).toContain('b has no nightly copy now');
    expect(text).toMatch(
      /the gate of b ends with the swap: .*pnpm db:databases set --id b --state/,
    );
    expect(text).toContain(
      'BACKUP_DATABASES still names the old side of main, b: change it, or the nightly copy goes on copying a closed database',
    );
    // The registry's pairs are turned round already, the environment's are not.
    expect(text).toContain('pnpm standby:cleanup --registry --old-primary b once it is back.');
    expect(text).toContain(
      'pnpm standby:cleanup --old-primary main once it is back, before the variables are swapped.',
    );
    expect(kpiRow(state, report, '2026-12-23', 'TS7CS09b')).toMatch(
      /^\| 2026-12-23 \| TS7CS09b \| KSB2 \| .*region eu: b swapped in 1\.5 s, lost c; every old primary fenced \|$/,
    );
  });
});
