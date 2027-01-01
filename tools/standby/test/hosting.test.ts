// The hosting stages of the switch-over (docs/design/part-31.md 2.7 stages 7 to 9, 2.8;
// tools/standby/hosting.mjs, after-switch.mjs): stages 7 to 9 run from a state file whose stages 1 to
// 6 are recorded as done, so no database is needed (every URL points at a refused address and every
// stage function and connector refuses). The driver vercel talks to a local stand-in of its REST
// calls (fake-vercel.ts); the command line of its fallback is recorded, never run; the health checks
// get an injected fetch. Nothing reaches Vercel.
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { commitChange, getTenantDb } from '../../../packages/db/src/index.ts';
import { connect } from '../../../packages/db/src/migrate.ts';
import { flipToOps } from '../../../packages/db/src/ops-reach.ts';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../packages/db/test/regions/two-regions.ts';
import { root as repoRoot } from '../../db/lib.mjs';
import { localUrl } from '../../db/regions-target.mjs';
import { parseRebuildArgs } from '../../jobs/rebuild.ts';
import { afterEnv, afterStage, parseAfterSwitch } from '../after-switch.mjs';
import { checkTargets, healthStage, prepareHosting, readTargets } from '../hosting.mjs';
import { DEFAULT_STATE_FILE, runSwitch, stagesFor } from '../switch.mjs';
import { FAKE_COMMIT, type FakeVercel, startFakeVercel } from './fake-vercel.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const url = (role: string, port: number, db: string) =>
  `postgres://${role}:pw-local@127.0.0.1:${port}/${db}?connect_timeout=2`;
/** A new value: the address of a role at the standby; its password must never be printed. */
const NEW_PW = 'new-standby-pw-4417';
const newUrl = (role: string, db: string) =>
  `postgres://${role}:${NEW_PW}@standby.example.test:5432/${db}`;
const TOKEN = 'vt-fake-token-90210';
const NAMES = ['platform', 'main', 'b'];
const VARIABLES = ['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL', 'TENANT_DATABASE_URL_B'];

function switchValues(target: string, role: string) {
  return {
    [`SWITCH_${target}_PLATFORM_DATABASE_URL`]: newUrl(role, 'sp'),
    [`SWITCH_${target}_TENANT_DATABASE_URL`]: newUrl(role, 'st'),
    [`SWITCH_${target}_TENANT_DATABASE_URL_B`]: newUrl(role, 'sb'),
  };
}

/** Three pairs (`b` makes TENANT_DATABASE_URL_* expand), every value of both targets set. */
function env(overrides: Record<string, string | undefined> = {}) {
  const map = (role: string, port: number) =>
    `platform=${url(role, port, 'sp')},main=${url(role, port, 'st')},b=${url(role, port, 'sb')}`;
  return {
    MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp_platform'),
    MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 1, 'erp_tenant'),
    MIGRATOR_TENANT_DATABASE_URL_B: url('erp_migrator', 1, 'erp_tenant_b'),
    STANDBY_URLS: map('erp_migrator', 2),
    STANDBY_REPLICATOR_URLS: map('erp_replicator', 2),
    ...switchValues('CLIENT', 'erp_client'),
    ...switchValues('ADMIN', 'erp_admin'),
    // The addresses of erp_ops have their own cases below.
    SWITCH_ADMIN_OPS: 'none',
    VERCEL_TOKEN: TOKEN,
    VERCEL_ORG_ID: 'team_test',
    VERCEL_CLIENT_PROJECT_ID: 'prj_client',
    VERCEL_ADMIN_PROJECT_ID: 'prj_admin',
    STANDBY_HOSTING_REGION: 'lhr1',
    APP_DOMAIN: 'example.test',
    ...overrides,
  };
}

const folders: string[] = [];
const servers: FakeVercel[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop();
});
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});
function folder(scripts?: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'standby-hosting-'));
  folders.push(dir);
  if (scripts) writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts }));
  return dir;
}
async function fake(options?: Parameters<typeof startFakeVercel>[0]) {
  const f = await startFakeVercel(options);
  servers.push(f);
  return f;
}

const DONE: Record<string, unknown> = {
  preflight: { dataUpTo: '2026-12-18T10:00:00.000Z', lagSeconds: 0, state: 'streaming' },
  fence: { result: 'fenced', ended: 0 },
  'final-beat': { seq: '3', dataUpTo: '2026-12-18T10:00:01.000Z', arrivedAfterSeconds: 0.1 },
  detach: { result: 'detached', slotLeft: 'erp_standby_x' },
  sequences: { owned: 0, unowned: 0, margin: 1000 },
  open: { result: 'opened', checked: ['erp_client', 'erp_admin', 'erp_ops'] },
};

/** A state file in `cwd` whose stages 1 to 6 of `mode` are done. */
function stagesDone(cwd: string, mode: 'disaster' | 'planned' = 'disaster') {
  const ids = stagesFor(mode).filter((id) => id !== 'report');
  const at = '2026-12-18T10:00:00.000Z';
  const state = {
    kind: 'standby-switch',
    version: 1,
    mode,
    names: NAMES,
    startedAt: at,
    dataUpTo: Object.fromEntries(NAMES.map((n) => [n, at])),
    stages: ids.map((id) => ({
      id,
      startedAt: at,
      finishedAt: at,
      ms: 100,
      result: Object.fromEntries(NAMES.map((n) => [n, DONE[id]])),
    })),
  };
  writeFileSync(join(cwd, DEFAULT_STATE_FILE), JSON.stringify(state));
}

type Stage = { id: string; status?: string; result: Record<string, Record<string, unknown>> };
const stateOf = (cwd: string) =>
  JSON.parse(readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8')) as { stages: Stage[] };
const stageOf = (cwd: string, id: string) => stateOf(cwd).stages.find((s) => s.id === id);

type Ran = { command: string; args: string[]; cwd?: string; env?: Record<string, string> };

/** A runner of commands that records them and answers `code` (by default 0). */
function runner(code: (r: Ran) => number = () => 0) {
  const ran: Ran[] = [];
  const run = async (command: string, args: string[], o: Omit<Ran, 'command' | 'args'> = {}) => {
    const r = { command, args, cwd: o.cwd, env: o.env };
    ran.push(r);
    return code(r);
  };
  return { ran, run };
}

/** A fetch of the health checks: `status(url, n)` answers the n-th request to `url`. */
function health(status: (url: string, n: number) => number = () => 200) {
  const asked: string[] = [];
  const healthFetch = async (u: string | URL) => {
    const s = String(u);
    asked.push(s);
    return new Response('{}', { status: status(s, asked.filter((a) => a === s).length) });
  };
  return { asked, healthFetch };
}

const RESUME = ['--disaster', '--resume', '--confirm', NAMES.join(',')];
const FAST = { deployPollMs: 1, healthIntervalMs: 5, healthMs: 2_000 };

async function run(
  argv: string[],
  o: {
    cwd: string;
    root?: string;
    env?: Record<string, string | undefined>;
    targets?: unknown[];
    hosting?: Record<string, unknown>;
    /** The database stages answer DONE instead of refusing. */
    pass?: boolean;
  },
) {
  const lines: string[] = [];
  const called: string[] = [];
  const refusing = Object.fromEntries(
    Object.keys(DONE).map((id) => [
      id,
      async () => {
        called.push(id);
        if (o.pass) return DONE[id];
        throw new Error(`the database stage ${id} may not run here`);
      },
    ]),
  );
  // Both sides of every pair are in one state (reach.slow.test.ts).
  refusing.states = async () => undefined;
  const code = await runSwitch({
    argv,
    env: o.env ?? env(),
    cwd: o.cwd,
    root: o.root ?? folder(),
    targets: o.targets ?? readTargets(),
    hosting: { healthFetch: health().healthFetch, ...o.hosting },
    stageFns: refusing,
    connect: () => {
      throw new Error('no connection may be opened here');
    },
    waits: FAST,
    log: (l: string) => lines.push(l),
  });
  return { code, lines, text: lines.join('\n'), called };
}

function assertNoValue(text: string, what: string) {
  expect(text, what).not.toContain(TOKEN);
  expect(text, what).not.toContain(NEW_PW);
  expect(text, what).not.toMatch(/postgres(ql)?:\/\//);
}

describe('targets.json', () => {
  it('lists client and admin on the driver vercel, as design 2.8', () => {
    const targets = readTargets();
    // `client-na` (part 31, 2.20) has its own cases in regions.test.ts.
    expect(targets.map((t: { name: string }) => t.name)).toEqual(['client', 'admin', 'client-na']);
    for (const t of targets.slice(0, 2)) {
      expect(t.driver).toBe('vercel');
      expect(t.variables).toEqual([
        'PLATFORM_DATABASE_URL',
        'TENANT_DATABASE_URL',
        'TENANT_DATABASE_URL_*',
      ]);
      expect(t.healthUrl).toBe(
        `https://${t.name === 'client' ? 'app' : 'admin'}.<domain>/api/health`,
      );
      expect(t.project).toBe(`VERCEL_${t.name.toUpperCase()}_PROJECT_ID`);
    }
  });

  it('gives a hosting project no connection of a role the fence lets in', () => {
    for (const role of ['erp_replicator', 'erp_migrator', 'erp_backup']) {
      const wrong = env({ SWITCH_ADMIN_TENANT_DATABASE_URL_B: url(role, 3, 'sb') });
      let message = '';
      try {
        prepareHosting(readTargets(), wrong);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toMatch(`SWITCH_ADMIN_TENANT_DATABASE_URL_B connects as ${role}`);
      assertNoValue(message, role);
    }
  });

  it('reads the role as the driver does: a name written with an escape, a user in the query (review)', () => {
    const written = newUrl('erp_client', 'sb');
    for (const [value, role] of [
      [newUrl('erp%5Fmigrator', 'sb'), 'erp_migrator'],
      [newUrl('%65rp_replicator', 'sb'), 'erp_replicator'],
      [`${written}?user=erp_backup`, 'erp_backup'],
      [`${written}?sslmode=require&user=erp_migrator`, 'erp_migrator'],
    ]) {
      let message = '';
      try {
        prepareHosting(readTargets(), env({ SWITCH_CLIENT_TENANT_DATABASE_URL: value }));
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message, value).toMatch(`SWITCH_CLIENT_TENANT_DATABASE_URL connects as ${role};`);
      assertNoValue(message, value);
    }
    // An application role stays accepted, whatever else its URL carries.
    const fine = env({ SWITCH_CLIENT_TENANT_DATABASE_URL: `${written}?sslmode=require` });
    expect(prepareHosting(readTargets(), fine).targets).toHaveLength(2);
  });

  it('expands the wildcard to the tenant databases and <domain> to APP_DOMAIN', () => {
    const { targets, region } = prepareHosting(readTargets(), env());
    expect(region).toBe('lhr1');
    expect(targets[0]).toMatchObject({
      name: 'client',
      driver: 'vercel',
      projectId: 'prj_client',
      healthUrl: 'https://app.example.test/api/health',
    });
    expect(Object.keys(targets[1].variables)).toEqual(VARIABLES);
    expect(targets[1].variables.TENANT_DATABASE_URL_B).toBe(newUrl('erp_admin', 'sb'));
  });

  it('refuses malformed targets naming what is wrong', () => {
    const ok = {
      name: 'client',
      driver: 'manual',
      healthUrl: 'https://x.test/api/health',
      variables: ['A'],
    };
    for (const [targets, why] of [
      [[{ ...ok, name: 'Client' }], /no name matching/],
      [[ok, ok], /listed twice/],
      [[{ ...ok, driver: 'ssh' }], /no driver of vercel, manual, local/],
      [[{ ...ok, variables: [] }], /no list of variables/],
      [[{ ...ok, variables: ['a-b'] }], /not an upper-case name/],
      [[{ ...ok, healthUrl: 'ftp://x' }], /no http\(s\) healthUrl/],
    ] as const) {
      expect(() => checkTargets(targets as unknown[])).toThrow(why);
    }
  });
});

describe('the driver vercel against the stand-in', () => {
  it('sets the variables for production on both projects, then one deployment each in the region', async () => {
    const api = await fake();
    const cwd = folder();
    stagesDone(cwd);
    const root = folder({ 'jobs:rebuild': 'tsx tools/jobs/rebuild.ts' });
    const cmd = runner();
    const h = health();
    const r = await run(RESUME, {
      cwd,
      root,
      hosting: { vercelBaseUrl: api.url, run: cmd.run, healthFetch: h.healthFetch },
    });
    expect(r.code, r.text).toBe(0);
    expect(r.called).toEqual([]);
    for (const call of api.calls) {
      expect(call.authorization).toBe(`Bearer ${TOKEN}`);
      expect(call.query.teamId).toBe('team_test');
    }
    // The client's target is done before the admin's starts: its deployment is ready first.
    const clientReady = api.calls.findIndex(
      (c) => c.method === 'GET' && c.path === '/v13/deployments/dpl_new_1',
    );
    const adminFirst = api.calls.findIndex((c) => c.path === '/v10/projects/prj_admin/env');
    expect(clientReady).toBeGreaterThan(0);
    expect(adminFirst).toBeGreaterThan(clientReady);
    for (const [project, target] of [
      ['prj_client', 'CLIENT'],
      ['prj_admin', 'ADMIN'],
    ] as const) {
      const envCalls = api.calls.filter((c) => c.path === `/v10/projects/${project}/env`);
      expect(envCalls.map((c) => c.method)).toEqual(['POST', 'POST', 'POST']);
      expect(envCalls.map((c) => c.query.upsert)).toEqual(['true', 'true', 'true']);
      expect(envCalls.map((c) => c.body)).toEqual(
        VARIABLES.map((key) => ({
          key,
          value: env()[`SWITCH_${target}_${key}` as keyof ReturnType<typeof env>],
          type: 'encrypted',
          target: ['production'],
        })),
      );
      const region = api.calls.find(
        (c) => c.method === 'PATCH' && c.path === `/v9/projects/${project}`,
      );
      expect(region?.body).toEqual({ resourceConfig: { functionDefaultRegions: ['lhr1'] } });
      const deploys = api.calls.filter(
        (c) =>
          c.method === 'POST' &&
          c.path === '/v13/deployments' &&
          (c.body as { project: string }).project === project,
      );
      expect(deploys).toHaveLength(1);
      expect(deploys[0]?.body).toEqual({
        name: `erp-${project}`,
        project,
        deploymentId: `dpl_prod_${project}`,
        target: 'production',
      });
      // The variables are set before the deployment is made.
      expect(api.calls.indexOf(envCalls[2] as never)).toBeLessThan(
        api.calls.indexOf(deploys[0] as never),
      );
    }
    expect(api.calls.filter((c) => c.path.endsWith('/cancel'))).toEqual([]);
    const hosting = stageOf(cwd, 'hosting');
    expect(hosting?.status).toBeUndefined();
    for (const name of ['client', 'admin']) {
      expect(hosting?.result[name]).toMatchObject({
        result: 'deployed',
        via: 'api',
        region: 'lhr1',
      });
    }
    expect(
      stateOf(cwd)
        .stages.map((s) => s.id)
        .slice(-4),
    ).toEqual(['hosting', 'after', 'health', 'report']);
    expect(h.asked.sort()).toEqual([
      'https://admin.example.test/api/health',
      'https://app.example.test/api/health',
    ]);
    // Both rebuilds ran with the new settings; the folder's package.json has no feed:reset.
    expect(cmd.ran.map((c) => [c.command, ...c.args].join(' '))).toEqual([
      'pnpm jobs:rebuild',
      'pnpm jobs:rebuild --staff',
    ]);
    // The staff rebuild writes as erp_admin, whose address is the target admin's.
    expect(cmd.ran[1]?.env.ADMIN_TENANT_DATABASE_URL).toBe(newUrl('erp_admin', 'st'));
    const runEnv = cmd.ran[0]?.env ?? {};
    expect(runEnv.CLIENT_PLATFORM_DATABASE_URL).toBe(newUrl('erp_client', 'sp'));
    expect(runEnv.ADMIN_TENANT_DATABASE_URL_B).toBe(newUrl('erp_admin', 'sb'));
    expect(runEnv.PLATFORM_DATABASE_URL).toBe(newUrl('erp_client', 'sp'));
    // A command that writes as erp_migrator (feed:reset) reaches the new primaries too.
    expect(runEnv).toMatchObject({
      MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 2, 'sp'),
      MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 2, 'st'),
      MIGRATOR_TENANT_DATABASE_URL_B: url('erp_migrator', 2, 'sb'),
    });
    expect(cmd.ran[0]?.cwd).toBe(root);
    expect(stageOf(cwd, 'after')?.result).toEqual({
      'jobs:rebuild': { result: 'ran', seconds: expect.any(Number) },
      'jobs:rebuild --staff': { result: 'ran', seconds: expect.any(Number) },
      'feed:reset -- --all': { result: 'skipped', reason: 'package.json has no script feed:reset' },
    });
    expect(r.text).toMatch(/hosting client: deployed in lhr1 \(api\)/);
    assertNoValue(r.text, 'the output');
    assertNoValue(readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8'), 'the state file');
  });

  for (const [label, fail, what] of [
    [
      'a 401 on a variable',
      { method: 'POST', path: /\/env$/, status: 401 },
      'Vercel answered 401 to POST /v10/projects/prj_client/env',
    ],
    [
      'a 500 on the deployment',
      { method: 'POST', path: /^\/v13\/deployments$/, status: 500 },
      'Vercel answered 500 to POST /v13/deployments',
    ],
  ] as const) {
    it(`${label} stops the stage with a clean message, and --resume runs it again`, async () => {
      const api = await fake({ fail });
      const cwd = folder();
      stagesDone(cwd);
      const r = await run(RESUME, { cwd, hosting: { vercelBaseUrl: api.url } });
      expect(r.code).toBe(1);
      expect(r.text).toContain(
        `standby:switch stopped at hosting: the target "client": ${what}: refused`,
      );
      expect(r.lines.at(-1)).toMatch(/run again with --resume$/);
      assertNoValue(r.text, 'the output');
      expect(stateOf(cwd).stages.at(-1)?.id).toBe('open');
      expect(
        api.calls.some((c) => c.query.projectId === 'prj_admin' || c.path.includes('prj_admin')),
      ).toBe(false);

      const again = await run(RESUME, { cwd, hosting: { vercelBaseUrl: api.url } });
      expect(again.code, again.text).toBe(0);
      expect(stateOf(cwd).stages.at(-1)?.id).toBe('report');
    });
  }

  it('deploys with the pinned command line from a checkout in the region when the API places it elsewhere', async () => {
    const api = await fake({ placeIn: (p) => (p === 'prj_admin' ? ['fra1'] : undefined) });
    const cwd = folder();
    stagesDone(cwd);
    const root = folder();
    const cmd = runner();
    const r = await run(RESUME, { cwd, root, hosting: { vercelBaseUrl: api.url, run: cmd.run } });
    expect(r.code, r.text).toBe(0);
    expect(
      api.calls.filter((c) => c.path.endsWith('/cancel')).map((c) => [c.method, c.path]),
    ).toEqual([['PATCH', '/v12/deployments/dpl_new_2/cancel']]);
    const shown = cmd.ran.map((c) => [c.command, ...c.args].join(' '));
    const checkout = cmd.ran
      .find((c) => c.args.includes('worktree') && c.args.includes('add'))
      ?.args.at(-2);
    expect(checkout).toMatch(/erp-standby-deploy-/);
    const node = process.execPath;
    expect(shown).toEqual([
      `git -C ${root} cat-file -e ${FAKE_COMMIT}^{commit}`,
      `git -C ${root} worktree add --detach ${checkout} ${FAKE_COMMIT}`,
      `${node} ${join(root, 'tools/deploy/regions.mjs')} --region lhr1 --root ${checkout}`,
      'pnpm install --frozen-lockfile',
      `pnpm dlx vercel@68.9.0 pull --yes --environment=production --token=${TOKEN}`,
      `pnpm dlx vercel@68.9.0 build --prod --token=${TOKEN}`,
      `pnpm dlx vercel@68.9.0 deploy --prebuilt --prod --token=${TOKEN}`,
      `git -C ${root} worktree remove --force ${checkout}`,
    ]);
    for (const c of cmd.ran.filter((x) => x.args[0] === 'dlx')) {
      expect(c.cwd).toBe(checkout);
      expect(c.env?.VERCEL_PROJECT_ID).toBe('prj_admin');
      expect(JSON.stringify(c.env)).not.toMatch(/postgres:|_URLS|VERCEL_TOKEN/);
      expect(c.env?.VERCEL_ORG_ID).toBe('team_test');
    }
    expect(existsSync(String(checkout))).toBe(false);
    expect(stageOf(cwd, 'hosting')?.result.admin).toMatchObject({
      result: 'deployed',
      via: 'cli',
      region: 'lhr1',
      commit: FAKE_COMMIT,
      cancelled: 'dpl_new_2',
    });
    expect(stageOf(cwd, 'hosting')?.result.client).toMatchObject({ via: 'api' });
    expect(r.text).toContain('--token=***');
    assertNoValue(r.text, 'the output');
  });

  it('fetches a production commit the checkout lacks without making the clone shallow', async () => {
    const api = await fake({ placeIn: () => ['fra1'] });
    const cwd = folder();
    stagesDone(cwd);
    const root = folder();
    const cmd = runner((c) => (c.args.includes('cat-file') ? 1 : 0));
    const r = await run(RESUME, { cwd, root, hosting: { vercelBaseUrl: api.url, run: cmd.run } });
    expect(r.code, r.text).toBe(0);
    const fetches = cmd.ran
      .filter((c) => c.args.includes('fetch'))
      .map((c) => [c.command, ...c.args].join(' '));
    expect(fetches).toEqual([
      `git -C ${root} fetch origin ${FAKE_COMMIT}`,
      `git -C ${root} fetch origin ${FAKE_COMMIT}`,
    ]);
  });

  it('a failing command of the fallback stops the stage; a deployment without a commit is refused', async () => {
    const api = await fake({ placeIn: () => ['fra1'] });
    const cwd = folder();
    stagesDone(cwd);
    const cmd = runner((c) => (c.args.includes('build') ? 1 : 0));
    const r = await run(RESUME, { cwd, hosting: { vercelBaseUrl: api.url, run: cmd.run } });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/pnpm dlx vercel@68\.9\.0 build --prod --token=\*\*\* exited with 1/);
    // The checkout is removed whatever happened.
    expect(cmd.ran.at(-1)?.args.slice(2, 4)).toEqual(['worktree', 'remove']);
    assertNoValue(r.text, 'the output');

    const none = await fake({ placeIn: () => ['fra1'], commit: null });
    const cwd2 = folder();
    stagesDone(cwd2);
    const r2 = await run(RESUME, {
      cwd: cwd2,
      hosting: { vercelBaseUrl: none.url, run: runner().run },
    });
    expect(r2.code).toBe(1);
    expect(r2.text).toMatch(/names no commit to deploy again/);
  });
});

describe('the refusal before stage 1', () => {
  it('names every missing SWITCH_ value and Vercel secret, never a value, and starts nothing', async () => {
    const cwd = folder();
    const r = await run(['--disaster', '--confirm', NAMES.join(',')], {
      cwd,
      env: env({
        SWITCH_ADMIN_TENANT_DATABASE_URL_B: undefined,
        SWITCH_CLIENT_TENANT_DATABASE_URL: '',
        VERCEL_ORG_ID: undefined,
      }),
    });
    expect(r.code).toBe(1);
    expect(r.called).toEqual([]);
    expect(r.text).toMatch(
      /standby:switch refused: the hosting targets are refused: these variables are not set: /,
    );
    for (const name of [
      'SWITCH_ADMIN_TENANT_DATABASE_URL_B',
      'SWITCH_CLIENT_TENANT_DATABASE_URL',
      'VERCEL_ORG_ID',
    ]) {
      expect(r.text).toContain(name);
    }
    expect(r.text).not.toContain('SWITCH_CLIENT_PLATFORM_DATABASE_URL');
    assertNoValue(r.text, 'the refusal');
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
  });

  for (const [label, over, argv, why] of [
    ['no APP_DOMAIN', { APP_DOMAIN: undefined }, [], /not set: APP_DOMAIN/],
    [
      'a region of capitals',
      { STANDBY_HOSTING_REGION: 'LHR1' },
      [],
      /STANDBY_HOSTING_REGION is not a hosting region/,
    ],
    ['no region', { STANDBY_HOSTING_REGION: undefined }, [], /not set: STANDBY_HOSTING_REGION/],
    [
      'an unknown driver',
      {},
      ['--driver', 'ssh'],
      /--driver "ssh" is not one of vercel, manual, local/,
    ],
    [
      'the driver local without a caller',
      {},
      ['--driver', 'local'],
      /the driver local needs a caller/,
    ],
  ] as const) {
    it(`refuses ${label}, also when only the plan is asked`, async () => {
      for (const extra of [[], ['--confirm', NAMES.join(',')]]) {
        const cwd = folder();
        const r = await run(['--planned', ...argv, ...extra], {
          cwd,
          env: env({
            ...over,
            STANDBY_SOURCE_URLS: `platform=${url('r', 1, 'p')},main=${url('r', 1, 'm')},b=${url('r', 1, 'b')}`,
          }),
        });
        expect(r.code).toBe(1);
        expect(r.text).toMatch(why);
        expect(r.called).toEqual([]);
        expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
      }
    });
  }

  it('refuses a malformed STANDBY_AFTER_SWITCH before stage 1', async () => {
    const cwd = folder();
    const r = await run(['--disaster', '--confirm', NAMES.join(',')], {
      cwd,
      env: env({ STANDBY_AFTER_SWITCH: 'jobs:rebuild,$(true)' }),
    });
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/standby:switch refused: .*not a package script name/);
    expect(r.called).toEqual([]);
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);
  });

  it('the command line refuses --driver local: it has no caller to pass the function', () => {
    let out = '';
    let status = 0;
    try {
      execFileSync(
        'pnpm',
        ['exec', 'tsx', 'tools/standby/switch.mjs', '--disaster', '--driver', 'local'],
        {
          env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env() },
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
    } catch (e) {
      const err = e as { status: number; stdout: string };
      status = err.status;
      out = err.stdout;
    }
    expect(status).toBe(1);
    expect(out).toMatch(/the driver local needs a caller/);
    assertNoValue(out, 'the command line');
  });
});

describe('the function region of a planned switch (TS7AS11a)', () => {
  const planned = ['--planned', '--confirm', NAMES.join(',')];
  const regionEnv = (region: string) =>
    env({
      STANDBY_HOSTING_REGION: region,
      STANDBY_SOURCE_URLS: `platform=${url('r', 1, 'p')},main=${url('r', 1, 'm')},b=${url('r', 1, 'b')}`,
    });
  const go = (api: FakeVercel, region: string, argv = planned, cwd = folder()) =>
    run(argv, { cwd, env: regionEnv(region), hosting: { vercelBaseUrl: api.url }, pass: true });
  const changes = (api: FakeVercel) => api.calls.filter((c) => c.method !== 'GET');

  it('a switch to lhr1 and the switch back end in the region of apps/*/vercel.json', async () => {
    const api = await fake();
    const there = await go(api, 'lhr1');
    expect(there.code, there.text).toBe(0);
    for (const p of ['prj_client', 'prj_admin']) expect(api.production(p)).toEqual(['lhr1']);

    // The switch back with the first switch's value still set: refused, nothing called or changed.
    const before = changes(api).length;
    const cwd = folder();
    const wrong = await go(api, 'lhr1', planned, cwd);
    expect(wrong.code).toBe(1);
    expect(wrong.called).toEqual([]);
    expect(wrong.text).toMatch(
      /standby:switch refused: the target "client" already runs in lhr1, the value of STANDBY_HOSTING_REGION/,
    );
    expect(changes(api)).toHaveLength(before);
    expect(existsSync(join(cwd, DEFAULT_STATE_FILE))).toBe(false);

    const back = await go(api, 'fra1');
    expect(back.code, back.text).toBe(0);
    for (const app of ['client', 'admin']) {
      const file = new URL(`../../../apps/${app}/vercel.json`, import.meta.url);
      const { regions } = JSON.parse(readFileSync(file, 'utf8'));
      expect(regions).toEqual(['fra1']);
      expect(api.production(`prj_${app}`)).toEqual(regions);
      const set = api.calls.filter((c) => c.path === `/v9/projects/prj_${app}`).at(-1);
      expect(set?.body).toEqual({ resourceConfig: { functionDefaultRegions: regions } });
    }
  });

  it('one project already there is enough to refuse, also on --dry-run', async () => {
    const api = await fake({ regions: (p) => [p === 'prj_admin' ? 'lhr1' : 'fra1'] });
    const r = await go(api, 'lhr1');
    expect([r.code, r.called]).toEqual([1, []]);
    expect(r.text).toMatch(/the target "admin" already runs in lhr1/);
    const dry = await go(api, 'lhr1', ['--planned', '--dry-run']);
    expect(dry.code).toBe(1);
    expect(dry.text).toMatch(/--dry-run hosting: the target "admin" already runs in lhr1/);
    expect(dry.lines.at(-1)).toMatch(
      /the switch would be refused \(hosting\); nothing was changed$/,
    );
    expect((await go(api, 'arn1', ['--planned', '--dry-run'])).code).toBe(0);
    expect(changes(api)).toEqual([]);
  });

  it('an error of the API refuses; an answer without regions prints a line and goes on', async () => {
    for (const path of [/^\/v7\/deployments$/, /^\/v13\/deployments\/dpl_prod/]) {
      const api = await fake({ fail: { method: 'GET', path, status: 500 } });
      const r = await go(api, 'lhr1');
      expect([r.code, r.called]).toEqual([1, []]);
      expect(r.text).toMatch(/standby:switch refused: Vercel answered 500 to GET/);
      assertNoValue(r.text, 'the refusal');
    }
    const api = await fake({ regions: () => undefined });
    const r = await go(api, 'lhr1');
    expect(r.code, r.text).toBe(0);
    expect(r.text).toMatch(
      /hosting client: Vercel names no region .* STANDBY_HOSTING_REGION \(lhr1\)/,
    );
  });

  it('a disaster switch, a resume, a plan and another driver never ask', async () => {
    const api = await fake({ regions: () => ['lhr1'] });
    const plan = await go(api, 'lhr1', ['--planned']);
    expect(plan.lines.at(-1)).toMatch(/nothing was changed; run again with --confirm/);
    await go(api, 'lhr1', [...planned, '--driver', 'manual']);
    expect(api.calls).toEqual([]);
    const cwd = folder();
    stagesDone(cwd, 'planned');
    const resumed = await go(api, 'lhr1', ['--planned', '--resume', ...planned.slice(1)], cwd);
    expect(resumed.code, resumed.text).toBe(0);
    const disaster = await go(api, 'lhr1', ['--disaster', ...planned.slice(1)]);
    expect(disaster.code, disaster.text).toBe(0);
    expect(disaster.called[0]).toBe('preflight');
  });
});

describe('the drivers manual and local', () => {
  it('manual prints the names to set and the redeploy, waits, and --resume goes on', async () => {
    const cwd = folder();
    stagesDone(cwd);
    const first = await run([...RESUME, '--driver', 'manual'], { cwd });
    expect(first.code).toBe(1);
    for (const target of ['client', 'admin']) {
      expect(first.text).toContain(
        `hosting ${target} (manual): set ${VARIABLES.join(', ')} on its host`,
      );
      expect(first.text).toContain(
        `hosting ${target} (manual): then redeploy the commit now in production in lhr1`,
      );
    }
    expect(first.lines.at(-1)).toMatch(
      /^standby:switch: waiting for the operator after hosting .*run again with --resume$/,
    );
    assertNoValue(first.text, 'the manual lines');
    const hosting = stageOf(cwd, 'hosting');
    expect(hosting?.status).toBe('waiting');
    expect(hosting?.result.client).toEqual({ result: 'waiting', variables: VARIABLES });
    expect(stateOf(cwd).stages.at(-1)?.id).toBe('hosting');

    const second = await run([...RESUME, '--driver', 'manual'], { cwd });
    expect(second.code, second.text).toBe(0);
    expect(second.text).not.toContain('(manual): set');
    expect(
      stateOf(cwd)
        .stages.map((s) => s.id)
        .slice(-4),
    ).toEqual(['hosting', 'after', 'health', 'report']);
  });

  it('local receives the new variables of each target', async () => {
    const cwd = folder();
    stagesDone(cwd, 'planned');
    const got: [string, Record<string, string>, unknown][] = [];
    const local = async (
      target: { name: string },
      variables: Record<string, string>,
      o: { region?: string },
    ) => {
      got.push([target.name, variables, o.region]);
    };
    const r = await run(
      ['--planned', '--resume', '--confirm', NAMES.join(','), '--driver', 'local'],
      {
        cwd,
        env: env({
          STANDBY_SOURCE_URLS: `platform=${url('r', 1, 'p')},main=${url('r', 1, 'm')},b=${url('r', 1, 'b')}`,
        }),
        hosting: { local },
      },
    );
    expect(r.code, r.text).toBe(0);
    expect(got).toEqual([
      [
        'client',
        Object.fromEntries(
          VARIABLES.map((v) => [v, env()[`SWITCH_CLIENT_${v}` as 'VERCEL_TOKEN']]),
        ),
        'lhr1',
      ],
      [
        'admin',
        Object.fromEntries(VARIABLES.map((v) => [v, env()[`SWITCH_ADMIN_${v}` as 'VERCEL_TOKEN']])),
        'lhr1',
      ],
    ]);
    expect(stageOf(cwd, 'hosting')?.result.admin).toEqual({
      result: 'applied',
      variables: VARIABLES,
    });
    // The pause of a planned switch runs until the hosting points at the standby.
    expect(r.text).toMatch(/the platform paused [0-9.]+ s \(fence to hosting\)/);
  });

  it('without targets the three stages are recorded skipped', async () => {
    const cwd = folder();
    stagesDone(cwd);
    const r = await run(RESUME, { cwd, targets: [] });
    expect(r.code, r.text).toBe(0);
    const stages = stateOf(cwd).stages;
    for (const id of ['hosting', 'after', 'health']) {
      expect(stages.find((s) => s.id === id)).toMatchObject({ status: 'skipped', result: {} });
    }
  });
});

describe('the after-commands', () => {
  const prepared = [
    { name: 'client', variables: { PLATFORM_DATABASE_URL: 'postgres://c@new/p' } },
    { name: 'admin', variables: { PLATFORM_DATABASE_URL: 'postgres://a@new/p' } },
  ];

  it('run only the scripts package.json has, with the new settings', async () => {
    const check = `node -e "process.exit(process.env.PLATFORM_DATABASE_URL === 'postgres://c@new/p' && process.env.ADMIN_PLATFORM_DATABASE_URL === 'postgres://a@new/p' ? 0 : 3)" --`;
    const root = folder({ 'jobs:rebuild': check });
    const lines: string[] = [];
    const result = await afterStage(prepared, {
      env: { ...process.env, STANDBY_AFTER_SWITCH: '' },
      root,
      log: (l: string) => lines.push(l),
    });
    expect(result).toEqual({
      'jobs:rebuild': { result: 'ran', seconds: expect.any(Number) },
      'jobs:rebuild --staff': { result: 'ran', seconds: expect.any(Number) },
      'feed:reset -- --all': { result: 'skipped', reason: 'package.json has no script feed:reset' },
    });
    expect(lines).toContain(
      'after: feed:reset -- --all skipped (package.json has no script feed:reset)',
    );
  });

  it('a failing command stops the stage', async () => {
    const root = folder({
      'jobs:rebuild': 'node -e "process.exit(4)"',
      'feed:reset': 'node -e ""',
    });
    const cmd = runner((c) => (c.args[0] === 'jobs:rebuild' ? 4 : 0));
    await expect(
      afterStage(prepared, { env: {}, root, run: cmd.run, log: () => {} }),
    ).rejects.toThrow(/pnpm jobs:rebuild exited with 4/);
    expect(cmd.ran.map((c) => c.args[0])).toEqual(['jobs:rebuild']);
  });

  it('the default names every rebuild the command knows, with options it takes', () => {
    const rebuilds = parseAfterSwitch(undefined).filter((c) => c.script === 'jobs:rebuild');
    // The queue is not copied (STANDBY_SKIP): the pointers of both roles are written again.
    expect(rebuilds.map((c) => parseRebuildArgs(c.args).staff)).toEqual([false, true]);
  });

  it('reads STANDBY_AFTER_SWITCH as scripts and arguments and refuses anything else', () => {
    expect(parseAfterSwitch(undefined)).toEqual([
      { entry: 'jobs:rebuild', script: 'jobs:rebuild', args: [] },
      { entry: 'jobs:rebuild --staff', script: 'jobs:rebuild', args: ['--staff'] },
      { entry: 'feed:reset -- --all', script: 'feed:reset', args: ['--', '--all'] },
    ]);
    expect(parseAfterSwitch(' a:b ,c --x ')).toEqual([
      { entry: 'a:b', script: 'a:b', args: [] },
      { entry: 'c --x', script: 'c', args: ['--x'] },
    ]);
    expect(() => parseAfterSwitch('$(true)')).toThrow(/not a package script name/);
    expect(afterEnv(prepared, {}).PLATFORM_DATABASE_URL).toBe('postgres://c@new/p');
    // The operator's own migrator URL still names the old primary.
    const old = { MIGRATOR_PLATFORM_DATABASE_URL: 'postgres://m@old/p' };
    const now = { MIGRATOR_PLATFORM_DATABASE_URL: 'postgres://m@new/p' };
    expect(afterEnv(prepared, old, now)).toMatchObject(now);
  });
});

describe('the health stage', () => {
  const targets = [
    { name: 'client', healthUrl: 'https://app.example.test/api/health' },
    { name: 'admin', healthUrl: 'https://admin.example.test/api/health' },
  ];

  it('passes once every target answers 200', async () => {
    const h = health((u, n) => (u.includes('admin') && n < 3 ? 503 : 200));
    const result = await healthStage(targets, {
      fetch: h.healthFetch,
      waits: { healthMs: 2_000, healthIntervalMs: 5 },
    });
    expect(result.client).toMatchObject({ result: 'healthy' });
    expect(result.admin).toMatchObject({ result: 'healthy' });
    expect(h.asked.filter((u) => u.includes('admin'))).toHaveLength(3);
  });

  it('fails after its limit, and stops the switch there', async () => {
    const h = health((u) => (u.includes('admin') ? 503 : 200));
    await expect(
      healthStage(targets, {
        fetch: h.healthFetch,
        waits: { healthMs: 100, healthIntervalMs: 10 },
      }),
    ).rejects.toThrow(/the target "admin" did not answer 200 within 0.1 s \(last: answer 503\)/);

    const cwd = folder();
    stagesDone(cwd);
    const r = await run([...RESUME, '--driver', 'manual'], { cwd });
    expect(r.code).toBe(1);
    const failing = health(() => 502);
    const lines: string[] = [];
    const code = await runSwitch({
      argv: RESUME,
      env: env(),
      cwd,
      root: folder(),
      targets: readTargets(),
      hosting: { healthFetch: failing.healthFetch },
      waits: { healthMs: 50, healthIntervalMs: 10 },
      log: (l: string) => lines.push(l),
    });
    expect(code).toBe(1);
    expect(lines.join('\n')).toMatch(
      /stopped at health: the target "(client|admin)" did not answer 200 within 0.05 s/,
    );
    expect(stateOf(cwd).stages.at(-1)?.id).toBe('after');
  });

  it('asks the real address with the default fetch', async () => {
    let n = 0;
    const server = createServer((_req, res) => {
      n += 1;
      res.writeHead(n < 2 ? 503 : 200);
      res.end();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const { port } = server.address() as AddressInfo;
      const result = await healthStage(
        [{ name: 'client', healthUrl: `http://127.0.0.1:${port}/api/health` }],
        { waits: { healthMs: 2_000, healthIntervalMs: 5 } },
      );
      expect(result.client).toMatchObject({ result: 'healthy' });
      expect(n).toBe(2);
    } finally {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
  });
});

// T12HS15c: the addresses of erp_ops go along with a switch, all or none of them.
describe('the addresses of erp_ops (opsVariables of admin)', () => {
  const OPS = ['OPS_PLATFORM_DATABASE_URL', 'OPS_TENANT_DATABASE_URL', 'OPS_TENANT_DATABASE_URL_B'];
  const SWITCH_OPS = OPS.map((name) => `SWITCH_ADMIN_${name}`);
  const values = Object.fromEntries(
    OPS.map((name, i) => [`SWITCH_ADMIN_${name}`, newUrl('erp_ops', ['sp', 'st', 'sb'][i] ?? '')]),
  );
  /** Every other value set; of erp_ops what `more` says. */
  const envOps = (more: Record<string, string | undefined> = {}) =>
    env({ SWITCH_ADMIN_OPS: undefined, ...more });
  const adminOf = (e: ReturnType<typeof env>, mode?: 'planned' | 'disaster') => {
    const lines: string[] = [];
    const prepared = prepareHosting(readTargets(), e, {
      mode,
      log: (l: string) => lines.push(l),
    });
    const admin = prepared.targets.find((t: { name: string }) => t.name === 'admin');
    return { prepared, variables: admin?.variables as Record<string, string>, lines };
  };
  const refusal = (e: ReturnType<typeof env>, mode?: 'planned' | 'disaster') => {
    let message = '';
    try {
      adminOf(e, mode);
    } catch (error) {
      message = (error as Error).message;
    }
    assertNoValue(message, 'the refusal');
    return message;
  };

  it('only admin lists them, in a second list; a target that does otherwise is refused', () => {
    const lists = readTargets().map((t: { name: string; opsVariables?: string[] }) => [
      t.name,
      t.opsVariables,
    ]);
    const expected = [OPS[0], OPS[1], 'OPS_TENANT_DATABASE_URL_*'];
    expect(lists).toEqual([
      ['client', undefined],
      ['admin', expected],
      ['client-na', undefined],
    ]);
    const [client, admin] = readTargets();
    for (const [target, why] of [
      [{ ...client, opsVariables: expected }, /"client" has opsVariables; only "admin" may/],
      [{ ...client, variables: [OPS[1]] }, /"client" lists OPS_TENANT_DATABASE_URL outside/],
      [{ ...admin, variables: ['OPS_TENANT_DATABASE_URL_*'] }, /outside opsVariables/],
      [{ ...admin, opsVariables: [] }, /are not a list of OPS_ address variables/],
      [{ ...admin, opsVariables: ['TENANT_DATABASE_URL'] }, /are not a list of OPS_/],
    ] as const) {
      expect(() => prepareHosting([target], envOps(values))).toThrow(why);
    }
  });

  it('all there: written with the others, in a planned and in a disaster switch', () => {
    for (const mode of ['planned', 'disaster'] as const) {
      const { prepared, variables } = adminOf(envOps(values), mode);
      expect(Object.keys(variables)).toEqual([...VARIABLES, ...OPS]);
      expect(variables.OPS_TENANT_DATABASE_URL_B).toBe(newUrl('erp_ops', 'sb'));
      expect(Object.keys(prepared.targets[0].variables)).toEqual(VARIABLES);
      expect(prepared.opsLeft).toEqual({});
    }
  });

  it('some there: refused in both modes, the missing ones named and no other', () => {
    const some = envOps({
      ...values,
      [SWITCH_OPS[0] as string]: undefined,
      [SWITCH_OPS[2] as string]: '',
    });
    for (const mode of ['planned', 'disaster'] as const) {
      const message = refusal(some, mode);
      expect(message).toContain(`not set: ${SWITCH_OPS[0]}, ${SWITCH_OPS[2]};`);
      expect(message).not.toContain(`${SWITCH_OPS[1]},`);
    }
  });

  it('none there: a planned switch is refused with their names, unless SWITCH_ADMIN_OPS=none', () => {
    for (const message of [refusal(envOps(), 'planned'), refusal(envOps())]) {
      expect(message).toContain(`not set: ${SWITCH_OPS.join(', ')} (`);
      expect(message).toContain('set SWITCH_ADMIN_OPS=none');
    }
    const none = adminOf(envOps({ SWITCH_ADMIN_OPS: 'none' }), 'planned');
    expect(Object.keys(none.variables)).toEqual(VARIABLES);
    expect(none.prepared.opsLeft).toEqual({});
    // Beside a value, or with another word, it says nothing clear.
    for (const mode of ['planned', 'disaster'] as const) {
      expect(refusal(envOps({ ...values, SWITCH_ADMIN_OPS: 'none' }), mode)).toContain(
        `SWITCH_ADMIN_OPS is "none", but ${SWITCH_OPS.join(', ')} is set`,
      );
      expect(refusal(envOps({ SWITCH_ADMIN_OPS: NEW_PW }), mode)).toContain(
        'SWITCH_ADMIN_OPS is neither empty nor "none"',
      );
    }
  });

  it('none there: a disaster switch goes on; its report and its last line name them', async () => {
    const cwd = folder();
    const r = await run(['--disaster', '--confirm', NAMES.join(','), '--driver', 'local'], {
      cwd,
      env: envOps(),
      pass: true,
      hosting: { local: async () => {} },
    });
    expect(r.code, r.text).toBe(0);
    assertNoValue(r.text, 'the lines');
    const report = r.text.slice(r.text.indexOf('standby:switch report:'));
    expect(report).toContain(`  admin: ${OPS.join(', ')} got no new value`);
    expect(r.lines.at(-1)).toMatch(
      new RegExp(`is done .*; still leading to the old primary: admin: ${OPS.join(', ')}$`),
    );
    expect(stageOf(cwd, 'hosting')).toMatchObject({ opsLeft: { admin: OPS } });
    // With `none` nothing is left to name.
    const none = await run(['--disaster', '--confirm', NAMES.join(','), '--driver', 'local'], {
      cwd: folder(),
      pass: true,
      hosting: { local: async () => {} },
    });
    expect(none.code, none.text).toBe(0);
    expect(none.text).not.toContain('old primary: admin');
    expect(none.lines.at(-1)).toMatch(/is done \([^)]*\)$/);
  });

  it('refuses an address of erp_ops that connects as anybody else, however the name is written', () => {
    const at = SWITCH_OPS[1] as string;
    const ops = newUrl('erp_ops', 'st');
    for (const value of [
      newUrl('erp_admin', 'st'),
      newUrl('ERP_OPS', 'st'),
      `${ops}?user=erp_admin`,
      `${ops}?user=erp_ops&user=erp_admin`,
      ops.replace('erp_ops:', ':'),
      ops.replace('postgres://', 'https://'),
      `erp_ops:${NEW_PW}@standby.example.test/st`,
    ]) {
      for (const mode of ['planned', 'disaster'] as const) {
        expect(refusal(envOps({ ...values, [at]: value }), mode), value).toContain(
          `${at} does not connect as erp_ops; nothing was changed`,
        );
      }
    }
    const escaped = envOps({ ...values, [at]: `${newUrl('erp%5Fops', 'st')}?sslmode=require` });
    expect(adminOf(escaped).variables).toHaveProperty(OPS[1] as string);
  });

  it('refuses a plain address of any target that connects as erp_ops', () => {
    for (const target of ['ADMIN', 'CLIENT']) {
      const at = `SWITCH_${target}_TENANT_DATABASE_URL`;
      for (const value of [
        newUrl('erp_ops', 'st'),
        newUrl('erp%5Fops', 'st'),
        `${newUrl('erp_admin', 'st')}?user=erp_ops`,
        `${newUrl('erp_admin', 'st')}?user=erp_admin&user=erp_ops`,
        // What `new URL` refuses and the driver takes: several hosts with their ports, a `#`.
        `postgres://erp%5Fops:${NEW_PW}@one.example.test:5432,two.example.test:5432/st`,
        `postgres://erp_admin:${NEW_PW}@one.example.test:5432,two.example.test:5432/st?user=erp_ops`,
        `postgres://erp%5Fops:${NEW_PW}#x@one.example.test/st`,
      ]) {
        for (const ops of [values, { SWITCH_ADMIN_OPS: 'none' }]) {
          expect(refusal(envOps({ ...ops, [at]: value })), value).toContain(
            `${at} connects as erp_ops, which only the OPS_ addresses do`,
          );
        }
      }
    }
  });

  it('the redeployed host leads to the new primary (driver local), and no value is printed', async () => {
    const cwd = folder();
    const host: Record<string, string> = Object.fromEntries(
      OPS.map((name) => [name, url('erp_ops', 1, 'old')]),
    );
    const got: Record<string, string[]> = {};
    const r = await run(['--planned', '--confirm', NAMES.join(','), '--driver', 'local'], {
      cwd,
      pass: true,
      env: envOps({
        ...values,
        STANDBY_SOURCE_URLS: NAMES.map((n) => `${n}=${url('erp_replicator', 1, n)}`).join(','),
      }),
      hosting: {
        local: async (target: { name: string }, variables: Record<string, string>) => {
          got[target.name] = Object.keys(variables);
          if (target.name === 'admin') Object.assign(host, variables);
        },
      },
    });
    expect(r.code, r.text).toBe(0);
    for (const name of OPS) expect(host[name], name).toBe(values[`SWITCH_ADMIN_${name}`]);
    expect(got.client).toEqual(VARIABLES);
    assertNoValue(r.text, 'the lines');
    assertNoValue(readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8'), 'the state file');
    // By hand the operator reads the names to set, and no value.
    const manual = folder();
    stagesDone(manual);
    const m = await run([...RESUME, '--driver', 'manual'], { cwd: manual, env: envOps(values) });
    expect(m.text).toMatch(
      new RegExp(`hosting admin \\(manual\\): set .*${OPS.join(', ')} on its`),
    );
    assertNoValue(m.text, 'the lines of the driver manual');
  });

  it('the after-commands get the new ones under their own names, and none of the operator’s shell', async () => {
    const OLD = 'old-primary-pw-9903';
    const old = (db: string) => `postgres://erp_ops:${OLD}@old.example.test:5432/${db}`;
    const shell = {
      ...Object.fromEntries([...OPS, 'OPS_TENANT_DATABASE_URL_GONE'].map((n) => [n, old('t')])),
      OPS_DIR: '/var/ops',
      STANDBY_AFTER_SWITCH: 'jobs:rebuild,jobs:rebuild --staff,feed:reset -- --all',
    };
    const root = folder({ 'jobs:rebuild': 'true', 'feed:reset': 'true' });
    const admin = adminOf(envOps(values)).variables;
    const targets = [
      { name: 'client', region: 'eu', variables: { PLATFORM_DATABASE_URL: 'postgres://c@n/p' } },
      { name: 'admin', region: 'eu', variables: admin },
      {
        name: 'client-na',
        region: 'na',
        variables: { PLATFORM_DATABASE_URL: 'postgres://c@n/na' },
      },
    ];
    const after = async (prepared: unknown[], code: (r: Ran) => number) => {
      const cmd = runner(code);
      const options = { env: { ...shell, ...values }, root, run: cmd.run, log: () => {} };
      const result = (await afterStage(prepared, options)) as Record<string, { byHand?: string }>;
      return { ran: cmd.ran, result };
    };
    const staff = (c: Ran) => c.args.includes('--staff');
    const { ran, result } = await after(targets, (c) =>
      staff(c) ? 75 : c.env?.APP_REGION === 'na' ? 3 : 0,
    );
    expect(ran.map((c) => [c.args[0], c.env?.APP_REGION])).toEqual([
      ['jobs:rebuild', 'eu'],
      ['jobs:rebuild', 'eu'],
      ['feed:reset', 'eu'],
      ['jobs:rebuild', 'na'],
    ]);
    for (const c of ran) {
      expect(JSON.stringify(c.env)).not.toContain(OLD);
      expect(c.env?.OPS_DIR).toBe('/var/ops');
    }
    for (const c of ran.slice(0, 3)) {
      for (const name of OPS) expect(c.env?.[name], name).toBe(admin[name]);
      expect(c.env).not.toHaveProperty('OPS_TENANT_DATABASE_URL_GONE');
    }
    const na = ran.at(-1)?.env ?? {};
    expect(Object.keys(na).filter((n) => /OPS_.*DATABASE_URL/.test(n))).toEqual([]);
    expect(JSON.stringify(na)).not.toContain('erp_ops');
    // By hand: the names, never a value; what the shell holds of the old primary is taken away.
    const byHand = result['jobs:rebuild --staff']?.byHand ?? '';
    expect(byHand).toMatch(/^env -u OPS_TENANT_DATABASE_URL_GONE ADMIN_PLATFORM_DATABASE_URL=/);
    for (const name of OPS) expect(byHand).toContain(` ${name}="$SWITCH_ADMIN_${name}"`);
    expect(byHand).not.toContain('ADMIN_OPS_PLATFORM_DATABASE_URL=');
    assertNoValue(byHand, 'the command by hand');
    const naByHand = result['jobs:rebuild (na)']?.byHand ?? '';
    for (const name of OPS) expect(naByHand).toContain(`-u ${name} `);
    // Without new ones the commands get none at all, and a failed staff run says so.
    const plain = { ...targets[1], variables: { PLATFORM_DATABASE_URL: 'postgres://a@n/p' } };
    const without = await after([targets[0], plain], () => 0);
    for (const c of without.ran) {
      expect(JSON.stringify(c.env)).not.toMatch(/"OPS_[A-Z_]*DATABASE_URL/);
    }
    await expect(after([targets[0], plain], (c) => (staff(c) ? 1 : 0))).rejects.toThrow(
      /--staff exited with 1 \(it got no address of erp_ops/,
    );
  });
});

/** The stage `after` with the real command, on two regions whose databases are in state B. */
describe('the stage after where erp_ops holds the staff rights', () => {
  let db: TwoRegions;
  let tenant: { tenantId: string };
  const OLD = 'old-primary-pw-9903';

  beforeAll(async () => {
    db = await twoRegions();
    await db.createTenant('na');
    tenant = await db.createTenant('eu');
    for (const [name, value] of Object.entries(db.stub('eu'))) vi.stubEnv(name, value);
    try {
      await commitChange(getTenantDb(tenant.tenantId, 'admin'), {
        actor: { userId: null, staffId: newId(), requestId: 'after-switch' },
        action: 'afterswitch.write',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => null,
        audit: () => ({}),
        events: () => [{ topic: 'job.staff.afterswitch', payload: {} }],
      });
    } finally {
      vi.unstubAllEnvs();
      await closeConnections();
    }
    for (const [name, id] of [
      [db.euDatabase, 'main'],
      [db.naDatabase, 'na1'],
    ] as const) {
      const sql = connect(localUrl('migrator', name));
      try {
        await flipToOps(sql, id);
      } finally {
        await sql.end({ timeout: 5 });
      }
    }
  }, 2 * SCRATCH_TIMEOUT_MS);
  afterAll(async () => {
    await db?.drop();
  }, SCRATCH_TIMEOUT_MS);

  /** The stage with `jobs:rebuild --staff` alone; `change` of the new values (undefined: left out). */
  async function stage(change: Record<string, string | undefined> = {}) {
    const oldUrl = `postgres://erp_ops:${OLD}@127.0.0.1:1/old?connect_timeout=2`;
    const variables: Record<string, string> = {
      PLATFORM_DATABASE_URL: localUrl('admin', db.euDatabase),
      TENANT_DATABASE_URL: localUrl('admin', db.euDatabase),
      TENANT_DATABASE_URL_NA1: localUrl('admin', db.naDatabase),
      OPS_PLATFORM_DATABASE_URL: localUrl('ops', db.euDatabase),
      OPS_TENANT_DATABASE_URL: localUrl('ops', db.euDatabase),
      OPS_TENANT_DATABASE_URL_NA1: localUrl('ops', db.naDatabase),
    };
    const planted = Object.fromEntries(
      Object.keys(variables)
        .filter((name) => name.startsWith('OPS_'))
        .map((name) => [name, oldUrl]),
    );
    for (const [name, value] of Object.entries(change)) {
      if (value === undefined) delete variables[name];
      else variables[name] = value;
    }
    const shell = Object.fromEntries(
      Object.entries({ ...process.env, ...db.stub('eu') }).filter(
        ([name]) => !/^(ADMIN|OPS)_.*DATABASE_URL/.test(name),
      ),
    );
    const lines: string[] = [];
    const result = (await afterStage([{ name: 'admin', region: 'eu', variables }], {
      env: { ...shell, ...planted, STANDBY_AFTER_SWITCH: 'jobs:rebuild --staff' },
      root: repoRoot,
      log: (l: string) => lines.push(l),
    }).catch((error: Error) => ({ error: error.message }))) as Record<string, unknown>;
    expect(lines.join('\n')).not.toContain(OLD);
    return { result, lines, text: lines.join('\n') };
  }

  it('writes the staff pointers on the new primary as erp_ops', async () => {
    const r = await stage();
    expect(r.result, r.text).toMatchObject({ 'jobs:rebuild --staff': { result: 'ran' } });
    expect(r.text).toContain(`jobs:rebuild tenant ${tenant.tenantId}: 1 pointer(s)`);
    await db.sql('eu', `select set_config('app.tenant_id', $1, false)`, [tenant.tenantId]);
    const rows = await db.sql(
      'eu',
      `select payload from (select tenant_id, topic, payload from tenant.outbox_v2
                            union all select tenant_id, topic, payload from tenant.outbox) o
        where tenant_id = $1::uuid and topic = 'jobs.rebuilt'`,
      [tenant.tenantId],
    );
    expect(rows).toEqual([{ payload: { pointers: 1, role: 'ops', topics: 'staff' } }]);
  }, 60_000);

  it('a database of na that is off is reported with the command, and the stage goes on', async () => {
    // Its address leads to another database, so this process does not open it.
    const r = await stage({ OPS_TENANT_DATABASE_URL_NA1: localUrl('ops', db.euDatabase) });
    expect(r.text).toContain('database na1 (region na) left out: TENANT_REACH_OFF');
    expect(r.result['jobs:rebuild --staff']).toMatchObject({
      result: 'failed',
      byHand: expect.stringContaining(
        'OPS_TENANT_DATABASE_URL="$SWITCH_ADMIN_OPS_TENANT_DATABASE_URL"',
      ),
    });
  }, 60_000);

  it('the database of the EU that is off ends the stage, and the message says what is missing', async () => {
    const r = await stage({
      OPS_PLATFORM_DATABASE_URL: undefined,
      OPS_TENANT_DATABASE_URL: undefined,
      OPS_TENANT_DATABASE_URL_NA1: undefined,
    });
    expect(r.result.error, r.text).toMatch(
      /^pnpm jobs:rebuild --staff exited with 1 \(it got no address of erp_ops/,
    );
  }, 60_000);
});
