// TS6BS09a: the staff server beside registry rows that serve nobody, and the export of a tenant on a
// database that only the registry knows. A slow test (ERP_SLOW_TESTS=1): the rules run whole, without
// a restriction, so they get a platform database of the file's own, which is also the tenant
// database `main`; on the shared one they would open and clear the alerts of other files. Its
// registry holds beside `main`
//   prep    `preparing`  \ the environment names an admin URL of both that leads nowhere, so whoever
//   gone    `retired`    / still looks at one of them fails
//   nourl   `active`, with no connection of any role: no worker serves it and staff cannot ask it
//   reg     (the exports) `active`, a second database with its own id and rows, reached through its
//           sealed admin credential only
// A process that has no credential of a database does not reach it (T12H): that says nothing about its
// workers, and the alarm of such a database is `database_unreached`, which goes by what all hosts say.
// Neon is the stand-in `tools/neon-mock`, which records its calls; no live key is used.
import { rmSync } from 'node:fs';
import type { IsolationProbeOptions, IsolationReport } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { openQueue, type Queue } from '@erp/db/queue';
import { queueReader } from '@erp/db/queue-figures';
import { createTestTenant, withConn } from '@erp/db/testing';
import { type AppDeps, createApp } from '@erp/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type NeonMock, startNeonMock } from '../../../../tools/neon-mock/server.mjs';
import { maintainDatedParts } from '../../../db/src/dated-parts.ts';
import { loadDbEnv } from '../../../db/src/env.ts';
import { connect } from '../../../db/src/migrate.ts';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { setCredential } from '../../../db/src/registry-write.ts';
import { onlyDatabaseEnv, plantEveryTable, rowCounts } from '../../../db/test/lifecycle/support.ts';
import { newRing, register } from '../../../db/test/migrate/databases.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { runIsolationCheck } from '../../src/fleet/isolation.ts';
import { defaultFleetParts, runFleetTick } from '../../src/fleet/tick.ts';
import { PARTITIONS_SHORT_RULE } from '../../src/lifecycle/alert-rules.ts';
import { createArchiveRuns } from '../../src/lifecycle/archive.ts';
import { createExportRunner, exportTableNames } from '../../src/lifecycle/export.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { partsTick } from '../../src/lifecycle/parts-tick.ts';
import { lookAtDatabases } from '../../src/ops/look.ts';
import { setJobsQueueOpener } from '../../src/procedures/jobs.ts';
import { operationRow, stubStores } from '../lifecycle/delete-support.ts';
import { checkTables, exportedFile, readArchive, runExport } from '../lifecycle/export-support.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';

const RUN_MS = 60_000;
const DAY = 86_400_000;
const NOW = new Date();
const RING = newRing();
const NEON_KEY = 'registry-rows-stand-in-key';

let platform: ScratchPlatform;
let owner: ReturnType<typeof connect>;
const queues: Queue[] = [];
/** The databases whose queue the rules asked for. */
const asked: string[] = [];
let logged: string[] = [];
let ticks = 0;

/** The variable that names tenant database `id` for `role`, and the value it has for `main`. */
function tenantUrl(role: 'ADMIN' | 'MIGRATOR', id: string, of: ScratchPlatform) {
  const main = Object.keys(of.env).find((key) => key.startsWith(`${role}_TENANT_`));
  if (!main) throw new Error(`no tenant URL of ${role} in the environment of the run`);
  return { name: `${main}_${id.toUpperCase()}`, url: of.env[main] as string };
}

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const openAlerts = async (rule: string): Promise<string[]> =>
  (
    await sql<{ key: string }>(
      'select key from platform.alerts where rule = $1 and resolved_at is null order by key',
      [rule],
    )
  ).map((r) => r.key);

/**
 * The client's deployment, which `signin_rule_unmet` asks for its sign-in methods: no server runs
 * beside this file, so the client's own app answers that one address. Every other call goes out.
 */
function clientAnswers() {
  const client = createApp({} as AppDeps);
  const goOut = globalThis.fetch;
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    return new URL(request.url).pathname === '/api/signin/options'
      ? client.fetch(request)
      : goOut(request);
  });
}

/** Every rule of the product's `rules` part once, without a restriction or a seam. */
async function allRules(now = NOW): Promise<void> {
  const rules = defaultFleetParts().find((p) => p.name === 'rules');
  if (!rules) throw new Error('the tick has no rules part');
  ticks += 1;
  const client = clientAnswers();
  const summary = await runFleetTick({
    budgetMs: RUN_MS,
    now,
    cursorPrefix: `registry_rows_${ticks}`,
    parts: [rules],
  }).finally(() => client.mockRestore());
  expect(summary.errors).toEqual([]);
  expect(summary.parts.rules?.ran).toBe(true);
}

/** A probe that records the ids it is asked for and finds a defect in those of `broken`. */
function fakeProbe(broken: readonly string[] = []) {
  const probed: string[] = [];
  const probe = async (o: IsolationProbeOptions = {}): Promise<IsolationReport> => {
    const id = o.databaseIds?.[0] ?? '';
    probed.push(id);
    const defects = broken.includes(id)
      ? [{ code: 'rls_off' as const, relation: 'tenant.things', detail: 'row security is off' }]
      : [];
    return {
      ok: defects.length === 0,
      checkedAt: NOW.toISOString(),
      durationMs: 1,
      databases: [{ id, relations: 1, defects }],
    };
  };
  return { probe, probed };
}

const failedRules = (): string[] =>
  logged.filter((l) => l.includes('rule_failed') && !SIGNIN_UNSEEN.test(l));
/**
 * `signin_rule_unmet` has a claim per database, of a host that reaches it (T12H): no host looks at
 * `nourl`, so the rule never says that no workspace has an unmet rule.
 */
const SIGNIN_UNSEEN = /rule signin_rule_unmet .*not every workspace could be looked at yet/;

beforeAll(async () => {
  platform = createScratchPlatform('fleetreg');
  for (const [key, value] of Object.entries(onlyDatabaseEnv(platform.env))) vi.stubEnv(key, value);
  vi.stubEnv('DATABASE_SECRET_KEYS', RING.text);
  vi.stubEnv('ALERT_EMAILS', '');
  vi.stubEnv('NEON_API_KEY', '');
  resetRegistryCaches();
  owner = connect(platform.urls.migrator);
  await register(owner, 'prep', { state: 'preparing' });
  await register(owner, 'gone', { state: 'retired' });
  await register(owner, 'nourl', { state: 'active' });
  // The credential of the queue is there, under a ring this staff process does not hold (TS6BS14d).
  vi.stubEnv('DATABASE_DISPATCH_SECRET_KEYS', undefined);
  await setCredential(
    owner,
    { id: 'nourl', role: 'dispatch' },
    loadDbEnv('dispatch').tenantUrls.main as string,
    { keys: RING.keys, dispatchKeys: () => newRing().keys },
  );
  for (const id of ['prep', 'gone']) {
    const { name, url } = tenantUrl('ADMIN', id, platform);
    const nowhere = new URL(url);
    nowhere.pathname = '/erp_t12a_fleetreg_nowhere';
    vi.stubEnv(name, nowhere.toString());
  }
  // The product's own reader, written down.
  setJobsQueueOpener(async (databaseId) => {
    asked.push(databaseId);
    return queueReader(databaseId);
  });
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  setJobsQueueOpener(null);
  for (const queue of queues) await queue.close({ timeoutMs: 1000 });
  await owner?.end({ timeout: 5 });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetRegistryCaches();
  platform?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args.join(' ')));
  }
});

describe('the rules and the hourly parts beside rows that serve nobody', () => {
  it('worker_down opens for main, database_unreached for an active row that nobody can connect to; a preparing or retired row is never asked', async () => {
    const queue = await openQueue({ databaseId: 'main' });
    queues.push(queue);
    await queue.beat(
      { id: newId(), kind: 'worker', queues: ['bulk'] },
      { at: new Date(NOW.getTime() - 600_000) },
    );
    await lookAtDatabases({ host: 'registry-rows' });
    await allRules();
    expect(await openAlerts('worker_down')).toEqual(['worker_down:main:worker']);
    expect(await openAlerts('database_unreached')).toEqual(['database_unreached:nourl']);
    // `jobs_failing` does not call it 0 failures that one database could not be asked.
    expect(failedRules()).toEqual([
      expect.stringMatching(/rule_failed rule jobs_failing .*not every database could be asked/),
    ]);
    expect([...new Set(asked)].sort()).toEqual(['main', 'nourl']);
    expect(logged.filter((l) => l.startsWith('alerts.database_unavailable'))).toEqual([]);
    // Nothing asked for the credential of the queue's role.
    expect(logged.join('\n')).not.toContain('"role":"dispatch"');
    expect(logged.join('\n')).not.toMatch(/postgres(ql)?:\/\//);
  });

  it('jobs_failing counts the failures of main', async () => {
    const queue = queues[0] as Queue;
    for (let i = 0; i < 20; i++) {
      await queue.failures.add({
        id: newId(),
        queue: 'bulk',
        job: 'registry.rows',
        tenantId: newId(),
        attempts: 3,
        code: 'internal',
        message: 'it failed',
      });
    }
    await allRules();
    expect(await openAlerts('jobs_failing')).toEqual(['jobs_failing']);
    expect([...new Set(asked)].sort()).toEqual(['main', 'nourl']);
  });

  it('the isolation check without a list probes neither the preparing nor the retired row', async () => {
    const { probe, probed } = fakeProbe();
    const check = await runIsolationCheck({ now: NOW, probe });
    expect(probed).toEqual(['main', 'nourl']);
    expect(check.databases.map((d) => d.id)).toEqual(['main', 'nourl']);
    expect(check.ok).toBe(true);
  });

  it('an open isolation alert of a database set to retired clears; that of main stays', async () => {
    await register(owner, 'leaving', { state: 'active' });
    const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
    await runIsolationCheck({ now: at(1), probe: fakeProbe(['main', 'leaving']).probe });
    const both = ['isolation_defect:leaving', 'isolation_defect:main'];
    expect(await openAlerts('isolation_defect')).toEqual(both);
    await allRules(at(1));
    expect(await openAlerts('isolation_defect')).toEqual(both);

    await owner.unsafe(`update platform.databases set state = 'retired' where id = 'leaving'`);
    // The next check does not name it any more, so its last one still tells of the defect.
    const { probe, probed } = fakeProbe(['main']);
    await runIsolationCheck({ now: at(2), probe });
    expect(probed).not.toContain('leaving');
    await allRules(at(2));
    expect(await openAlerts('isolation_defect')).toEqual(['isolation_defect:main']);
  });

  it('the hourly look at the parts reads main and skips both rows', async () => {
    const report = vi.fn();
    const summary = await partsTick({
      deadline: Number.POSITIVE_INFINITY,
      report,
      requestId: 'registry-rows',
      seams: { now: () => NOW },
    });
    expect(summary).toEqual({
      read: 1,
      skipped: 1,
      failed: 0,
      warnings: 0,
      unreached: ['nourl'],
    });
    expect(report).not.toHaveBeenCalled();
    const cursors = await sql<{ name: string }>(
      `select name from platform.job_cursors where name like 'lifecycle.parts:%' order by name`,
    );
    // The hour of the one this process does not reach is left to another host (T12H).
    expect(cursors.map((r) => r.name)).toEqual(['lifecycle.parts:main']);
  });

  it('partitions_short opens for main and skips both rows', async () => {
    const later = new Date(NOW.getTime() + 40 * DAY);
    await evaluateRules({ rules: [PARTITIONS_SHORT_RULE], now: later });
    expect(failedRules()).toEqual([]);
    expect(await openAlerts('partitions_short')).toEqual(['partitions_short:main:outbox_v2']);
  });

  it('the archive tick makes the runs of main and skips both rows', async () => {
    const from = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() - 14, 1));
    await maintainDatedParts('main', { from });
    const report = await createArchiveRuns()({
      now: NOW,
      left: () => RUN_MS,
      cursorPrefix: 'registry_rows',
    });
    expect(report).toEqual({ ran: true, units: 1 });
    const rows = await sql<{ database_id: string }>(
      'select database_id from platform.archive_runs',
    );
    expect(rows).toEqual([{ database_id: 'main' }]);
  });
});

describe('the rules beside a served database that cannot be asked', () => {
  /** A closed port: every connection of `down` is refused. */
  const closed = (url: string): string => {
    const to = new URL(url);
    to.port = '1';
    return to.toString();
  };
  const dispatchVar = 'DISPATCH_TENANT_DATABASE_URL_DOWN';
  /** An alert of `down` that was opened while it could still be asked. */
  const openedBefore = (rule: string, key: string) =>
    sql(
      `insert into platform.alerts (id, key, rule, severity, code, subject_kind, subject_id)
       values ($1::uuid, $2, $3, 'warning', $3, 'database', 'down')`,
      [newId(), key, rule],
    );
  /** The alerts of `main` are closed, so that a rule which still sees `main` opens them again. */
  const closeThoseOfMain = () =>
    sql(`update platform.alerts set resolved_at = now() where subject_id is distinct from 'down'`);

  beforeAll(async () => {
    await register(owner, 'down', { state: 'active' });
    await setCredential(
      owner,
      { id: 'down', role: 'admin' },
      closed(platform.urls.admin),
      RING.keys,
    );
    vi.stubEnv(dispatchVar, closed(loadDbEnv('dispatch').tenantUrls.main as string));
    resetRegistryCaches();
    await openedBefore('worker_down', 'worker_down:down:staff');
    await openedBefore('worker_down', 'worker_down:down:worker');
    await openedBefore('partitions_short', 'partitions_short:down:outbox_v2');
  });
  afterAll(async () => {
    vi.stubEnv(dispatchVar, '');
    await sql(`delete from platform.alerts where subject_id = 'down'`);
    await owner.unsafe(`delete from platform.database_credentials where database_id = 'down'`);
    await owner.unsafe(`delete from platform.databases where id = 'down'`);
    resetRegistryCaches();
  });

  const notReached = (rule: string) =>
    logged.filter((l) => l.startsWith(`fleet: ${rule}.database_not_reached`));
  /** The same of the two queue rules, which ask in a way of their own (track TS6C). */
  const unavailable = (rule: string) =>
    logged.filter((l) => l.startsWith(`alerts.database_unavailable {"rule":"${rule}"`));

  it(
    'worker_down and jobs_failing still open for main, and what is open for the other one stays open',
    async () => {
      await closeThoseOfMain();
      await allRules();
      expect(failedRules()).toEqual([]);
      expect(await openAlerts('worker_down')).toEqual([
        'worker_down:down:staff',
        'worker_down:down:worker',
        'worker_down:main:worker',
      ]);
      expect(await openAlerts('jobs_failing')).toEqual(['jobs_failing']);
      for (const rule of ['worker_down', 'jobs_failing']) {
        expect(unavailable(rule).sort()).toEqual([
          expect.stringContaining(`{"rule":"${rule}","databaseId":"down"`),
        ]);
      }
      // Too few failures in the databases that answer say nothing about all of them.
      const failures = await sql<{ n: number }>('select count(*)::int as n from jobs.failures');
      expect(failures[0]?.n).toBe(20);
      await sql(`delete from jobs.failures where id = (select id from jobs.failures limit 1)`);
      await allRules();
      expect(await openAlerts('jobs_failing')).toEqual(['jobs_failing']);
      expect(failedRules()).toEqual([
        expect.stringMatching(/rule_failed rule jobs_failing .*not every database could be asked/),
      ]);
      expect(logged.join('\n')).not.toMatch(/postgres(ql)?:\/\//);
    },
    RUN_MS,
  );

  it(
    'the hourly isolation check raises an alert of its own for the one that cannot be asked',
    async () => {
      await runIsolationCheck({ now: new Date(NOW.getTime() + DAY) });
      expect(await openAlerts('isolation_defect')).toContain('isolation_defect:down');
    },
    RUN_MS,
  );

  it.each([
    ['refuses the connection', 'down'],
    ['has a credential that does not open', 'sealed'],
    ['has no admin connection', 'unset'],
  ])(
    'partitions_short still opens for main when a database %s',
    async (_, id) => {
      if (id !== 'down') await register(owner, id, { state: 'active' });
      if (id === 'sealed') {
        const url = platform.urls.admin;
        await setCredential(owner, { id, role: 'admin' }, url, newRing('k2').keys);
      }
      resetRegistryCaches();
      await closeThoseOfMain();
      const later = new Date(NOW.getTime() + 40 * DAY);
      try {
        await evaluateRules({ rules: [PARTITIONS_SHORT_RULE], now: later });
      } finally {
        if (id !== 'down') {
          await owner.unsafe('delete from platform.database_credentials where database_id = $1', [
            id,
          ]);
          await owner.unsafe('delete from platform.databases where id = $1', [id]);
        }
      }
      expect(failedRules()).toEqual([]);
      expect(await openAlerts('partitions_short')).toEqual([
        'partitions_short:down:outbox_v2',
        'partitions_short:main:outbox_v2',
      ]);
      expect(notReached('partitions_short').join('\n')).toContain(`{"database":"${id}"`);
    },
    RUN_MS,
  );

  it(
    'the hourly isolation check raises the alert of the database that cannot be asked',
    async () => {
      const check = await runIsolationCheck({ now: new Date(NOW.getTime() + 3 * 3_600_000) });
      expect(check.databases.find((d) => d.id === 'down')?.error).toBeDefined();
      expect(await openAlerts('isolation_defect')).toContain('isolation_defect:down');
    },
    RUN_MS,
  );
});

describe('the export of a tenant whose database has no Neon branch to read', () => {
  let second: ScratchPlatform;
  let mock: NeonMock;
  let tenantId = '';
  let held: Record<string, number> = {};
  let stores: ReturnType<typeof stubStores> | undefined;

  const neonCalls = async (): Promise<string[]> =>
    ((await (await fetch(`${mock.url}/_mock/calls`)).json()) as { calls: string[] }).calls;

  /** One export with the product's own source: read live, without a call to Neon, whole. */
  async function expectLiveExport(): Promise<void> {
    const op = await createOperation(tenantId, 'export', { notBefore: NOW });
    const ran = await runExport(op.id, { runner: createExportRunner(), start: NOW, maxRuns: 5 });
    expect(ran.state).toBe('done');
    expect((await operationRow(op.id))?.cursor.source).toEqual({ kind: 'live' });
    expect(await neonCalls()).toEqual([]);
    const store = opsStore();
    if (!store) throw new Error('no ops store');
    const archive = readArchive(await exportedFile(op.id, store));
    await checkTables(archive, tenantId, 10_000, 'live', held);
  }

  beforeAll(async () => {
    stores = stubStores();
    second = createScratchPlatform('fleetregb');
    await withConn(
      'migrator',
      'tenant',
      (c) =>
        c.query(
          `insert into hosting.settings (key, value) values ('database_id', 'reg')
           on conflict (key) do update set value = excluded.value`,
        ),
      second.env,
    );
    // So does the record of its reach: a database that says it is another one is not opened (T12H).
    const other = connect(second.urls.migrator);
    await other.unsafe(`update staff_reach.record set database_id = 'reg'`);
    await other.end({ timeout: 5 });
    await register(owner, 'reg', { state: 'active' });
    // The placement trigger keeps the database only when it takes new tenants.
    await owner.unsafe(`update platform.databases set accepts_new = true where id = 'reg'`);
    await setCredential(owner, { id: 'reg', role: 'admin' }, second.urls.admin, RING.keys);
    resetRegistryCaches();
    // The tenant's rows are planted as the migrator, whose variable is there for that only.
    const { name, url } = tenantUrl('MIGRATOR', 'reg', second);
    vi.stubEnv(name, url);
    try {
      const made = await createTestTenant({ database: 'reg' });
      expect(made.databaseId).toBe('reg');
      tenantId = made.tenantId;
      await plantEveryTable('tenant:reg', tenantId);
      const tables = await getTenantDb(tenantId, 'admin').read((tx) => exportTableNames(tx));
      held = await rowCounts('tenant:reg', tenantId, tables);
      // The tenant has no row in `main`: what an export holds came from its own database.
      const onMain = await rowCounts('tenant', tenantId, tables);
      expect(Object.values(onMain).every((n) => n === 0)).toBe(true);
    } finally {
      vi.stubEnv(name, '');
    }
    expect(Object.values(held).filter((n) => n > 0).length).toBeGreaterThan(50);
    mock = await startNeonMock({ port: 0 });
    vi.stubEnv('NEON_API_KEY', NEON_KEY);
    vi.stubEnv('NEON_API_URL', mock.apiUrl);
    vi.stubEnv('NEON_PROJECT_ID', 'registry-rows-platform');
  }, SCRATCH_TIMEOUT_MS);

  afterAll(async () => {
    await mock?.close();
    vi.stubEnv('NEON_API_KEY', '');
    for (const dir of [stores?.objectsDir, stores?.opsDir]) {
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
    second?.drop();
  }, SCRATCH_TIMEOUT_MS);

  it(
    'a registry database is read live, never in the project of the platform',
    async () => {
      await expectLiveExport();
    },
    RUN_MS,
  );

  it(
    'a registry database with a project of its own named is read live too',
    async () => {
      vi.stubEnv('NEON_PROJECT_ID_REG', 'registry-rows-own');
      try {
        await expectLiveExport();
      } finally {
        vi.stubEnv('NEON_PROJECT_ID_REG', '');
      }
    },
    RUN_MS,
  );

  it(
    'a database of the environment without a project of its own is read live',
    async () => {
      const { name, url } = tenantUrl('ADMIN', 'reg', second);
      vi.stubEnv(name, url);
      try {
        await expectLiveExport();
      } finally {
        vi.stubEnv(name, '');
      }
    },
    RUN_MS,
  );
});
