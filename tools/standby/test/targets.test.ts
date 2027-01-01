// The targets of the switch-over (tools/standby/targets.json, hosting.mjs): the two job workers and
// the files beside client and admin, and which values may be missing. No database, no network: the
// database stages of `runSwitch` are injected and every connector refuses.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadReportingUrls } from '../../../packages/db/src/env.ts';
import { afterEnv } from '../after-switch.mjs';
import {
  checkTargets,
  healthStage,
  hostingStage,
  manualDriver,
  prepareHosting,
  readTargets,
} from '../hosting.mjs';
import { DEFAULT_STATE_FILE, reportOf, runSwitch } from '../switch.mjs';

const NEW_PW = 'new-standby-pw-7731';
const BUCKET = 'replica-bucket-5520';
const newUrl = (role: string, db: string) =>
  `postgres://${role}:${NEW_PW}@standby.example.test:5432/${db}`;
const local = (role: string, port: number, db: string) =>
  `postgres://${role}:pw-local@127.0.0.1:${port}/${db}?connect_timeout=2`;

const DB = ['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL', 'TENANT_DATABASE_URL_B'];
const WORKER = [...DB, 'DISPATCH_TENANT_DATABASE_URL', 'DISPATCH_TENANT_DATABASE_URL_B'];
const FILES = ['FILES_S3_BUCKET', 'FILES_S3_REGION'];
const WORKERS = ['worker', 'worker-staff'];
/** The reporting copies of the databases the environment has. */
const COPIES = ['REPORTING_TENANT_DATABASE_URL', 'REPORTING_TENANT_DATABASE_URL_B'];

const appValues = (target: string, role: string) =>
  Object.fromEntries(DB.map((v) => [`SWITCH_${target}_${v}`, newUrl(role, v.toLowerCase())]));
const workerValues = (target: string, role: string) =>
  Object.fromEntries(
    WORKER.map((v) => [
      `SWITCH_${target}_${v}`,
      newUrl(v.startsWith('DISPATCH_') ? 'erp_dispatch' : role, v.toLowerCase()),
    ]),
  );
const fileValues = (target: string) => ({
  [`SWITCH_${target}_FILES_S3_BUCKET`]: BUCKET,
  [`SWITCH_${target}_FILES_S3_REGION`]: 'eu-west-1',
});

/** The environment of TS7A: the pairs and the values of client and admin, nothing else. */
function env(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const map = (role: string, port: number) =>
    `platform=${local(role, port, 'sp')},main=${local(role, port, 'st')},b=${local(role, port, 'sb')}`;
  return {
    MIGRATOR_PLATFORM_DATABASE_URL: local('erp_migrator', 1, 'erp_platform'),
    MIGRATOR_TENANT_DATABASE_URL: local('erp_migrator', 1, 'erp_tenant'),
    MIGRATOR_TENANT_DATABASE_URL_B: local('erp_migrator', 1, 'erp_tenant_b'),
    STANDBY_URLS: map('erp_migrator', 2),
    STANDBY_REPLICATOR_URLS: map('erp_replicator', 2),
    STANDBY_SOURCE_URLS: map('erp_replicator', 1),
    ...appValues('CLIENT', 'erp_client'),
    ...appValues('ADMIN', 'erp_admin'),
    VERCEL_TOKEN: 'vt-token',
    VERCEL_ORG_ID: 'team_test',
    VERCEL_CLIENT_PROJECT_ID: 'prj_client',
    VERCEL_ADMIN_PROJECT_ID: 'prj_admin',
    STANDBY_HOSTING_REGION: 'lhr1',
    APP_DOMAIN: 'example.test',
    ...extra,
  };
}
const allWorkers = {
  ...workerValues('WORKER', 'erp_client'),
  ...workerValues('WORKER_STAFF', 'erp_admin'),
};

type Target = {
  name: string;
  driver: string;
  variables: Record<string, string>;
  cleared: string[];
};
type Prepared = {
  targets: Target[];
  leftOut: { target: string; line: string }[];
};
const prepare = (e: Record<string, string | undefined>, options?: object) =>
  prepareHosting(readTargets(), e, options) as unknown as Prepared;
const namesOf = (p: Prepared) => p.targets.map((t) => t.name);
const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  return '';
};
function assertNoValue(text: string) {
  expect(text).not.toContain(NEW_PW);
  expect(text).not.toContain(BUCKET);
  expect(text).not.toMatch(/postgres(ql)?:\/\//);
}

const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});
function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'standby-targets-'));
  folders.push(dir);
  return dir;
}

const DONE: Record<string, unknown> = {
  preflight: {
    dataUpTo: '2026-12-18T10:00:00.000Z',
    lagSeconds: 0,
    state: 'streaming',
  },
  fence: { result: 'fenced', ended: 0 },
  'final-beat': {
    seq: '3',
    dataUpTo: '2026-12-18T10:00:01.000Z',
    arrivedAfterSeconds: 0.1,
  },
  detach: { result: 'detached', slotLeft: 'erp_standby_x' },
  sequences: { owned: 0, unowned: 0, margin: 1000 },
  open: { result: 'opened', checked: [] },
};

async function run(
  argv: string[],
  o: {
    cwd?: string;
    env?: Record<string, string | undefined>;
    stopAfter?: string;
    names?: string[];
  } = {},
) {
  const lines: string[] = [];
  const called: string[] = [];
  const applied: string[] = [];
  const given: Record<string, Record<string, string>> = {};
  const cwd = o.cwd ?? folder();
  const code = await runSwitch({
    argv: [
      ...argv,
      ...(o.names ? ['--names', o.names.join(',')] : []),
      '--confirm',
      (o.names ?? ['platform', 'main', 'b']).join(','),
    ],
    env: o.env ?? env(),
    cwd,
    root: folder(),
    targets: readTargets(),
    stopAfter: o.stopAfter,
    hosting: {
      local: async (t: Target, variables: Record<string, string>) => {
        applied.push(t.name);
        given[t.name] = variables;
      },
      healthFetch: async () => new Response('{}', { status: 200 }),
      run: async () => 0,
    },
    stageFns: Object.fromEntries(
      Object.keys(DONE).map((id) => [
        id,
        async () => {
          called.push(id);
          return DONE[id];
        },
      ]),
    ),
    connect: () => {
      throw new Error('no connection may be opened here');
    },
    log: (l: string) => lines.push(l),
  });
  const file = join(cwd, DEFAULT_STATE_FILE);
  const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  return { code, lines, text: lines.join('\n'), called, applied, given, state, cwd };
}
const stage = (state: { stages: { id: string }[] }, id: string) =>
  state.stages.find((s) => s.id === id) as unknown as {
    status?: string;
    leftOut?: { target: string; line: string }[];
    cleared?: { target: string; line: string }[];
    result: Record<string, Record<string, unknown>>;
  };

const workerLine = (name: string) =>
  `${name}: nothing is switched for it; when it runs, stop it and start it with the new settings by hand${name === 'worker' ? ', without REPORTING_TENANT_DATABASE_URL and REPORTING_TENANT_DATABASE_URL_B: they name copies of the old primaries' : ''}`;
const clearedLine = (name: string) =>
  `${name}: REPORTING_TENANT_DATABASE_URL and REPORTING_TENANT_DATABASE_URL_B are cleared: they name copies of the old primaries; exports read the databases themselves until they name copies of the new ones`;
const filesLine = (name: string) =>
  `${name}: FILES_S3_BUCKET and FILES_S3_REGION keep their values: no SWITCH_${name.toUpperCase()}_FILES_S3_BUCKET is set`;
const queueLine = (name: string) =>
  `${name}: DISPATCH_TENANT_DATABASE_URL and DISPATCH_TENANT_DATABASE_URL_B keep their values: no SWITCH_${name.toUpperCase()}_DISPATCH_TENANT_DATABASE_URL is set`;
const NONE = 'look at Operations in the staff app: each worker seen less than 30 seconds ago';

describe('the committed targets', () => {
  it('pass checkTargets and are client, admin, the two job workers and client-na, in that order', () => {
    const targets = readTargets();
    expect(checkTargets(targets)).toBe(targets);
    expect(targets.map((t: { name: string }) => t.name)).toEqual([
      'client',
      'admin',
      ...WORKERS,
      // It has its own cases in regions.test.ts.
      'client-na',
    ]);
    for (const t of targets.slice(0, 4)) {
      expect(t.region).toBe('eu');
    }
    for (const t of targets.slice(0, 2)) {
      expect(t.optionalVariables).toEqual([
        ['DISPATCH_TENANT_DATABASE_URL', 'DISPATCH_TENANT_DATABASE_URL_*'],
        FILES,
      ]);
    }
    for (const t of targets.slice(2, 4)) {
      expect(t.optionalVariables).toEqual([FILES]);
      expect(t).toMatchObject({ driver: 'manual', optional: true });
      expect(t.healthUrl).toBeUndefined();
      expect(t.variables).toEqual([
        'PLATFORM_DATABASE_URL',
        'TENANT_DATABASE_URL',
        'TENANT_DATABASE_URL_*',
        'DISPATCH_TENANT_DATABASE_URL',
        'DISPATCH_TENANT_DATABASE_URL_*',
      ]);
    }
  });

  it('allow a missing healthUrl for the driver manual only, and check the new fields', () => {
    const ok = { name: 'w', driver: 'manual', variables: ['A'] };
    expect(() => checkTargets([ok])).not.toThrow();
    for (const [target, why] of [
      [{ ...ok, driver: 'vercel' }, /no http\(s\) healthUrl/],
      [{ ...ok, driver: 'local' }, /no http\(s\) healthUrl/],
      [{ ...ok, optional: 'yes' }, /not true or false/],
      [{ ...ok, optionalVariables: ['B'] }, /not lists of upper-case names/],
      [{ ...ok, optionalVariables: [[]] }, /not lists of upper-case names/],
      [{ ...ok, optionalVariables: [['B_*', 'B']] }, /not lists of upper-case names/],
      [{ ...ok, optionalVariables: [['A']] }, /lists a variable twice/],
      [{ ...ok, copyVariables: 'B' }, /copyVariables that are not a list of upper-case names/],
      [{ ...ok, copyVariables: [] }, /copyVariables that are not a list of upper-case names/],
      [{ ...ok, copyVariables: ['b'] }, /copyVariables that are not a list of upper-case names/],
      [{ ...ok, copyVariables: [['B']] }, /copyVariables that are not a list of upper-case names/],
      [{ ...ok, copyVariables: ['A'] }, /lists a variable twice/],
      [{ ...ok, optionalVariables: [['B']], copyVariables: ['B'] }, /lists a variable twice/],
    ] as const) {
      expect(() => checkTargets([target])).toThrow(why);
    }
  });
});

describe('values that may be missing', () => {
  it('a group of variables with all its values is switched', () => {
    const all = prepare(env(fileValues('CLIENT')));
    expect(all.targets[0]?.variables).toMatchObject({
      FILES_S3_BUCKET: BUCKET,
      FILES_S3_REGION: 'eu-west-1',
    });
    expect(all.leftOut.map((l) => l.line)).not.toContain(filesLine('client'));
  });

  it('a group without any value keeps what the host has, with one line', () => {
    const none = prepare(env());
    expect(Object.keys(none.targets[0]?.variables ?? {})).toEqual(DB);
    expect(none.leftOut).toContainEqual({
      target: 'client',
      line: filesLine('client'),
    });
  });

  it('a group with some of its values is refused, naming the missing ones', () => {
    for (const mode of ['disaster', 'planned']) {
      const some = refusal(() =>
        prepare(env({ SWITCH_ADMIN_FILES_S3_REGION: 'eu-west-1' }), { mode }),
      );
      expect(some).toContain('not set: SWITCH_ADMIN_FILES_S3_BUCKET;');
      assertNoValue(some);
    }
  });

  it('the queue address of an app moves with it, for every tenant database, or is named', () => {
    // Without it the scheduled call and Operations go on reading the queue of the closed side.
    const queue = {
      SWITCH_CLIENT_DISPATCH_TENANT_DATABASE_URL: newUrl('erp_dispatch', 't'),
      SWITCH_CLIENT_DISPATCH_TENANT_DATABASE_URL_B: newUrl('erp_dispatch', 'b'),
    };
    const all = prepare(env(queue), { mode: 'planned', noWorkers: true });
    expect(all.targets[0]?.variables).toMatchObject({
      DISPATCH_TENANT_DATABASE_URL: newUrl('erp_dispatch', 't'),
      DISPATCH_TENANT_DATABASE_URL_B: newUrl('erp_dispatch', 'b'),
    });
    const lines = all.leftOut.map((l) => l.line);
    expect(lines).not.toContain(queueLine('client'));
    expect(lines).toContain(queueLine('admin'));

    const some = refusal(() =>
      prepare(env({ ...queue, SWITCH_CLIENT_DISPATCH_TENANT_DATABASE_URL_B: undefined })),
    );
    expect(some).toContain('not set: SWITCH_CLIENT_DISPATCH_TENANT_DATABASE_URL_B;');
    assertNoValue(some);
    const single = prepare(env({ MIGRATOR_TENANT_DATABASE_URL_B: undefined }));
    expect(single.leftOut[0]?.line).toBe(
      'client: DISPATCH_TENANT_DATABASE_URL keeps its value: no SWITCH_CLIENT_DISPATCH_TENANT_DATABASE_URL is set',
    );
  });

  it('a disaster switch leaves out an optional target without values, with one line', () => {
    const none = prepare(env(), { mode: 'disaster' });
    expect(namesOf(none)).toEqual(['client', 'admin']);
    expect(none.leftOut.map((l) => l.line)).toEqual([
      queueLine('client'),
      filesLine('client'),
      queueLine('admin'),
      filesLine('admin'),
      workerLine('worker'),
      workerLine('worker-staff'),
    ]);
    // A direct call without a mode leaves out too.
    expect(namesOf(prepare(env()))).toEqual(['client', 'admin']);
  });

  it('a planned switch refuses an optional target without values unless --no-workers', () => {
    const planned = refusal(() => prepare(env(), { mode: 'planned' }));
    expect(planned).toContain('"worker" (SWITCH_WORKER_<NAME>)');
    expect(planned).toContain('"worker-staff" (SWITCH_WORKER_STAFF_<NAME>)');
    expect(planned).toContain('--no-workers');
    expect(namesOf(prepare(env(), { mode: 'planned', noWorkers: true }))).toEqual([
      'client',
      'admin',
    ]);
  });

  it('an optional target with some values is refused in both modes', () => {
    // Values of worker-staff are none of worker's, although their prefixes overlap.
    const staff = workerValues('WORKER_STAFF', 'erp_admin');
    expect(namesOf(prepare(env(staff)))).toEqual(['client', 'admin', 'worker-staff']);

    for (const mode of ['disaster', 'planned']) {
      for (const some of [
        { SWITCH_WORKER_PLATFORM_DATABASE_URL: newUrl('erp_client', 'p') },
        fileValues('WORKER'),
      ]) {
        const message = refusal(() => prepare(env(some), { mode, noWorkers: true }));
        expect(message).toContain('SWITCH_WORKER_DISPATCH_TENANT_DATABASE_URL_B');
        expect(message).not.toContain('SWITCH_WORKER_STAFF_');
        assertNoValue(message);
      }
    }
  });

  it('an optional target with all its values is switched', () => {
    const all = prepare(env(allWorkers), { mode: 'planned' });
    expect(namesOf(all)).toEqual(['client', 'admin', ...WORKERS]);
    expect(Object.keys(all.targets[2]?.variables ?? {})).toEqual(WORKER);
  });

  it('erp_dispatch is right for DISPATCH_* only, and the privileged roles are refused', () => {
    for (const [name, role] of [
      ['SWITCH_CLIENT_TENANT_DATABASE_URL', 'erp_dispatch'],
      ['SWITCH_WORKER_PLATFORM_DATABASE_URL', 'erp_dispatch'],
      ['SWITCH_WORKER_TENANT_DATABASE_URL', 'erp%5Fdispatch'],
      ['SWITCH_WORKER_DISPATCH_TENANT_DATABASE_URL', 'erp_migrator'],
      ['SWITCH_WORKER_DISPATCH_TENANT_DATABASE_URL_B', 'erp_replicator'],
      ['SWITCH_WORKER_STAFF_TENANT_DATABASE_URL_B', 'erp_backup'],
    ] as const) {
      const message = refusal(() => prepare(env({ ...allWorkers, [name]: newUrl(role, 'x') })));
      expect(message).toContain(`${name} connects as ${decodeURIComponent(role)};`);
      assertNoValue(message);
    }
  });

  it('a region keeps only its targets; none is an empty list', () => {
    expect(namesOf(prepare(env(allWorkers), { region: 'eu' }))).toHaveLength(4);
    const other = prepare(env(), { region: 'us', mode: 'planned' });
    expect(other.targets).toEqual([]);
    expect(other.leftOut).toEqual([]);
  });

  it('a vercel target needs a healthUrl', () => {
    const target = {
      name: 'w',
      driver: 'manual',
      project: 'VERCEL_CLIENT_PROJECT_ID',
      variables: ['PLATFORM_DATABASE_URL'],
    };
    const e = env({
      SWITCH_W_PLATFORM_DATABASE_URL: newUrl('erp_client', 'p'),
    });
    expect(() => prepareHosting([target], e, { driver: 'vercel' })).toThrow(
      /driver vercel has no http\(s\) healthUrl/,
    );
    expect(() => prepareHosting([{ ...target, driver: 'vercel' }], e)).toThrow(
      /no http\(s\) healthUrl/,
    );
  });

  it('client and admin with exactly the values of TS7A are prepared as before', () => {
    const apps = readTargets().slice(0, 2);
    const { targets, region } = prepareHosting(apps, env(), {
      mode: 'planned',
    });
    expect(region).toBe('lhr1');
    expect(targets).toEqual(
      [
        ['client', 'app', 'erp_client', 'CLIENT'],
        ['admin', 'admin', 'erp_admin', 'ADMIN'],
      ].map(([name, host, role, prefix]) => ({
        name,
        driver: 'vercel',
        project: `VERCEL_${prefix}_PROJECT_ID`,
        projectId: `prj_${name}`,
        region: 'eu',
        healthUrl: `https://${host}.example.test/api/health`,
        variables: Object.fromEntries(DB.map((v) => [v, newUrl(role ?? '', v.toLowerCase())])),
        cleared: name === 'client' ? COPIES : [],
      })),
    );
  });
});

describe('the stages over a worker', () => {
  it('the manual driver waits, and a target without a health address records none', async () => {
    const { targets } = prepare(env(allWorkers));
    const lines: string[] = [];
    const hosted = await hostingStage(targets.slice(2), {
      region: 'lhr1',
      log: (l: string) => lines.push(l),
      drivers: { manual: manualDriver() },
    });
    expect(hosted.waiting).toBe(true);
    expect(Object.keys(hosted.result)).toEqual(WORKERS);
    assertNoValue(lines.join('\n'));
    const asked: string[] = [];
    const healthy = await healthStage(targets, {
      fetch: async (u: string) => {
        asked.push(u);
        return new Response('{}', { status: 200 });
      },
    });
    expect(asked).toHaveLength(2);
    expect(healthy.worker).toEqual({ result: 'none', line: NONE });
    expect(healthy['worker-staff']).toEqual({ result: 'none', line: NONE });
  });

  it('afterEnv gives a worker its own prefix and keeps the plain values set before it', () => {
    const { targets } = prepare(env(allWorkers));
    const out = afterEnv(targets, {});
    expect(out.PLATFORM_DATABASE_URL).toBe(newUrl('erp_client', 'platform_database_url'));
    expect(out.WORKER_STAFF_PLATFORM_DATABASE_URL).toBe(
      newUrl('erp_admin', 'platform_database_url'),
    );
    expect(out.WORKER_DISPATCH_TENANT_DATABASE_URL).toBe(
      newUrl('erp_dispatch', 'dispatch_tenant_database_url'),
    );
    expect(out.DISPATCH_TENANT_DATABASE_URL).toBe(out.WORKER_DISPATCH_TENANT_DATABASE_URL);
  });
});

describe('a switch over the committed list', () => {
  const LEFT = [
    queueLine('client'),
    filesLine('client'),
    queueLine('admin'),
    filesLine('admin'),
    workerLine('worker'),
    workerLine('worker-staff'),
  ];

  it('a disaster switch without workers names both and the files, also after --resume', async () => {
    const whole = await run(['--disaster', '--driver', 'local']);
    expect(whole.code, whole.text).toBe(0);
    expect(whole.applied).toEqual(['client', 'admin']);
    const report = whole.lines.slice(whole.lines.findIndex((l) => l.includes('switch report:')));
    for (const line of LEFT) {
      expect(whole.lines).toContain(`  ${line}`); // the plan
      expect(report).toContain(`  ${line}`);
    }
    expect(stage(whole.state, 'hosting').leftOut?.map((l) => l.line)).toEqual(LEFT);
    assertNoValue(whole.text);

    const first = await run(['--disaster', '--driver', 'local'], {
      stopAfter: 'hosting',
    });
    // The values of the left-out parts appear before the resume: the report says what was done.
    const resumed = await run(['--disaster', '--driver', 'local', '--resume'], {
      cwd: first.cwd,
      env: env({
        ...allWorkers,
        ...fileValues('CLIENT'),
        ...fileValues('ADMIN'),
      }),
    });
    expect(resumed.code, resumed.text).toBe(0);
    const again = resumed.lines.slice(resumed.lines.findIndex((l) => l.includes('switch report:')));
    for (const line of LEFT) expect(again).toContain(`  ${line}`);
    assertNoValue(resumed.text);
  });

  it('a planned switch without workers is refused, and goes on with --no-workers', async () => {
    const refused = await run(['--planned', '--driver', 'local']);
    expect(refused.code).toBe(1);
    expect(refused.called).toEqual([]);
    expect(refused.state).toBeUndefined();
    expect(refused.text).toMatch(/refused: .*"worker" .*"worker-staff" .*--no-workers/);
    assertNoValue(refused.text);

    const done = await run(['--planned', '--driver', 'local', '--no-workers']);
    expect(done.code, done.text).toBe(0);
    expect(done.applied).toEqual(['client', 'admin']);
    for (const line of LEFT) expect(done.lines).toContain(`  ${line}`);
    assertNoValue(done.text);
  });

  it('workers with values wait for the operator, then have a health line and no address', async () => {
    const e = env(allWorkers);
    const first = await run(['--disaster'], {
      env: { ...e, STANDBY_HOSTING_REGION: 'lhr1' },
      stopAfter: 'open',
    });
    const waiting = await run(['--disaster', '--resume', '--driver', 'manual'], {
      cwd: first.cwd,
      env: e,
    });
    expect(waiting.code).toBe(1);
    expect(stage(waiting.state, 'hosting').status).toBe('waiting');
    const done = await run(['--disaster', '--resume', '--driver', 'manual'], {
      cwd: first.cwd,
      env: e,
    });
    expect(done.code, done.text).toBe(0);
    for (const name of WORKERS) {
      expect(done.lines).toContain(`standby:switch health ${name}: ${NONE}`);
      expect(done.text).not.toContain(`health ${name}: answered 200`);
    }
    assertNoValue(waiting.text + done.text);
  });
});

// TS7CS09c: after a switch the variables of the reporting copies name copies of the old primaries.
describe('the reporting copies of the switched databases', () => {
  const copyUrl = (db: string) => newUrl('erp_client', `copy_of_${db}`);
  const clientOf = (p: Prepared) => p.targets[0] as Target;

  it('client and worker of the committed file have copyVariables, admin and worker-staff none', () => {
    const of = Object.fromEntries(
      readTargets().map((t: { name: string; copyVariables?: string[] }) => [
        t.name,
        t.copyVariables,
      ]),
    );
    const both = ['REPORTING_TENANT_DATABASE_URL', 'REPORTING_TENANT_DATABASE_URL_*'];
    expect(of).toEqual({
      client: both,
      admin: undefined,
      worker: both,
      'worker-staff': undefined,
    });
  });

  it('without a value they are cleared, never a refusal, in both modes and for a worker too', () => {
    for (const mode of ['disaster', 'planned']) {
      const all = prepare(env(allWorkers), { mode });
      expect(all.targets.map((t) => [t.name, t.cleared])).toEqual([
        ['client', COPIES],
        ['admin', []],
        ['worker', COPIES],
        ['worker-staff', []],
      ]);
      for (const t of all.targets) {
        expect(Object.keys(t.variables).filter((v) => v.startsWith('REPORTING_'))).toEqual([]);
      }
    }
  });

  it('a value sets its variable, the other one is cleared; a privileged role is refused', () => {
    const name = 'SWITCH_CLIENT_REPORTING_TENANT_DATABASE_URL_B';
    const { variables, cleared } = clientOf(prepare(env({ [name]: copyUrl('b') })));
    expect(variables).toMatchObject({ REPORTING_TENANT_DATABASE_URL_B: copyUrl('b') });
    expect(Object.keys(variables)).toEqual([...DB, 'REPORTING_TENANT_DATABASE_URL_B']);
    expect(cleared).toEqual(['REPORTING_TENANT_DATABASE_URL']);
    for (const role of ['erp_replicator', 'erp_migrator', 'erp_backup', 'erp_dispatch']) {
      const message = refusal(() => prepare(env({ [name]: newUrl(role, 'x') })));
      expect(message).toContain(`${name} connects as ${role};`);
      assertNoValue(message);
    }
  });

  it('only the databases of the run: a database that is not switched keeps its copy', () => {
    const cleared = (databaseIds: string[]) => clientOf(prepare(env(), { databaseIds })).cleared;
    expect(cleared(['main'])).toEqual(['REPORTING_TENANT_DATABASE_URL']);
    expect(cleared(['b'])).toEqual(['REPORTING_TENANT_DATABASE_URL_B']);
    expect(cleared([])).toEqual([]);
    // An id the environment does not name: a database of the registry.
    expect(cleared(['eu_2'])).toEqual(['REPORTING_TENANT_DATABASE_URL_EU_2']);
    const workers = prepare(env(), { databaseIds: [] }).leftOut.map((l) => l.line);
    expect(workers).toContain(
      'worker: nothing is switched for it; when it runs, stop it and start it with the new settings by hand',
    );
  });

  it('a worker with the value of a copy alone is not left out: its other values are missing', () => {
    const e = env({ SWITCH_WORKER_REPORTING_TENANT_DATABASE_URL: copyUrl('main') });
    expect(refusal(() => prepare(e))).toContain('SWITCH_WORKER_PLATFORM_DATABASE_URL');
  });

  it("afterEnv gives them empty, also over the operator's own, and empty counts as unset", () => {
    const own = { REPORTING_TENANT_DATABASE_URL: 'postgres://old', REPORTING_MAX_LAG_SECONDS: '9' };
    const out = afterEnv(prepare(env(allWorkers)).targets, own);
    for (const name of COPIES) {
      expect(out[name]).toBe('');
      expect(out[`CLIENT_${name}`]).toBe('');
      expect(out[`WORKER_${name}`]).toBe('');
      expect(out).not.toHaveProperty(`ADMIN_${name}`);
    }
    expect(out.REPORTING_MAX_LAG_SECONDS).toBe('9');
    expect(loadReportingUrls(out)).toEqual({});
  });

  it('the plan, the state file and the report name them, also after --resume; local gets them empty', async () => {
    for (const argv of [['--disaster'], ['--planned', '--no-workers']]) {
      const first = await run([...argv, '--driver', 'local'], { stopAfter: 'hosting' });
      expect(first.code, first.text).toBe(0);
      expect(first.lines).toContain(`  ${clearedLine('client')}`); // the plan
      expect(first.given.client).toMatchObject(Object.fromEntries(COPIES.map((v) => [v, ''])));
      expect(Object.keys(first.given.admin ?? {})).toEqual(DB);
      expect(stage(first.state, 'hosting').cleared).toEqual([
        { target: 'client', line: clearedLine('client') },
      ]);

      // A value that appears before the resume changes nothing: the report says what was done.
      const resumed = await run([...argv, '--driver', 'local', '--resume'], {
        cwd: first.cwd,
        env: env({ SWITCH_CLIENT_REPORTING_TENANT_DATABASE_URL: copyUrl('main') }),
      });
      expect(resumed.code, resumed.text).toBe(0);
      const report = resumed.lines.slice(
        resumed.lines.findIndex((l) => l.includes('switch report:')),
      );
      expect(report).toContain(`  ${clearedLine('client')}`);
      expect(reportOf(resumed.state).lines).toContain(`  ${clearedLine('client')}`);
      assertNoValue(first.text + resumed.text + JSON.stringify(resumed.state));
    }
  });

  it('a switch of some pairs clears the copies of those only; one of the platform none', async () => {
    const one = await run(['--disaster', '--driver', 'local'], { names: ['b'] });
    expect(one.code, one.text).toBe(0);
    expect(stage(one.state, 'hosting').cleared?.map((l) => l.line)).toEqual([
      'client: REPORTING_TENANT_DATABASE_URL_B is cleared: it names a copy of the old primary; exports read the database itself until it names a copy of the new one',
    ]);
    expect(one.given.client).not.toHaveProperty('REPORTING_TENANT_DATABASE_URL');

    const platform = await run(['--disaster', '--driver', 'local'], { names: ['platform'] });
    expect(platform.code, platform.text).toBe(0);
    expect(stage(platform.state, 'hosting')).not.toHaveProperty('cleared');
    expect(platform.text).not.toContain('REPORTING_');
  });
});
