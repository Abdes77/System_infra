// The switch-over without a database (tools/standby/switch.mjs, docs/design/part-31.md 2.7): every
// stage function and the connector are injected, every URL points at a refused address, so nothing
// is reachable. Without --confirm (or with other names) the plan is printed and no connection is
// opened; --dry-run runs only the read-only preflight; --log writes one KSB2 or KSB3 row; the rules
// of the state file and --resume. The cases do not assert the full list of stages, since the
// hosting stages (TS7AS07) come between `open` and `report`.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { pairProblem, pairStates } from '../../db/ops-reach.mjs';
import {
  DEFAULT_STATE_FILE,
  kpiRow,
  nextSequenceValue,
  readState,
  reportOf,
  runSwitch,
  STAGE_FNS,
  stagesFor,
} from '../switch.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const url = (role: string, port: number, db: string) =>
  `postgres://${role}:pw-local@127.0.0.1:${port}/${db}?connect_timeout=2`;

/** Two pairs, `platform` and `main`, every address refused. */
function env(overrides: Record<string, string | undefined> = {}) {
  return {
    MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp_platform'),
    MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 1, 'erp_tenant'),
    STANDBY_URLS: `platform=${url('erp_migrator', 2, 'sp')},main=${url('erp_migrator', 2, 'st')}`,
    STANDBY_REPLICATOR_URLS: `platform=${url('erp_replicator', 2, 'sp')},main=${url('erp_replicator', 2, 'st')}`,
    STANDBY_SOURCE_URLS: `platform=${url('erp_replicator', 1, 'erp_platform')},main=${url('erp_replicator', 1, 'erp_tenant')}`,
    ...overrides,
  };
}

const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});
function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'standby-switch-'));
  folders.push(dir);
  return dir;
}

type Pair = { name: string };
type Ctx = { mode: string; readOnly: boolean };
type StageFn = (pair: Pair, ctx: Ctx) => Promise<unknown>;

const RESULTS: Record<string, unknown> = {
  preflight: {
    dataUpTo: '2026-12-18T10:00:00.000Z',
    lagSeconds: 0.2,
    state: 'streaming',
    subscription: 'enabled',
  },
  fence: { result: 'fenced', ended: 2 },
  'final-beat': { seq: '7', dataUpTo: '2026-12-18T10:00:05.000Z', arrivedAfterSeconds: 0.1 },
  detach: { result: 'detached', slotLeft: 'erp_standby_main' },
  sequences: { owned: 1, unowned: 0, margin: 1000 },
  open: { result: 'opened', checked: ['erp_client', 'erp_admin', 'erp_ops'] },
};

/** Recording stage functions; `over` replaces the behaviour of a stage. */
function stages(over: Record<string, StageFn> = {}) {
  const calls: string[] = [];
  const contexts: Ctx[] = [];
  // The look at both sides of every pair before stage 1 of a planned switch (reach.slow.test.ts).
  const stageFns: Record<string, StageFn> = { states: async () => undefined };
  for (const id of Object.keys(RESULTS)) {
    stageFns[id] = async (pair, ctx) => {
      calls.push(`${id}:${pair.name}`);
      contexts.push(ctx);
      return over[id] ? over[id](pair, ctx) : RESULTS[id];
    };
  }
  return { calls, contexts, stageFns };
}

/** A connector that records and refuses every connection. */
function connector() {
  const opened: string[] = [];
  const connect = (u: string) => {
    opened.push(u);
    throw new Error('no connection may be opened here');
  };
  return { opened, connect };
}

async function run(
  argv: string[],
  options: {
    env?: Record<string, string | undefined>;
    cwd?: string;
    root?: string;
    stageFns?: Record<string, StageFn>;
    stopAfter?: string;
    targets?: unknown[];
    connect?: (u: string) => unknown;
  } = {},
) {
  const lines: string[] = [];
  const code = await runSwitch({
    argv,
    env: options.env ?? env(),
    cwd: options.cwd ?? folder(),
    root: options.root ?? folder(),
    stageFns: options.stageFns ?? stages().stageFns,
    stopAfter: options.stopAfter,
    targets: options.targets,
    connect: options.connect ?? connector().connect,
    log: (l: string) => lines.push(l),
  });
  return { code, lines, text: lines.join('\n') };
}

const stateOf = (cwd: string) =>
  JSON.parse(readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8')) as {
    mode: string;
    names: string[];
    stages: { id: string; ms: number; result: Record<string, unknown> }[];
    dataUpTo: Record<string, string>;
  };

describe('standby:switch without --confirm', () => {
  for (const [label, argv] of [
    ['no --confirm', ['--planned']],
    ['--confirm of one pair of two', ['--planned', '--confirm', 'main']],
    ['--confirm of another pair', ['--disaster', '--names', 'main', '--confirm', 'platform']],
    ['--confirm of more pairs', ['--disaster', '--names', 'main', '--confirm', 'main,platform']],
    ['--confirm of one pair repeated', ['--planned', '--confirm', 'main,main']],
  ] as const) {
    it(`with ${label} prints the plan, opens no connection and writes nothing`, async () => {
      const cwd = folder();
      const s = stages();
      const c = connector();
      const r = await run([...argv], { cwd, stageFns: s.stageFns, connect: c.connect });
      expect(r.code).toBe(1);
      expect(r.lines[0]).toMatch(/^standby:switch: the plan of a (planned|disaster) switch of /);
      for (const id of ['preflight', 'fence', 'detach', 'sequences', 'open', 'report']) {
        expect(r.text).toContain(`. ${id}: `);
      }
      expect(r.lines.at(-1)).toMatch(/nothing was changed/);
      expect(s.calls).toEqual([]);
      expect(c.opened).toEqual([]);
      expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
    });
  }

  it('names the confirmation the run needs: every pair by default', async () => {
    const r = await run(['--disaster']);
    expect(r.lines.at(-1)).toBe(
      'standby:switch: nothing was changed; run again with --confirm platform,main to switch',
    );
    expect(r.text).not.toContain('. final-beat: ');
    expect(r.text).toMatch(/Lost data/);
  });

  it('refuses without a standby (STANDBY_URLS unset) and writes nothing', async () => {
    const cwd = folder();
    const c = connector();
    const r = await run(['--planned'], {
      cwd,
      env: env({ STANDBY_URLS: undefined }),
      connect: c.connect,
    });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/no standby is configured/);
    expect(c.opened).toEqual([]);
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
  });

  it('refuses a planned switch of a pair without its source address before any connection', async () => {
    const c = connector();
    const r = await run(['--planned', '--confirm', 'platform,main'], {
      env: env({ STANDBY_SOURCE_URLS: `main=${url('erp_replicator', 1, 'erp_tenant')}` }),
      connect: c.connect,
    });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/STANDBY_SOURCE_URLS has no entry for "platform"/);
    expect(c.opened).toEqual([]);
  });

  it('refuses hosting targets, which this version does not switch', async () => {
    const s = stages();
    const r = await run(['--disaster', '--confirm', 'platform,main'], {
      stageFns: s.stageFns,
      targets: [{ name: 'client', driver: 'local' }],
    });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/hosting targets/);
    expect(s.calls).toEqual([]);
  });

  for (const [label, argv] of [
    ['no mode', ['--confirm', 'main']],
    ['both modes', ['--planned', '--disaster']],
    ['an unknown option', ['--planned', '--force']],
    ['--confirm without a value', ['--planned', '--confirm']],
  ] as const) {
    it(`prints the usage for ${label} and exits 2`, async () => {
      const s = stages();
      const r = await run([...argv], { stageFns: s.stageFns });
      expect(r.code).toBe(2);
      expect(r.lines.at(-1)).toMatch(/^usage: pnpm standby:switch --disaster\|--planned/);
      expect(s.calls).toEqual([]);
    });
  }
});

// T12HS15c: which role holds the staff rights is asked on both sides before a planned switch fences.
describe('the look at both sides of every pair', () => {
  it('a planned switch asks it before stage 1, in a dry run and when resumed before its fence only', async () => {
    const cwd = folder();
    let refuse = true;
    const s = stages();
    const asked: unknown[] = [];
    s.stageFns.states = async (pairs) => {
      asked.push((pairs as unknown as { name: string }[]).map((p) => p.name));
      if (refuse) throw new Error('the sides differ');
      return undefined;
    };
    const planned = ['--planned', '--confirm', 'platform,main'];
    const go = (argv: string[], stopAfter?: string) =>
      run(argv, { cwd, stageFns: s.stageFns, stopAfter });

    const dry = await go(['--planned', '--dry-run']);
    expect(dry.code).toBe(1);
    expect(dry.text).toContain('--dry-run states: the sides differ');
    s.calls.length = 0;
    expect((await go(planned)).lines.at(-1)).toBe('standby:switch refused: the sides differ');
    expect(s.calls).toEqual([]);
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);

    refuse = false;
    expect((await go(planned, 'preflight')).code).toBe(0);
    refuse = true;
    s.calls.length = 0;
    expect((await go([...planned, '--resume'])).text).toContain('refused: the sides differ');
    expect(s.calls).toEqual([]);
    refuse = false;
    expect((await go([...planned, '--resume'], 'fence')).code).toBe(0);
    expect(asked).toEqual(Array.from({ length: 5 }, () => ['platform', 'main']));
    // Once the old primary is fenced the switch goes through, whatever the sides say.
    refuse = true;
    expect((await go([...planned, '--resume'])).code).toBe(0);
    expect(asked).toHaveLength(5);
  });

  it('a disaster switch is not stopped by it, and its report names what the preflight found', async () => {
    const s = stages({
      preflight: async (pair) =>
        pair.name === 'main'
          ? {
              ...(RESULTS.preflight as object),
              openProblems: ['the role erp_ops does not exist'],
              reach: 'the sides of "main" differ',
            }
          : RESULTS.preflight,
    });
    s.stageFns.states = async () => {
      throw new Error('a disaster switch may not ask this');
    };
    const r = await run(['--disaster', '--confirm', 'platform,main'], { stageFns: s.stageFns });
    expect(r.code, r.text).toBe(0);
    const report = r.text.slice(r.text.indexOf('standby:switch report:'));
    expect(report).toContain('  Before this switch the sides of "main" differ.');
    expect(report).toContain(
      'the roles at the standby of "main", which serves now: the role erp_ops does not exist. Repair',
    );
    expect(report).not.toContain('the roles at the standby of "platform"');
  });

  it('asks every pair but the platform, and names the database by its id, not by the pair', async () => {
    const silent = createServer();
    await new Promise<void>((ready) => silent.listen(0, '127.0.0.1', ready));
    const { port } = silent.address() as AddressInfo;
    const gone = 'postgres://erp_migrator:gone-pw-4417@127.0.0.1:1/x';
    const hangs = `postgres://erp_migrator:gone-pw-4417@127.0.0.1:${port}/x`;
    const sides = { primaryUrl: hangs, standbyUrl: gone };
    try {
      const states = await pairStates(
        [
          { name: 'platform', ...sides },
          { name: 'b-2', ...sides },
        ],
        { timeoutMs: 300 },
      );
      expect(states).toEqual([
        {
          name: 'b-2',
          id: 'b_2',
          primary: { error: 'TIMEOUT' },
          standby: { error: 'ECONNREFUSED' },
        },
      ]);
      expect(pairProblem(states[0])).toBe(
        'which role holds the staff rights could not be read on the primary of "b-2" (TIMEOUT) and the standby of "b-2" (ECONNREFUSED)',
      );
    } finally {
      silent.close();
    }
    const of = (primary: 'A' | 'B' | null, standby: 'A' | 'B' | null) =>
      pairProblem({
        name: 'b-2',
        id: 'b_2',
        primary: { state: primary },
        standby: { state: standby },
      });
    expect(of('A', 'A')).toBeNull();
    expect(of('B', 'B')).toBeNull();
    expect(of('B', 'A')).toMatch(/run pnpm db:ops-reach --revoke b_2$/);
    expect(of('A', 'B')).toMatch(/--revoke b_2 again, or --give-back b_2$/);
    expect(of(null, 'B')).toMatch(/^the primary of "b-2" has no record /);
    expect(of(null, null)).toMatch(/^the primary and the standby of "b-2" have no record /);
  });
});

describe('standby:switch --dry-run', () => {
  it('runs only the read-only preflight, changes nothing and writes no state file', async () => {
    const cwd = folder();
    const s = stages();
    const c = connector();
    const r = await run(['--planned', '--dry-run'], {
      cwd,
      stageFns: s.stageFns,
      connect: c.connect,
    });
    expect(r.code).toBe(0);
    expect(s.calls).toEqual(['preflight:platform', 'preflight:main']);
    expect(s.contexts.every((ctx) => ctx.readOnly === true)).toBe(true);
    expect(r.lines.at(-1)).toBe(
      'standby:switch --dry-run: the preflight passed; nothing was changed',
    );
    expect(c.opened).toEqual([]);
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
  });

  it('reports a failing preflight, exits 1 and still changes nothing', async () => {
    const cwd = folder();
    const s = stages({
      preflight: async (pair) => {
        if (pair.name === 'main') throw new Error('the standby of "main" is not reachable');
        return RESULTS.preflight;
      },
    });
    const r = await run(['--disaster', '--dry-run', '--confirm', 'platform,main'], {
      cwd,
      stageFns: s.stageFns,
    });
    expect(r.code).toBe(1);
    expect(s.calls).toEqual(['preflight:platform', 'preflight:main']);
    expect(r.text).toMatch(/preflight main: the standby of "main" is not reachable/);
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
  });

  it('does not go with --resume', async () => {
    const s = stages();
    const r = await run(['--planned', '--dry-run', '--resume'], { stageFns: s.stageFns });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/--dry-run and --resume do not go together/);
    expect(s.calls).toEqual([]);
  });
});

describe('a confirmed switch with injected stages', () => {
  it('runs every stage once per pair, in order, and records them in the state file', async () => {
    const cwd = folder();
    const s = stages();
    const r = await run(['--planned', '--confirm', 'main,platform'], {
      cwd,
      stageFns: s.stageFns,
    });
    expect(r.code).toBe(0);
    const ids = stagesFor('planned').filter((id) => id !== 'report');
    expect(s.calls).toEqual(ids.flatMap((id) => [`${id}:platform`, `${id}:main`]));
    const state = stateOf(cwd);
    expect(state.mode).toBe('planned');
    expect(state.names).toEqual(['platform', 'main']);
    const recorded = state.stages.map((x) => x.id);
    expect(recorded[0]).toBe('preflight');
    expect(recorded.at(-1)).toBe('report');
    expect(new Set(recorded).size).toBe(recorded.length);
    expect(recorded.indexOf('fence')).toBeLessThan(recorded.indexOf('final-beat'));
    expect(recorded.indexOf('final-beat')).toBeLessThan(recorded.indexOf('detach'));
    expect(recorded.indexOf('detach')).toBeLessThan(recorded.indexOf('open'));
    // The final beat's time is the data each pair holds.
    expect(state.dataUpTo).toEqual({
      platform: '2026-12-18T10:00:05.000Z',
      main: '2026-12-18T10:00:05.000Z',
    });
    expect(r.text).toMatch(/standby:switch report: planned switch of platform, main/);
    expect(r.text).toMatch(/main: mode planned, data up to 2026-12-18T10:00:05.000Z, fence fenced/);
    expect(r.text).not.toMatch(/Lost data/);
  });

  it('a disaster switch has no final beat and warns of lost data and an unfenced primary', async () => {
    const cwd = folder();
    const s = stages({
      fence: async (pair) =>
        pair.name === 'main' ? { result: 'unreachable', reason: 'refused' } : RESULTS.fence,
    });
    const r = await run(['--disaster', '--confirm', 'platform,main'], {
      cwd,
      stageFns: s.stageFns,
    });
    expect(r.code).toBe(0);
    expect(s.calls.some((c) => c.startsWith('final-beat'))).toBe(false);
    expect(r.text).toMatch(/Lost data: changes made on the old primary after its data-up-to time/);
    expect(r.text).toMatch(/may issue again a number/);
    expect(r.text).toMatch(/The old primary of "main" was not fenced/);
    expect(r.text).toMatch(
      /main: mode disaster, data up to 2026-12-18T10:00:00.000Z, fence unreachable/,
    );
    expect(stateOf(cwd).stages.find((x) => x.id === 'fence')?.result).toEqual({
      platform: RESULTS.fence,
      main: { result: 'unreachable', reason: 'refused' },
    });
  });

  for (const [mode, kpi] of [
    ['planned', 'KSB3'],
    ['disaster', 'KSB2'],
  ] as const) {
    it(`--log appends one ${kpi} row to the log of a ${mode} switch`, async () => {
      const root = folder();
      mkdirSync(join(root, 'docs'));
      const r = await run([`--${mode}`, '--names', 'main', '--confirm', 'main', '--log'], {
        root,
      });
      expect(r.code).toBe(0);
      const rows = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
        .split('\n')
        .filter((l) => l.startsWith('| 2'));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatch(
        new RegExp(`^\\| \\d{4}-\\d\\d-\\d\\d \\| manual \\| ${kpi} \\| ${mode} switch of main`),
      );
      expect(rows[0]).toMatch(/target met/);
    });
  }

  it('without --log writes no log row', async () => {
    const root = folder();
    mkdirSync(join(root, 'docs'));
    expect((await run(['--disaster', '--names', 'main', '--confirm', 'main'], { root })).code).toBe(
      0,
    );
    expect(existsSync(join(root, 'docs', 'KPI_LOG.md'))).toBe(false);
  });

  it('a failing preflight writes no state file; a later failing stage keeps what finished', async () => {
    const cwd = folder();
    const failing = stages({
      preflight: async () => {
        throw new Error('lag 9 s');
      },
    });
    const r1 = await run(['--planned', '--confirm', 'platform,main'], {
      cwd,
      stageFns: failing.stageFns,
    });
    expect(r1.code).toBe(1);
    expect(r1.text).toMatch(/stopped at preflight of "platform": lag 9 s/);
    expect(r1.lines.at(-1)).toBe('standby:switch: nothing was changed');
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);

    const late = stages({
      detach: async () => {
        throw new Error('the subscription is busy');
      },
    });
    const r2 = await run(['--planned', '--confirm', 'platform,main'], {
      cwd,
      stageFns: late.stageFns,
    });
    expect(r2.code).toBe(1);
    expect(r2.lines.at(-1)).toMatch(/run again with --resume$/);
    expect(stateOf(cwd).stages.map((x) => x.id)).toEqual(['preflight', 'fence', 'final-beat']);

    const again = stages();
    const r3 = await run(['--planned', '--resume', '--confirm', 'platform,main'], {
      cwd,
      stageFns: again.stageFns,
    });
    expect(r3.code).toBe(0);
    expect(again.calls[0]).toBe('detach:platform');
    expect(again.calls.some((c) => /^(preflight|fence|final-beat):/.test(c))).toBe(false);
  });
});

describe('the state file and --resume', () => {
  it('continues after the last finished stage, each stage recorded once', async () => {
    const cwd = folder();
    const first = stages();
    const r1 = await run(['--disaster', '--confirm', 'platform,main'], {
      cwd,
      stageFns: first.stageFns,
      stopAfter: 'fence',
    });
    expect(r1.code).toBe(0);
    expect(first.calls).toEqual([
      'preflight:platform',
      'preflight:main',
      'fence:platform',
      'fence:main',
    ]);
    expect(stateOf(cwd).stages.map((x) => x.id)).toEqual(['preflight', 'fence']);

    // Without --confirm, a resume only prints the plan, with the finished stages marked.
    const looking = stages();
    const r2 = await run(['--disaster', '--resume'], { cwd, stageFns: looking.stageFns });
    expect(r2.code).toBe(1);
    expect(r2.text).toContain('1. preflight (done): ');
    expect(r2.text).toContain('2. fence (done): ');
    expect(r2.text).not.toContain('3. detach (done)');
    expect(looking.calls).toEqual([]);

    // The recorded names are the default of a resume.
    const second = stages();
    const r3 = await run(['--disaster', '--resume', '--confirm', 'main,platform'], {
      cwd,
      stageFns: second.stageFns,
    });
    expect(r3.code).toBe(0);
    expect(second.calls.some((c) => /^(preflight|fence):/.test(c))).toBe(false);
    expect(second.calls.filter((c) => c.startsWith('detach:'))).toHaveLength(2);
    const ids = stateOf(cwd).stages.map((x) => x.id);
    expect(ids.slice(0, 3)).toEqual(['preflight', 'fence', 'detach']);
    expect(ids.at(-1)).toBe('report');
    expect(new Set(ids).size).toBe(ids.length);

    // A finished switch resumes to nothing.
    const third = stages();
    const r4 = await run(['--disaster', '--resume', '--confirm', 'platform,main'], {
      cwd,
      stageFns: third.stageFns,
    });
    expect(r4.code).toBe(0);
    expect(r4.lines.at(-1)).toMatch(/is finished; nothing to do$/);
    expect(third.calls).toEqual([]);
  });

  it('refuses a state file of another mode or other names, a missing one, and a new run over one', async () => {
    const cwd = folder();
    await run(['--planned', '--confirm', 'platform,main'], { cwd, stopAfter: 'preflight' });
    const before = readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8');
    const cases: [string[], RegExp][] = [
      [
        ['--disaster', '--resume', '--confirm', 'platform,main'],
        /records a planned switch, not a disaster one/,
      ],
      [
        ['--planned', '--resume', '--names', 'main', '--confirm', 'main'],
        /records a switch of platform, main, not of main/,
      ],
      [['--planned', '--confirm', 'platform,main'], /exists: continue that switch with --resume/],
      [
        ['--planned', '--resume', '--state', 'other.json', '--confirm', 'platform,main'],
        /does not exist; there is no switch to resume/,
      ],
    ];
    for (const [argv, why] of cases) {
      const s = stages();
      const r = await run(argv, { cwd, stageFns: s.stageFns });
      expect(r.code, argv.join(' ')).toBe(1);
      expect(r.text, argv.join(' ')).toMatch(why);
      expect(s.calls, argv.join(' ')).toEqual([]);
    }
    expect(readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8')).toBe(before);
    expect(existsSync(join(cwd, 'other.json'))).toBe(false);
  });

  it('--state names the file, relative to the working folder', async () => {
    const cwd = folder();
    const r = await run(
      ['--disaster', '--names', 'main', '--confirm', 'main', '--state', 'b.json'],
      {
        cwd,
      },
    );
    expect(r.code).toBe(0);
    expect(existsSync(join(cwd, 'b.json'))).toBe(true);
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
  });

  it('readState refuses a damaged file, an unknown stage and stages out of order', () => {
    const dir = folder();
    const file = join(dir, 's.json');
    const base = {
      kind: 'standby-switch',
      version: 1,
      mode: 'disaster',
      names: ['main'],
      dataUpTo: {},
    };
    for (const [text, why] of [
      ['{ not json', /cannot be read as JSON/],
      [JSON.stringify({ ...base, version: 9, stages: [] }), /not a state file of this version/],
      [JSON.stringify({ ...base, stages: [{ id: 'final-beat' }] }), /unknown stage "final-beat"/],
      [
        JSON.stringify({ ...base, stages: [{ id: 'fence' }, { id: 'preflight' }] }),
        /out of order or twice/,
      ],
      [
        JSON.stringify({ ...base, stages: [{ id: 'fence' }, { id: 'fence' }] }),
        /out of order or twice/,
      ],
      // A stage that did not finish is never passed over, the fence least of all.
      [
        JSON.stringify({ ...base, stages: [{ id: 'preflight' }, { id: 'detach' }] }),
        /skips the stage "fence"/,
      ],
      [JSON.stringify({ ...base, stages: [{ id: 'fence' }] }), /skips the stage "preflight"/],
    ] as const) {
      writeFileSync(file, text);
      expect(() => readState(file, 'disaster')).toThrow(why);
    }
  });
});

describe('the opening of a planned switch whose old primary does not answer (TS7AS11a)', () => {
  const PRIMARY = 1;
  const fail = (message: string, code: string) => async () => {
    throw Object.assign(new Error(message), { code });
  };
  /** A connection that answers every statement with `run`. */
  const sql = (run: () => Promise<unknown>) =>
    Object.assign(run, { begin: run, unsafe: run, end: async () => {} });

  /** Resumes at `open`, the real stage, from a state file whose fence recorded `fence`. */
  async function resumeAtOpen(fence: unknown, primary: () => Promise<unknown>) {
    const cwd = folder();
    const at = '2026-12-18T10:00:00.000Z';
    const done = ['preflight', 'fence', 'final-beat', 'detach', 'sequences'];
    writeFileSync(
      join(cwd, DEFAULT_STATE_FILE),
      JSON.stringify({
        kind: 'standby-switch',
        version: 1,
        mode: 'planned',
        names: ['main'],
        dataUpTo: {},
        stages: done.map((id) => ({
          id,
          startedAt: at,
          finishedAt: at,
          ms: 1,
          result: { main: id === 'fence' ? fence : RESULTS[id] },
        })),
      }),
    );
    const { open: _real, ...others } = stages().stageFns;
    const opened: string[] = [];
    const r = await run(['--planned', '--resume', '--confirm', 'main'], {
      cwd,
      stageFns: others,
      connect: (u) => {
        const { port } = new URL(u);
        opened.push(port);
        return sql(Number(port) === PRIMARY ? primary : fail('the standby was reached', 'X'));
      },
    });
    expect(r.code).toBe(1);
    expect(stateOf(cwd).stages.at(-1)?.id).toBe('sequences');
    return { text: r.text, standbyReached: opened.includes('2') };
  }
  const refusedSocket = fail('connect ECONNREFUSED', 'ECONNREFUSED');

  it('goes on to the standby when the state file records the pair as fenced', async () => {
    const r = await resumeAtOpen(RESULTS.fence, refusedSocket);
    expect(r.standbyReached).toBe(true);
    expect(r.text).toMatch(/stopped at open of "main": the standby was reached/);
  });

  for (const [label, fence] of [
    ['no result for the pair', undefined],
    ['unreachable', { result: 'unreachable' }],
    ['failed', { result: 'failed' }],
  ] as const) {
    it(`refuses when the state file records ${label}`, async () => {
      const r = await resumeAtOpen(fence, refusedSocket);
      expect(r.standbyReached).toBe(false);
      expect(r.text).toMatch(/stopped at open of "main": connect ECONNREFUSED/);
    });
  }

  it('refuses an old primary that answers an error, or lets an application role connect', async () => {
    const starting = await resumeAtOpen(RESULTS.fence, fail('starting up', '57P03'));
    expect(starting.standbyReached).toBe(false);
    expect(starting.text).toMatch(/stopped at open of "main": starting up/);
    const open = await resumeAtOpen(RESULTS.fence, async () => [{ rolname: 'erp_client' }]);
    expect(open.standbyReached).toBe(false);
    expect(open.text).toMatch(/lets erp_client connect again; the standby was not opened/);
  });
});

describe('the role checks of the opening', () => {
  /**
   * Opens the standby of `main` in a disaster switch, over a connection that knows the roles `roles`;
   * `ops` is what its catalog says of erp_ops. Answers the result, or the error's message.
   */
  async function opening(roles: string[], ops: Record<string, boolean> = {}) {
    const answer = async (text: string, params: unknown[]) => {
      if (text.includes('from standby.state')) return [{ role: 'standby', pair: 'main' }];
      if (text.includes('current_database() as db')) return [{ db: 'st' }];
      if (text.includes('select r.rolname from')) return roles.map((rolname) => ({ rolname }));
      if (text.includes('select 1 from pg_catalog.pg_roles')) {
        return roles.includes(String(params[0])) ? [{}] : [];
      }
      if (text.includes('with recursive members')) return [ops];
      if (/rolsuper/.test(text)) return [params[0] === 'erp_ops' ? ops : {}];
      return [];
    };
    const tx = Object.assign(
      (strings: TemplateStringsArray, ...values: unknown[]) => answer(strings.join('?'), values),
      { unsafe: (text: string, params: unknown[] = []) => answer(text, params) },
    );
    const connect = () => ({
      begin: (fn: (t: typeof tx) => unknown) => fn(tx),
      end: async () => {},
    });
    try {
      return await STAGE_FNS.open(
        { name: 'main', standbyUrl: url('erp_migrator', 2, 'st') } as never,
        { mode: 'disaster', connect } as never,
      );
    } catch (error) {
      return (error as Error).message;
    }
  }

  it('checks erp_client, erp_admin and erp_ops', async () => {
    expect(await opening(['erp_client', 'erp_admin', 'erp_ops'])).toEqual({
      result: 'opened',
      checked: ['erp_client', 'erp_admin', 'erp_ops'],
    });
  });

  it('opens a standby that has no erp_ops yet, but not one without erp_admin', async () => {
    expect(await opening(['erp_client', 'erp_admin'])).toEqual({
      result: 'opened',
      checked: ['erp_client', 'erp_admin'],
    });
    expect(await opening(['erp_client', 'erp_ops'])).toMatch(/the role erp_admin does not exist/);
  });

  it('does not open for an erp_ops that is there and unsafe', async () => {
    const all = ['erp_client', 'erp_admin', 'erp_ops'];
    for (const [says, reason] of [
      [{ rolbypassrls: true }, 'bypassrls'],
      [{ member: true }, 'member-of-role'],
      [{ has_member: true }, 'has-member'],
      [{ owns_table: true, owns_object: true }, 'owns-table'],
      [{ owns_object: true }, 'owns-object'],
      [{ platform_privilege: true }, 'platform-privilege'],
      [{ replica_mode: true }, 'replica-mode'],
      [{ has_setting: true }, 'has-setting'],
      [{ may_create: true }, 'may-create'],
    ] as const) {
      expect(await opening(all, says)).toBe(
        `erp_ops is not a safe ops role at the standby of "main" (${reason}); it was not opened`,
      );
    }
  });
});

describe('the report and the sequences', () => {
  const state = {
    mode: 'planned',
    names: ['main'],
    dataUpTo: { main: '2026-12-18T10:00:05.000Z' },
    stages: [
      { id: 'preflight', ms: 1500, result: {} },
      { id: 'fence', ms: 200, result: { main: { result: 'fenced', ended: 0 } } },
      { id: 'final-beat', ms: 300, result: {} },
      { id: 'detach', ms: 100, result: {} },
      { id: 'sequences', ms: 100, result: {} },
      { id: 'open', ms: 100, result: {} },
    ],
  };

  it('the pause of a planned switch runs from the fence to the opening', () => {
    const report = reportOf(state);
    expect(report.totalSeconds).toBe(2.3);
    expect(report.pauseSeconds).toBe(0.8);
    expect(kpiRow(state, report, '2026-12-18', 'TS7AS06')).toBe(
      '| 2026-12-18 | TS7AS06 | KSB3 | planned switch of main: pause 0.8 s, total 2.3 s | target met (at most 120 s); data up to main 2026-12-18T10:00:05.000Z |',
    );
  });

  it('a failed fence tells the operator to stop the writers, also in the KSB2 row', () => {
    const disaster = (fence: object) => ({
      ...state,
      mode: 'disaster',
      stages: [
        { id: 'preflight', ms: 100, result: { main: {} } },
        { id: 'fence', ms: 100, result: { main: fence } },
        { id: 'open', ms: 100, result: { main: RESULTS.open } },
      ],
    });
    const failed = disaster({ result: 'failed', reason: 'leaves erp_admin' });
    const report = reportOf(failed);
    const said =
      /The old primary of "main" was not fenced \(the fence failed: leaves erp_admin\): it is up and may still take writes, so stop its writers now/;
    expect(report.lines.join('\n')).toMatch(said);
    expect(kpiRow(failed, report, '2026-12-18', 'TS7AS11a')).toMatch(
      /unfenced: main \(fence failed on main: it is up and may still take writes, so stop its writers now\) \|$/,
    );
    const gone = disaster({ result: 'unreachable', reason: 'refused' });
    const other = reportOf(gone);
    expect(other.lines.join('\n')).not.toMatch(/stop its writers/);
    expect(other.lines.join('\n')).toMatch(/keep it from taking writes when it comes back/);
    expect(kpiRow(gone, other, '2026-12-18', 'TS7AS11a')).toMatch(/unfenced: main \|$/);
  });

  it('names the tables a disaster switch opened without their rows', () => {
    const uncopied = { main: { dataUpTo: null, uncopied: ['tenant.late', 'tenant.later'] } };
    const { lines } = reportOf({
      ...state,
      mode: 'disaster',
      stages: [{ id: 'preflight', ms: 1, result: uncopied }, ...state.stages.slice(1)],
    } as never);
    expect(lines.join('\n')).toMatch(
      /standby of "main" did not copy these tables, .*: tenant\.late, tenant\.later\./,
    );
  });

  it('names an old primary that did not answer the opening, and an unfinished migration run', () => {
    const withStages = (preflight: object, open: object) =>
      reportOf({
        ...state,
        stages: [
          { id: 'preflight', ms: 1, result: { main: preflight } },
          { id: 'fence', ms: 1, result: { main: RESULTS.fence } },
          { id: 'open', ms: 1, result: { main: open } },
        ],
      }).lines.join('\n');
    expect(withStages({}, { result: 'opened', recheck: 'unreachable' })).toMatch(
      /did not answer when the standby was opened; it had been fenced\. Before it serves again, run: pnpm standby:cleanup --old-primary main/,
    );
    const seeds = { phase: 'purged', files: ['tenant/3190_x', 'platform/3191_y'] };
    expect(withStages({ seeds }, RESULTS.open as object)).toMatch(
      /standby of "main" lacks rows its applied migrations seed.*: tenant\/3190_x, platform\/3191_y\./,
    );
    for (const phase of ['migrating', 'unreadable']) {
      expect(withStages({ seeds: { phase, files: [] } }, RESULTS.open as object)).toMatch(
        /run of standby:migrate had (not )?finished/,
      );
    }
    expect(withStages({}, RESULTS.open as object)).not.toMatch(/standby:migrate|did not answer/);
  });

  it('an owned sequence passes its column maximum and its own value by the margin', () => {
    const owned = { start: '1', increment: '1', owned: true, columnMin: '1' };
    expect(nextSequenceValue({ ...owned, value: '40', columnMax: '5000' }, 1000)).toBe(6000n);
    expect(nextSequenceValue({ ...owned, value: '7000', columnMax: '5000' }, 1000)).toBe(8000n);
    expect(nextSequenceValue({ ...owned, value: null, columnMax: '12' }, 1000)).toBe(1012n);
    expect(nextSequenceValue({ ...owned, value: null, columnMax: null }, 1000)).toBe(1000n);
    // Past the safe integers of JavaScript: BigInt all the way.
    expect(nextSequenceValue({ ...owned, value: '9007199254740993', columnMax: null }, 1000)).toBe(
      9007199254741993n,
    );
    // A descending sequence moves down past its column's minimum.
    expect(
      nextSequenceValue(
        {
          value: '-40',
          start: '-1',
          increment: '-1',
          owned: true,
          columnMax: '-1',
          columnMin: '-900',
        },
        1000,
      ),
    ).toBe(-1900n);
  });

  it('an unowned sequence moves 100,000 past its value', () => {
    const unowned = { start: '1', increment: '1', owned: false, columnMax: null, columnMin: null };
    expect(nextSequenceValue({ ...unowned, value: '250' }, 1000)).toBe(100250n);
    expect(nextSequenceValue({ ...unowned, value: null }, 1000)).toBe(100000n);
  });
});
