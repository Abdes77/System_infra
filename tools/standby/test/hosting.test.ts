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
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { parseRebuildArgs } from '../../jobs/rebuild.ts';
import { afterEnv, afterStage, parseAfterSwitch } from '../after-switch.mjs';
import { checkTargets, healthStage, prepareHosting, readTargets } from '../hosting.mjs';
import { DEFAULT_STATE_FILE, runSwitch, stagesFor } from '../switch.mjs';
import { FAKE_COMMIT, type FakeVariable, type FakeVercel, startFakeVercel } from './fake-vercel.ts';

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
/** What client loses in a switch of every pair: the reporting copies of the old primaries. */
const COPIES = ['REPORTING_TENANT_DATABASE_URL', 'REPORTING_TENANT_DATABASE_URL_B'];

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
  open: { result: 'opened', checked: ['erp_client', 'erp_admin'] },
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
    expect(targets.map((t: { name: string }) => t.name)).toEqual([
      'client',
      'admin',
      'worker',
      'worker-staff',
      'client-na',
    ]);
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
      const listed = api.calls.filter(
        (c) => c.method === 'GET' && c.path === `/v10/projects/${project}/env`,
      );
      expect(listed).toHaveLength(project === 'prj_client' ? 1 : 0);
      const envCalls = api.calls.filter(
        (c) => c.path === `/v10/projects/${project}/env` && !listed.includes(c),
      );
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

describe('the variables of the reporting copies at Vercel (TS7CS09c)', () => {
  const OLD = 'old-copy-pw-3391';
  const value = `postgres://erp_client:${OLD}@old-replica.example.test/st`;
  const [MAIN, B] = COPIES as [string, string];
  const LINE = (names: string, many: boolean) =>
    `client: ${names} ${many ? 'are cleared: they name copies of the old primaries; exports read the databases themselves until they name copies of the new ones' : 'is cleared: it names a copy of the old primary; exports read the database itself until it names a copy of the new one'}`;
  const BY_HAND = (names: string, why: string, many: boolean) =>
    `client: ${names} could not be cleared (${why}): ${many ? 'they name copies of the old primaries' : 'it names a copy of the old primary'}; unset ${names} of client by hand, then redeploy`;
  /** What the project of client has: both copies, and entries the switch may not touch. */
  const others: FakeVariable[] = [
    { id: 'env_lag', key: 'REPORTING_MAX_LAG_SECONDS', value: '300', target: ['production'] },
    { id: 'env_z', key: `${MAIN}_Z`, value, target: ['production'] },
    { id: 'env_preview', key: MAIN, value, target: ['preview'] },
    { id: 'env_db', key: 'TENANT_DATABASE_URL', value, target: ['production'] },
  ];
  const project = (...own: FakeVariable[]) => ({
    env: (p: string) => (p === 'prj_client' ? structuredClone([...others, ...own]) : []),
  });
  const alone: FakeVariable = { id: 'env_1', key: MAIN, value, target: ['production'] };
  const shared: FakeVariable = { id: 'env_2', key: B, value, target: ['production', 'preview'] };

  async function go(options: Parameters<typeof fake>[0], own = env()) {
    const api = await fake(options);
    const cwd = folder();
    stagesDone(cwd);
    const r = await run(RESUME, { cwd, env: own, hosting: { vercelBaseUrl: api.url } });
    expect(r.code, r.text).toBe(0);
    const state = readFileSync(join(cwd, DEFAULT_STATE_FILE), 'utf8');
    for (const text of [r.text, state]) {
      assertNoValue(text, 'the output and the state file');
      expect(text).not.toContain(OLD);
    }
    const changed = api.calls.filter((c) => /^\/v9\/projects\/[^/]+\/env\//.test(c.path));
    const cleared = (stageOf(cwd, 'hosting') as unknown as { cleared?: { line: string }[] })
      .cleared;
    const report = r.lines.slice(r.lines.findIndex((l) => l.includes('switch report:')));
    for (const { line } of cleared ?? []) expect(report).toContain(`  ${line}`);
    // Whatever happened to them, both projects were deployed.
    expect(
      api.calls.filter((c) => c.method === 'POST' && c.path === '/v13/deployments'),
    ).toHaveLength(2);
    return { api, changed, lines: (cleared ?? []).map((l) => l.line) };
  }

  it('an entry of production alone is deleted, one shared with preview loses production, before the redeploy; nothing else is touched', async () => {
    const { api, changed, lines } = await go(project(alone, shared));
    expect(changed.map((c) => [c.method, c.path, c.body])).toEqual([
      ['DELETE', '/v9/projects/prj_client/env/env_1', undefined],
      ['PATCH', '/v9/projects/prj_client/env/env_2', { target: ['preview'] }],
    ]);
    const deploy = api.calls.findIndex((c) => c.method === 'POST' && c.path === '/v13/deployments');
    expect(api.calls.indexOf(changed[1] as never)).toBeLessThan(deploy);
    expect(api.variables('prj_client')).toEqual([...others, { ...shared, target: ['preview'] }]);
    expect(lines).toEqual([LINE(`${MAIN} and ${B}`, true)]);
  });

  it('an entry of a custom environment too is not deleted; a target written as one word is read', async () => {
    const { changed } = await go(
      project(
        { ...alone, target: 'production' },
        { ...shared, target: ['production'], customEnvironmentIds: ['env_staging'] },
      ),
    );
    expect(changed.map((c) => [c.method, c.body])).toEqual([
      ['DELETE', undefined],
      ['PATCH', { target: [] }],
    ]);
  });

  it('none at all: nothing to remove, and the line says so all the same', async () => {
    const { changed, lines } = await go(project());
    expect(changed).toEqual([]);
    expect(lines).toEqual([LINE(`${MAIN} and ${B}`, true)]);
  });

  it('a value sets the variable; the list is not asked when nothing is to be cleared', async () => {
    const values = Object.fromEntries(
      COPIES.map((v) => [`SWITCH_CLIENT_${v}`, newUrl('erp_client', 'copy')]),
    );
    const { api, changed, lines } = await go(project(alone), env(values));
    expect(changed).toEqual([]);
    expect(lines).toEqual([]);
    expect(api.calls.filter((c) => c.method === 'GET' && c.path.endsWith('/env'))).toEqual([]);
    const set = api.calls
      .filter((c) => c.method === 'POST' && c.path === '/v10/projects/prj_client/env')
      .map((c) => (c.body as { key: string }).key);
    expect(set).toEqual([...VARIABLES, ...COPIES]);
  });

  it('a refused list: the switch goes on and names both to unset by hand', async () => {
    const { changed, lines } = await go({
      ...project(alone, shared),
      fail: { method: 'GET', path: /\/env$/, status: 403 },
    });
    expect(changed).toEqual([]);
    const why = 'Vercel answered 403 to GET /v10/projects/prj_client/env';
    expect(lines).toEqual([BY_HAND(`${MAIN} and ${B}`, why, true)]);
  });

  it('a refused deletion: the other one is cleared, the switch goes on and names the one left', async () => {
    const { api, lines } = await go({
      ...project(alone, shared),
      fail: { method: 'DELETE', path: /\/env\//, status: 500 },
    });
    expect(api.variables('prj_client').find((v) => v.id === 'env_2')?.target).toEqual(['preview']);
    const why = 'Vercel answered 500 to DELETE /v9/projects/prj_client/env/env_1';
    expect(lines).toEqual([LINE(B, false), BY_HAND(MAIN, why, false)]);
  });

  it('a list of one page of several: what is there is cleared, and both are named', async () => {
    const { changed, lines } = await go({ ...project(alone), pagination: { next: 2 } });
    expect(changed).toHaveLength(1);
    const why = 'Vercel gave no whole list of the variables';
    expect(lines).toEqual([BY_HAND(`${MAIN} and ${B}`, why, true)]);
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
        const r = await run(['--planned', '--no-workers', ...argv, ...extra], {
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
  const planned = ['--planned', '--no-workers', '--confirm', NAMES.join(',')];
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
    const dry = await go(api, 'lhr1', ['--planned', '--no-workers', '--dry-run']);
    expect(dry.code).toBe(1);
    expect(dry.text).toMatch(/--dry-run hosting: the target "admin" already runs in lhr1/);
    expect(dry.lines.at(-1)).toMatch(
      /the switch would be refused \(hosting\); nothing was changed$/,
    );
    expect((await go(api, 'arn1', ['--planned', '--no-workers', '--dry-run'])).code).toBe(0);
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
    const plan = await go(api, 'lhr1', ['--planned', '--no-workers']);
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
    expect(first.lines.filter((l) => l.includes('(manual): unset'))).toEqual([
      `hosting client (manual): unset ${COPIES.join(', ')} on its host: they name copies of the old primaries`,
    ]);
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
      ['--planned', '--no-workers', '--resume', '--confirm', NAMES.join(','), '--driver', 'local'],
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
        Object.fromEntries([
          ...VARIABLES.map((v) => [v, env()[`SWITCH_CLIENT_${v}` as 'VERCEL_TOKEN']]),
          ...COPIES.map((v) => [v, '']),
        ]),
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
