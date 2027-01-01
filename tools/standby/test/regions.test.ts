// The switch-over and the North American client project (docs/design/part-31.md 2.20, step TS7BS14):
// the optional target `client-na` of tools/standby/targets.json is left out while
// VERCEL_CLIENT_NA_PROJECT_ID is empty, and then nothing else of a switch differs; once it is set, only
// its platform database moves and its functions stay in `iad1`. The after-commands run per region, and
// `standby:check` names what the operator's shell lacks for a region in use.
// As in hosting.test.ts no switch needs a database (the database stages are replaced), Vercel is the
// stand-in fake-vercel.ts and every command is recorded, not run. The cases of `standby:check` read a
// scratch database of this file as the primary.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadDbEnv } from '../../../packages/db/src/env.ts';
import { REGIONS } from '../../../packages/db/src/regions.ts';
import {
  closeConnections,
  newTenantId,
  restoreProcessEnv,
} from '../../../packages/db/src/testing.ts';
import {
  type RegionScratch,
  regionScratch,
  SCRATCH_TIMEOUT_MS,
} from '../../../packages/db/test/regions/scratch.ts';
import { REGION_LEFT_OUT as REBUILD_LEFT_OUT } from '../../jobs/rebuild.ts';
import { afterEnv, afterStage, REGION_LEFT_OUT } from '../after-switch.mjs';
import { checkTargets, prepareHosting, readTargets, runCommand, TIMED_OUT } from '../hosting.mjs';
import { runCheck } from '../roles.mjs';
import { DEFAULT_STATE_FILE, runSwitch } from '../switch.mjs';
import { FAKE_COMMIT, type FakeVercel, startFakeVercel } from './fake-vercel.ts';
import { leaksOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

type Vars = Record<string, string | undefined>;

const PROJECT = 'VERCEL_CLIENT_NA_PROJECT_ID';
const PLATFORM = 'SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL';
const PW = 'na-switch-pw-7731';
const TOKEN = 'vt-na-token-5519';
const at = (role: string, port: number, db: string) =>
  `postgres://${role}:${PW}@127.0.0.1:${port}/${db}?connect_timeout=2`;
const NA_URL = at('erp_client', 2, 'sp_na');

/** The two pairs and every value the targets `client` and `admin` need. */
function env(more: Vars = {}): Vars {
  const out: Vars = {
    MIGRATOR_PLATFORM_DATABASE_URL: at('erp_migrator', 1, 'p'),
    MIGRATOR_TENANT_DATABASE_URL: at('erp_migrator', 1, 't'),
    STANDBY_URLS: `platform=${at('erp_migrator', 2, 'sp')},main=${at('erp_migrator', 2, 'st')}`,
    STANDBY_REPLICATOR_URLS: `platform=${at('erp_replicator', 2, 'sp')},main=${at('erp_replicator', 2, 'st')}`,
    STANDBY_SOURCE_URLS: `platform=${at('erp_replicator', 1, 'p')},main=${at('erp_replicator', 1, 't')}`,
    VERCEL_TOKEN: TOKEN,
    VERCEL_ORG_ID: 'team_test',
    VERCEL_CLIENT_PROJECT_ID: 'prj_client',
    VERCEL_ADMIN_PROJECT_ID: 'prj_admin',
    STANDBY_HOSTING_REGION: 'lhr1',
    APP_DOMAIN: 'example.test',
  };
  for (const target of ['client', 'admin']) {
    const name = `SWITCH_${target.toUpperCase()}`;
    out[`${name}_PLATFORM_DATABASE_URL`] = at(`erp_${target}`, 2, 'sp');
    out[`${name}_TENANT_DATABASE_URL`] = at(`erp_${target}`, 2, 'st');
  }
  return { ...out, ...more };
}
/** The same with the North American project and its new platform database. */
const envNa = (more: Vars = {}) => env({ [PROJECT]: 'prj_na', [PLATFORM]: NA_URL, ...more });

const folders: string[] = [];
const servers: FakeVercel[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop();
});
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});
function folder(scripts: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), 'standby-regions-'));
  folders.push(dir);
  const listed = Object.fromEntries(scripts.map((s) => [s, 'true']));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: listed }));
  return dir;
}

type Ran = { shown: string; env: Vars; timeoutMs?: number };
type Case = {
  env: Vars;
  argv?: string[];
  cwd?: string;
  targets?: unknown[];
  vercel?: Parameters<typeof startFakeVercel>[0];
  /** The exit code of a recorded command (default 0). */
  code?: (r: Ran) => number;
  /** A line every recorded command prints. */
  prints?: string;
  /** The answer of a health check (default 200). */
  status?: (url: string) => number;
  /** The body of a health check (default `{}`: a build that names no region). */
  body?: (url: string) => string;
  stopAfter?: string;
};

/** A confirmed switch whose database stages all pass; everything it called, ran, asked and said. */
async function go(o: Case) {
  const api = await startFakeVercel({
    regions: (p) => [p === 'prj_na' ? 'iad1' : 'fra1'],
    ...o.vercel,
  });
  servers.push(api);
  const lines: string[] = [];
  const stages: string[] = [];
  const ran: Ran[] = [];
  const asked: string[] = [];
  const cwd = o.cwd ?? folder();
  const passing = Object.fromEntries(
    ['preflight', 'fence', 'final-beat', 'detach', 'sequences', 'open'].map((id) => [
      id,
      async () => {
        stages.push(id);
        return { result: id === 'fence' ? 'fenced' : 'done' };
      },
    ]),
  );
  const code = await runSwitch({
    argv: [...(o.argv ?? ['--disaster']), '--confirm', 'platform,main'],
    env: o.env,
    cwd,
    root: folder(['jobs:rebuild', 'feed:reset']),
    targets: o.targets ?? readTargets(),
    stopAfter: o.stopAfter,
    stageFns: passing,
    connect: () => {
      throw new Error('no connection may be opened here');
    },
    hosting: {
      vercelBaseUrl: api.url,
      run: async (
        command: string,
        args: string[],
        opts: { env?: Vars; timeoutMs?: number; log?: (line: string) => void },
      ) => {
        const r = {
          shown: [command, ...args].join(' '),
          env: opts.env ?? {},
          timeoutMs: opts.timeoutMs,
        };
        ran.push(r);
        if (o.prints !== undefined) opts.log?.(o.prints);
        return o.code?.(r) ?? 0;
      },
      healthFetch: async (u: string | URL) => {
        asked.push(String(u));
        return new Response(o.body?.(String(u)) ?? '{}', { status: o.status?.(String(u)) ?? 200 });
      },
    },
    waits: { deployPollMs: 1, healthIntervalMs: 5, healthMs: 200 },
    log: (l: string) => lines.push(l),
  });
  const file = join(cwd, DEFAULT_STATE_FILE);
  const stored = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const text = lines.join('\n');
  // No message and no state file holds a value, whatever the case.
  for (const written of [text, stored]) {
    expect(leaksOf(written, PW)).toEqual([]);
    expect(written).not.toContain(TOKEN);
  }
  type Stage = { id: string; result: Record<string, Record<string, unknown>> };
  const recorded = stored ? (JSON.parse(stored).stages as Stage[]) : [];
  return {
    code,
    lines,
    text,
    stages,
    ran,
    asked: asked.sort(),
    calls: api.calls,
    production: api.production,
    cwd,
    result: (id: string) => recorded.find((s) => s.id === id)?.result,
    /** The lines from the report on. */
    report: lines.slice(lines.findIndex((l) => l.startsWith('standby:switch report:'))),
  };
}
const rebuilds = (ran: Ran[]) => ran.filter((r) => r.shown === 'pnpm jobs:rebuild');
const ofProject = (r: Awaited<ReturnType<typeof go>>, project: string) =>
  r.calls.filter((c) => JSON.stringify([c.path, c.query, c.body]).includes(project));

describe('the target client-na', () => {
  it('is the optional target of region na, in the hosting region of packages/db/src/regions.ts', () => {
    expect(readTargets().at(-1)).toEqual({
      name: 'client-na',
      driver: 'vercel',
      project: PROJECT,
      region: 'na',
      hostingRegion: REGIONS.na?.hostingRegion,
      optional: true,
      healthUrl: 'https://na.<domain>/api/health',
      variables: ['PLATFORM_DATABASE_URL'],
    });
  });

  it.each([
    [{ region: 'ca' }, /a region without a deployment of its own/],
    [{ region: '' }, /a region without a deployment of its own/],
    [{ region: 7 }, /a region without a deployment of its own/],
    [{ hostingRegion: 'IAD1' }, /a hostingRegion that is not a hosting region/],
    [{ hostingRegion: ['iad1'] }, /a hostingRegion that is not a hosting region/],
    [{ optional: 'yes' }, /an "optional" that is not true or false/],
    [{ project: undefined }, /is optional but names no project/],
    [{ project: undefined, driver: 'local' }, /is optional but names no project/],
  ])('is refused with %j', (wrong, why) => {
    expect(() => checkTargets([{ ...readTargets().at(-1), ...wrong }])).toThrow(why);
  });
});

describe('a switch without the North American project', () => {
  const euOnly = () => readTargets().filter((t: { name: string }) => t.name !== 'client-na');
  /** Lines without what differs between two equal runs: the times and the folder of the run. */
  const plain = (r: Awaited<ReturnType<typeof go>>) =>
    r.lines.map((l) => l.replaceAll(r.cwd, '<cwd>').replace(/\d+(\.\d+)? s\b/g, '<n> s'));

  it.each([
    ['unset', '--disaster', {}],
    ['unset', '--planned', {}],
    ['empty', '--disaster', { [PROJECT]: '' }],
    ['blank, its new value there', '--planned', { [PROJECT]: ' ', [PLATFORM]: NA_URL }],
  ] as const)(
    '%s, %s: does what it did before, and names the target twice',
    async (_n, mode, more) => {
      const vars = env({ ...more, APP_REGION: 'eu' });
      // A planned switch asks for the job workers unless told that none runs (TS7CS08).
      const argv = mode === '--planned' ? [mode, '--no-workers'] : [mode];
      const now = await go({ env: vars, argv });
      const before = await go({ env: vars, argv, targets: euOnly() });
      expect([now.code, before.code], now.text).toEqual([0, 0]);
      expect(now.calls).toEqual(before.calls);
      expect(now.asked).toEqual(before.asked);
      expect(now.stages).toEqual(before.stages);
      expect(now.ran.map(({ shown, env: e }) => ({ shown, e }))).toEqual(
        before.ran.map(({ shown, env: e }) => ({ shown, e })),
      );
      const named = plain(now).filter((l) => l.includes('client-na'));
      expect(named).toEqual([
        `hosting client-na: left out of this switch, ${PROJECT} is not set`,
        `  client-na was not switched: ${PROJECT} is not set. If its project exists, it still uses the old database: set its new values there and redeploy it by hand.`,
      ]);
      expect(plain(now).filter((l) => !l.includes('client-na'))).toEqual(plain(before));
      // The report ends with it: only the line that says the switch is done follows.
      expect(now.lines.at(-2)).toContain('client-na was not switched');
    },
  );

  it('the plan names it once, and a switch of optional targets alone has no hosting stage', async () => {
    const plan = await go({ env: env(), argv: ['--disaster', '--dry-run'] });
    expect(plan.lines.filter((l) => l.includes('client-na'))).toHaveLength(1);
    const none = await go({ env: env(), targets: readTargets().slice(-1) });
    expect(none.code, none.text).toBe(0);
    expect(none.text).toContain('standby:switch hosting: skipped (no hosting target)');
    expect(none.ran).toEqual([]);
    expect(none.report.at(-2)).toContain('client-na was not switched');
  });
});

describe('a switch with the North American project', () => {
  it('without its new database is refused before stage 1, naming it', async () => {
    for (const argv of [['--disaster'], ['--planned'], ['--disaster', '--driver', 'manual']]) {
      const r = await go({ env: envNa({ [PLATFORM]: undefined }), argv });
      expect(r.code).toBe(1);
      expect(r.text).toContain(`these variables are not set: ${PLATFORM}; nothing was changed`);
      expect([r.stages, r.calls, r.ran, r.asked]).toEqual([[], [], [], []]);
      expect(existsSync(join(r.cwd, DEFAULT_STATE_FILE))).toBe(false);
    }
  });

  it('refuses a connection of a role the fence lets in', () => {
    expect(() =>
      prepareHosting(readTargets(), envNa({ [PLATFORM]: at('erp_migrator', 2, 'sp') })),
    ).toThrow(`${PLATFORM} connects as erp_migrator`);
  });

  it('sets the platform database only, stays in iad1 and is asked for its health', async () => {
    const r = await go({ env: envNa() });
    expect(r.code, r.text).toBe(0);
    const calls = ofProject(r, 'prj_na');
    expect(calls.filter((c) => c.path.endsWith('/env')).map((c) => c.body)).toEqual([
      { key: 'PLATFORM_DATABASE_URL', value: NA_URL, type: 'encrypted', target: ['production'] },
    ]);
    expect(JSON.stringify(calls)).not.toContain('TENANT_DATABASE_URL');
    expect(calls.find((c) => c.path === '/v9/projects/prj_na')?.body).toEqual({
      resourceConfig: { functionDefaultRegions: ['iad1'] },
    });
    expect(['prj_client', 'prj_admin', 'prj_na'].map((p) => r.production(p))).toEqual([
      ['lhr1'],
      ['lhr1'],
      ['iad1'],
    ]);
    // The EU serves again before the North American project is touched.
    const last = r.calls.findLastIndex((c) => ofProject(r, 'prj_admin').includes(c));
    expect(r.calls.findIndex((c) => calls.includes(c))).toBeGreaterThan(last);
    expect(r.asked).toEqual([
      'https://admin.example.test/api/health',
      'https://app.example.test/api/health',
      'https://na.example.test/api/health',
    ]);
    expect(r.result('hosting')?.['client-na']).toMatchObject({
      result: 'deployed',
      region: 'iad1',
    });
    expect(r.text).toContain('client-na (vercel, stays in iad1) get the new database settings');
    expect(r.report.join('\n')).toContain('hosting client-na: deployed in iad1 (api)');
    expect(r.text).not.toContain('client-na was');
  });

  it('the command line fallback deploys it in iad1, and the driver manual names iad1', async () => {
    const r = await go({ env: envNa(), vercel: { placeIn: () => ['fra1'] } });
    expect(r.code, r.text).toBe(0);
    const rewrites = r.ran.filter((c) => c.shown.includes('tools/deploy/regions.mjs'));
    expect(rewrites.map((c) => /--region (\S+)/.exec(c.shown)?.[1])).toEqual([
      'lhr1',
      'lhr1',
      'iad1',
    ]);
    expect(r.result('hosting')?.['client-na']).toMatchObject({
      via: 'cli',
      region: 'iad1',
      commit: FAKE_COMMIT,
    });
    const manual = await go({ env: envNa(), argv: ['--disaster', '--driver', 'manual'] });
    expect(manual.text).toMatch(/hosting client-na \(manual\): then redeploy .* in iad1;/);
    expect(manual.text).toMatch(/hosting client \(manual\): then redeploy .* in lhr1;/);
  });

  it('a planned switch does not ask where it runs: it is there already, on every switch', async () => {
    // To iad1 itself: only a target that moves may refuse that.
    const r = await go({
      env: envNa({ STANDBY_HOSTING_REGION: 'iad1' }),
      argv: ['--planned', '--no-workers'],
    });
    expect(r.code, r.text).toBe(0);
    const firstWrite = r.calls.findIndex((c) => c.method !== 'GET');
    expect(JSON.stringify(r.calls.slice(0, firstWrite))).not.toContain('prj_na');
    expect(r.production('prj_na')).toEqual(['iad1']);
  });
});

describe('the after-commands of a switch, per region', () => {
  const shell = {
    APP_REGION: 'na',
    TENANT_DATABASE_URL: at('erp_client', 1, 't'),
    CLIENT_TENANT_DATABASE_URL: at('erp_client', 1, 't'),
    CLIENT_TENANT_DATABASE_URL_B: at('erp_client', 1, 'b'),
    CLIENT_PLATFORM_DATABASE_URL: at('erp_client', 1, 'p'),
    DATABASE_SECRET_KEYS: 'the-ring',
  };

  it('run for eu whatever the shell says, and once more for na only when client-na was switched', async () => {
    const without = await go({ env: env(shell) });
    expect(without.ran.map((r) => r.shown)).toEqual([
      'pnpm jobs:rebuild',
      'pnpm jobs:rebuild --staff',
      'pnpm feed:reset -- --all',
    ]);
    expect(without.ran.map((r) => r.env.APP_REGION)).toEqual(['eu', 'eu', 'eu']);

    const r = await go({ env: envNa(shell) });
    expect(r.code, r.text).toBe(0);
    expect(r.ran.map((c) => [c.shown, c.env.APP_REGION])).toEqual([
      ['pnpm jobs:rebuild', 'eu'],
      // Once: as the admin role it walks the tenants of every region.
      ['pnpm jobs:rebuild --staff', 'eu'],
      ['pnpm feed:reset -- --all', 'eu'],
      ['pnpm jobs:rebuild', 'na'],
    ]);
    const [eu, na] = rebuilds(r.ran);
    expect(eu?.env.PLATFORM_DATABASE_URL).toBe(at('erp_client', 2, 'sp'));
    expect(eu?.env.TENANT_DATABASE_URL).toBe(at('erp_client', 2, 'st'));
    // Both names of the client's platform database: `loadDbEnv` prefers the second.
    expect(na?.env.PLATFORM_DATABASE_URL).toBe(NA_URL);
    expect(na?.env.CLIENT_PLATFORM_DATABASE_URL).toBe(NA_URL);
    expect(na?.env.DATABASE_SECRET_KEYS).toBe('the-ring');
    const tenant = /^(CLIENT_)?TENANT_DATABASE_URL/;
    expect(Object.keys(na?.env ?? {}).filter((name) => tenant.test(name))).toEqual([]);
    expect(eu?.timeoutMs).toBeUndefined();
    expect(na?.timeoutMs).toBe(120_000);
    expect(r.result('after')?.['jobs:rebuild (na)']).toMatchObject({ result: 'ran' });
  });

  it('the run for the staff jobs is one, for every region, on the admin project’s new databases', async () => {
    const old = {
      ...shell,
      ADMIN_PLATFORM_DATABASE_URL: at('erp_admin', 1, 'p'),
      ADMIN_TENANT_DATABASE_URL: at('erp_admin', 1, 't'),
    };
    for (const all of [env(old), envNa(old)]) {
      const r = await go({ env: all });
      expect(r.code, r.text).toBe(0);
      const staff = r.ran.filter((c) => c.shown === 'pnpm jobs:rebuild --staff');
      expect(staff.map((c) => c.env.APP_REGION)).toEqual(['eu']);
      // Neither the shell's old primary nor a database or the name of the North American project.
      expect(loadDbEnv('admin', staff[0]?.env)).toEqual({
        platformUrl: at('erp_admin', 2, 'sp'),
        tenantUrls: { main: at('erp_admin', 2, 'st') },
      });
      // It opens the databases of the other region by their sealed credentials.
      expect(staff[0]?.env.DATABASE_SECRET_KEYS).toBe('the-ring');
      expect(r.text).not.toContain('the-ring');
      // The run of `na` is of the tenants' jobs, and no staff run is made there.
      const na = r.ran.filter((c) => c.shown.startsWith('pnpm jobs:') && c.env.APP_REGION === 'na');
      expect(na.map((c) => c.shown)).toEqual(all[PROJECT] ? ['pnpm jobs:rebuild'] : []);
    }
  });

  it('a failure of the run for na is one line of the report with the command; health still runs', async () => {
    const r = await go({
      env: envNa(),
      code: (c) => (c.shown === 'pnpm jobs:rebuild' && c.env.APP_REGION === 'na' ? 3 : 0),
    });
    expect(r.code, r.text).toBe(0);
    expect(r.asked).toContain('https://na.example.test/api/health');
    expect(r.result('health')).toHaveProperty('client-na');
    expect(r.report.filter((l) => l.includes('jobs:rebuild'))).toEqual([
      '  after jobs:rebuild (na) failed (exit code 3): waiting jobs of that region may not run until it has; with DATABASE_SECRET_KEYS set, run: ' +
        'env -u TENANT_DATABASE_URL -u CLIENT_TENANT_DATABASE_URL APP_REGION=na ' +
        `CLIENT_PLATFORM_DATABASE_URL="$${PLATFORM}" pnpm jobs:rebuild`,
    ]);
    const late = await go({
      env: envNa(),
      code: (c) => (c.timeoutMs === undefined ? 0 : TIMED_OUT),
    });
    expect(late.code, late.text).toBe(0);
    expect(late.report.join('\n')).toContain('(na) failed (not finished within 120 s)');
    // A failure of the run for eu stops the stage as before.
    const eu = await go({ env: envNa(), code: (c) => (c.env.APP_REGION === 'eu' ? 3 : 0) });
    expect(eu.code).toBe(1);
    expect(eu.text).toContain('stopped at after: pnpm jobs:rebuild exited with 3');
  });

  it('a database of na that does not answer the staff run stops nothing: one line of the report; the EU’s own failure stops the stage (F2)', async () => {
    // One number in both files: the command's code and the one the stage goes on after.
    expect(REGION_LEFT_OUT).toBe(REBUILD_LEFT_OUT);
    const staff = (c: Ran) => c.shown === 'pnpm jobs:rebuild --staff';
    for (const all of [env(), envNa()]) {
      const r = await go({ env: all, code: (c) => (staff(c) ? REGION_LEFT_OUT : 0) });
      expect(r.code, r.text).toBe(0);
      expect(r.ran.map((c) => c.shown).slice(0, 3)).toEqual([
        'pnpm jobs:rebuild',
        'pnpm jobs:rebuild --staff',
        'pnpm feed:reset -- --all',
      ]);
      expect(r.asked).toContain('https://app.example.test/api/health');
      expect(r.report.filter((l) => l.includes('after jobs:rebuild --staff'))).toEqual([
        '  after jobs:rebuild --staff failed (a database another region serves did not answer): waiting jobs of that region may not run until it has; with DATABASE_SECRET_KEYS set, run: ' +
          'env ADMIN_PLATFORM_DATABASE_URL="$SWITCH_ADMIN_PLATFORM_DATABASE_URL" ' +
          'ADMIN_TENANT_DATABASE_URL="$SWITCH_ADMIN_TENANT_DATABASE_URL" pnpm jobs:rebuild --staff',
      ]);
    }
    const eu = await go({ env: envNa(), code: (c) => (staff(c) ? 1 : 0) });
    expect(eu.code).toBe(1);
    expect(eu.text).toContain('stopped at after: pnpm jobs:rebuild --staff exited with 1');
    expect(eu.ran.map((c) => c.shown)).not.toContain('pnpm feed:reset -- --all');
    // The code is the staff run's alone: any other command that ends with it stops the stage.
    const other = await go({
      env: envNa(),
      code: (c) => (c.shown === 'pnpm jobs:rebuild' ? REGION_LEFT_OUT : 0),
    });
    expect(other.text).toContain(
      `stopped at after: pnpm jobs:rebuild exited with ${REGION_LEFT_OUT}`,
    );
  });

  it('the command to run by hand drops every tenant database the shell names', async () => {
    const r = await go({ env: envNa(shell), code: (c) => (c.env.APP_REGION === 'na' ? 3 : 0) });
    expect(r.code, r.text).toBe(0);
    expect(r.report.join('\n')).toContain(
      'run: env -u TENANT_DATABASE_URL -u CLIENT_TENANT_DATABASE_URL ' +
        '-u CLIENT_TENANT_DATABASE_URL_B APP_REGION=na ',
    );
  });

  it('DATABASE_SECRET_KEYS reaches the after-commands only: no build gets it, no line shows it', async () => {
    const first = Buffer.alloc(32, 'a').toString('base64');
    const second = Buffer.alloc(32, 'b').toString('base64');
    const ring = `k1:${first}, k2:${second}`;
    const r = await go({
      env: envNa({ DATABASE_SECRET_KEYS: ring }),
      // The API places every deployment elsewhere, so the command line fallback builds.
      vercel: { placeIn: () => ['ams1'] },
      prints: `the ring ${ring} and a key ${second}`,
    });
    expect(r.code, r.text).toBe(0);
    const isAfter = (c: Ran) => /^pnpm (jobs:rebuild|feed:reset)/.test(c.shown);
    expect(r.ran.filter(isAfter).map((c) => c.env.DATABASE_SECRET_KEYS)).toEqual([
      ring,
      ring,
      ring,
      ring,
    ]);
    const others = r.ran.filter((c) => !isAfter(c));
    expect(others.some((c) => c.shown.includes(' build --prod'))).toBe(true);
    for (const c of others) expect(c.env, c.shown).not.toHaveProperty('DATABASE_SECRET_KEYS');
    expect(r.text).toContain('the ring *** and a key ***');
    for (const key of [first, second]) expect(r.text).not.toContain(key);
  });

  it('a command past its limit ends at once', async () => {
    const started = Date.now();
    const code = await runCommand(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      timeoutMs: 100,
    });
    expect(code).toBe(TIMED_OUT);
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(await runCommand(process.execPath, ['-e', ''], { timeoutMs: 30_000 })).toBe(0);
  });

  it('the run for na gets no tenant database, in none of the forms loadDbEnv reads', async () => {
    const prepared = [
      {
        name: 'client',
        region: 'eu',
        variables: {
          PLATFORM_DATABASE_URL: 'p',
          TENANT_DATABASE_URL: 't',
          TENANT_DATABASE_URL_B: 'b',
        },
      },
      { name: 'client-na', region: 'na', variables: { PLATFORM_DATABASE_URL: 'n' } },
    ];
    const envs: Vars[] = [];
    await afterStage(prepared, {
      env: { CLIENT_TENANT_DATABASE_URL_NA1: 'c', DISPATCH_TENANT_DATABASE_URL: 'd' },
      root: folder(['jobs:rebuild']),
      run: async (_c: string, _a: string[], o: { env: Vars }) => {
        envs.push(o.env);
        return 0;
      },
      log: () => {},
    });
    // The tenants' jobs of the EU, the staff jobs of every region, the tenants' jobs of `na`.
    expect(envs).toHaveLength(3);
    for (const eu of envs.slice(0, 2)) {
      expect(eu).toMatchObject({
        TENANT_DATABASE_URL_B: 'b',
        CLIENT_TENANT_DATABASE_URL_NA1: 'c',
      });
    }
    expect(loadDbEnv('client', envs[2])).toEqual({ platformUrl: 'n', tenantUrls: {} });
  });

  // The merge of TS7B and TS7C: a switch over the registry moves databases of a region whose project
  // it does not touch, and `jobs:rebuild` visits the tenants of one region only.
  it('the regions of a switch over the registry: each gets its run, also without a target of its own', async () => {
    const eu = {
      name: 'client',
      region: 'eu',
      variables: { PLATFORM_DATABASE_URL: 'p', TENANT_DATABASE_URL: 't' },
    };
    const na = { name: 'client-na', region: 'na', variables: { PLATFORM_DATABASE_URL: 'n' } };
    const shellEnv = { APP_REGION: 'ca', PLATFORM_DATABASE_URL: 'own', TENANT_DATABASE_URL: 'old' };
    const runs = async (prepared: unknown[], regions: string[] | undefined, failIn?: string) => {
      const seen: unknown[] = [];
      const result = await afterStage(prepared, {
        env: shellEnv,
        root: folder(['jobs:rebuild']),
        run: async (_c: string, args: string[], o: { env: Vars }) => {
          const { APP_REGION, PLATFORM_DATABASE_URL, TENANT_DATABASE_URL } = o.env;
          seen.push([
            args.slice(1).join(' '),
            APP_REGION,
            PLATFORM_DATABASE_URL,
            TENANT_DATABASE_URL,
          ]);
          return APP_REGION === failIn ? 3 : 0;
        },
        log: () => {},
        regions,
      });
      return { seen, result: result as Record<string, { result: string; byHand?: string }> };
    };
    // Both regions moved, North America without its project: its run is on the client's new platform.
    expect((await runs([eu], ['eu', 'na'])).seen).toEqual([
      ['', 'eu', 'p', 't'],
      ['--staff', 'eu', 'p', 't'],
      ['', 'na', 'p', undefined],
    ]);
    // With its project: once, on the platform database that project gets.
    expect((await runs([eu, na], ['eu', 'na'])).seen).toEqual([
      ['', 'eu', 'p', 't'],
      ['--staff', 'eu', 'p', 't'],
      ['', 'na', 'n', undefined],
    ]);
    // Only the databases of `na` moved and there is no target: the listed run is that region's, on the
    // platform database of the operator's shell; the staff run is the control plane's.
    expect((await runs([], ['na'])).seen).toEqual([
      ['', 'na', 'own', undefined],
      ['--staff', 'eu', 'own', 'old'],
    ]);
    await expect(runs([], ['na'], 'na')).rejects.toThrow('pnpm jobs:rebuild exited with 3');
    const failed = await runs([eu], ['eu', 'na'], 'na');
    expect(failed.result['jobs:rebuild (na)']).toMatchObject({
      result: 'failed',
      byHand:
        'env -u TENANT_DATABASE_URL -u CLIENT_TENANT_DATABASE_URL APP_REGION=na ' +
        'CLIENT_PLATFORM_DATABASE_URL="$SWITCH_CLIENT_PLATFORM_DATABASE_URL" pnpm jobs:rebuild',
    });
  });

  it('targets that name no region change nothing', async () => {
    const plain = [{ name: 'client', variables: { PLATFORM_DATABASE_URL: 'x' } }];
    expect(afterEnv(plain, { APP_REGION: 'na' }).APP_REGION).toBe('na');
    expect(afterEnv(plain, {})).not.toHaveProperty('APP_REGION');
    const ran: string[] = [];
    await afterStage(plain, {
      env: {},
      root: folder(['jobs:rebuild']),
      run: async (_c: string, args: string[]) => {
        ran.push(args.join(' '));
        return 0;
      },
      log: () => {},
    });
    expect(ran).toEqual(['jobs:rebuild', 'jobs:rebuild --staff']);
  });
});

describe('the region a health answer names', () => {
  const healthy = (region?: string) => JSON.stringify({ ok: true, region });

  it('that is another one than the target’s fails the stage: the project has the settings of the EU', async () => {
    const r = await go({ env: envNa(), body: () => healthy('eu') });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(
      /stopped at health: the target "client-na" did not answer 200 within 0\.2 s \(last: answer 200 of region eu, not na\)/,
    );
    const other = await go({ env: envNa(), body: () => healthy('postgres://u:pw@h/x') });
    expect(other.code).toBe(1);
    expect(other.text).toContain('last: answer 200 of region unknown, not ');
    expect(other.text).not.toContain('u:pw');
  });

  it('that is the target’s passes; so does an answer without one', async () => {
    for (const named of [true, false]) {
      const body = (u: string) => {
        if (!named || u.includes('//admin.')) return named ? healthy() : 'no JSON';
        return healthy(u.includes('//na.') ? 'na' : 'eu');
      };
      const r = await go({ env: envNa(), body });
      expect(r.code, r.text).toBe(0);
    }
  });
});

describe('a resumed switch and the variable of the project', () => {
  const resume = ['--disaster', '--resume'];

  it('set after the stage hosting: the switch goes on without the target and says so', async () => {
    const first = await go({ env: env(), stopAfter: 'hosting' });
    expect(first.code, first.text).toBe(0);
    // The value it would need is missing too, and is not asked for.
    const r = await go({ env: env({ [PROJECT]: 'prj_na' }), argv: resume, cwd: first.cwd });
    expect(r.code, r.text).toBe(0);
    expect(ofProject(r, 'prj_na')).toEqual([]);
    expect(rebuilds(r.ran)).toHaveLength(1);
    expect(r.asked.some((u) => u.includes('//na.'))).toBe(false);
    expect(r.report.at(-2)).toContain(`client-na was not switched: ${PROJECT} is not set`);
  });

  it('emptied after the stage hosting: the switch ends and names what was not done', async () => {
    const first = await go({ env: envNa(), stopAfter: 'hosting' });
    const r = await go({ env: env(), argv: resume, cwd: first.cwd });
    expect(r.code, r.text).toBe(0);
    expect(r.report.at(-2)).toContain('client-na was switched, but a later run left it out');
    expect(r.report.join('\n')).not.toContain('client-na was not switched');
  });

  it('a North American project that fails, in either stage, can be left out with --resume', async () => {
    const hint = `to end the switch without it, empty ${PROJECT}`;
    const hosting = await go({
      env: envNa(),
      vercel: { fail: { method: 'POST', path: /prj_na\/env$/, status: 500 } },
    });
    expect(hosting.code).toBe(1);
    expect(hosting.text).toMatch(/stopped at hosting: the target "client-na": Vercel answered 500/);
    expect(hosting.text).toContain(hint);
    const health = await go({ env: envNa(), status: (u) => (u.includes('//na.') ? 503 : 200) });
    expect(health.code).toBe(1);
    expect(health.text).toMatch(/stopped at health: the target "client-na" did not answer 200/);
    expect(health.text).toContain(hint);
    for (const [stopped, line] of [
      [hosting, 'client-na was not switched'],
      [health, 'client-na was switched, but a later run left it out'],
    ] as const) {
      const r = await go({ env: env(), argv: resume, cwd: stopped.cwd });
      expect(r.code, r.text).toBe(0);
      expect(r.report.at(-2)).toContain(line);
    }
  });
});

describe('standby:check and the region na', () => {
  let db: RegionScratch;
  beforeAll(async () => {
    db = await regionScratch();
    await db.sql(`insert into platform.plans (key, name) values ('standby_na', 'Standby')`);
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => db?.drop());

  const OPEN_OR_TENANTS = `${PROJECT} is not set, but region na is open or has tenants`;
  const KEYS = 'DATABASE_SECRET_KEYS is not set, but region na has tenants';

  /** The command with the scratch database as the only primary; the roles pass, or `items`. */
  async function check(more: Vars, items: string[] = []) {
    const lines: string[] = [];
    const code = await runCheck({
      env: {
        ...db.env,
        STANDBY_URLS: `main=${at('erp_migrator', 2, 's')}`,
        STANDBY_REPLICATOR_URLS: `main=${at('erp_replicator', 2, 's')}`,
        ...more,
      },
      pairItems: async () => items,
      log: (l: string) => lines.push(l),
    });
    expect(leaksOf(lines.join('\n'), PW)).toEqual([]);
    return { code, lines };
  }
  const ok = { code: 0, lines: ['standby:check ok main'] };
  // The job workers are optional targets of region `eu` without a project: never asked for here.
  const fails = (...items: string[]) => ({ code: 1, lines: ['standby:check ok main', ...items] });
  const PROJECT_SET = { [PROJECT]: 'prj_na' };
  const KEYS_SET = { DATABASE_SECRET_KEYS: 'the-ring' };

  it('closed and empty: passes with and without the variable', async () => {
    expect(await check({})).toEqual(ok);
    expect(await check(PROJECT_SET)).toEqual(ok);
  });

  it('open: asks for the project', async () => {
    await db.sql(`update platform.regions set open = true where id = 'na'`);
    try {
      expect(await check({})).toEqual(fails(OPEN_OR_TENANTS));
      expect(await check({ [PROJECT]: ' ' })).toEqual(fails(OPEN_OR_TENANTS));
      expect(await check(PROJECT_SET)).toEqual(ok);
    } finally {
      await db.sql(`update platform.regions set open = false where id = 'na'`);
    }
  });

  it.each(['na', 'ca'])(
    'closed with a tenant of %s: asks for the project and the keys',
    async (region) => {
      const id = newTenantId();
      // `tenants_place` (3002) puts a tenant into an accepting database of its region only.
      await db.sql(
        'insert into platform.databases (id, region) values ($1, $1) on conflict (id) do nothing',
        [region],
      );
      await db.sql(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       values ($1::uuid, 'Standby', $2, 'active', $3, 'main', 'standby_na')`,
        [id, `s${id.replaceAll('-', '').slice(-16)}`, region],
      );
      try {
        expect(await check({})).toEqual(fails(OPEN_OR_TENANTS, KEYS));
        expect(await check(PROJECT_SET)).toEqual(fails(KEYS));
        expect(await check(KEYS_SET)).toEqual(fails(OPEN_OR_TENANTS));
        expect(await check({ ...PROJECT_SET, ...KEYS_SET })).toEqual(ok);
      } finally {
        await db.sql('delete from platform.tenants where id = $1::uuid', [id]);
      }
    },
  );

  it('a primary that does not answer is named once; one that breaks later is named too', async () => {
    const gone = { MIGRATOR_PLATFORM_DATABASE_URL: at('erp_migrator', 1, 'x') };
    const both = { ...gone, MIGRATOR_TENANT_DATABASE_URL: at('erp_migrator', 1, 'x') };
    const item = 'main primary: not reachable or not readable (refused)';
    expect(await check(both, [item])).toEqual({ code: 1, lines: [item] });
    const later = await check(both);
    expect(later.code).toBe(1);
    expect(later.lines[1]).toMatch(/^the regions of the primary could not be read \(/);
  });
});
