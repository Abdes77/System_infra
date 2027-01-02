// A tenant restore leaves every other tenant untouched (KR1) and gives the restored tenant its
// restore point (KR2), on both layouts (docs/design/part-38.md §5, §9; TRST1S11a). Other test
// files write to the shared test databases while this one runs, so it works in scratch databases
// of its own (`scratch.ts`, prefix `erp_trst1_`): one database under `pnpm test`, a platform and
// the tenant databases `main` and `b` under `pnpm test:split` (ERP_TEST_ENV).
// - Setup: tenants A and B (B in `b` under split), a user who is a member of both with a session
//   in each, a staff owner, a row in every restore and kept table (files among them) and pending
//   events in both, one fake capture (tag of its own); after it more rows, a member added to both,
//   an invitation in both; the feature switched on for A with `overrides.setFeature`.
// - After all setup: a fingerprint of every row of every schema of every database (primary key,
//   or the row's md5 for a table without one; `xmin`; `md5(row::text)`).
// - Two flows, each a dry run then a real run of A, each followed by the comparison:
//   1. the admin app in process (`adminTestApp`, an injected staff session) with the staff job
//      drained in process by the jobs harness (no worker);
//   2. the command (`main(argv)` of tools/tenant-restore/cli.ts) on the same environment.
// - The comparison: every row that is not A's keeps its key, `xmin` and `md5`; the only new or
//   changed rows that are not A's are those of `platform.tenant_restore_runs` and
//   `platform.staff_audit` (the flow's); A's restore tables equal the capture.
import {
  commitChange,
  getTenantDb,
  type JsonObject,
  setDbRole,
  TENANT_TABLES,
  type TenantTableInfo,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { addOrganizationMember, findOrCreateUser, provisionOrganization } from '@erp/server/auth';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { main } from '../../../../tools/tenant-restore/cli.ts';
import { registerTenantRestoreJob, setRestoreRuntime } from '../../src/jobs/tenant-restore.ts';
import { loadRestoreRun, type RestoreRun } from '../../src/restore/engine.ts';
import { OUTSIDE_TENANT_COLUMNS } from '../../src/restore/outside.ts';
import { passHere, runStaffTasks, startPassesBy } from '../../src/staff-tasks/index.ts';
import { adminTestApp } from '../../src/testing.ts';
import {
  createScratchLayout,
  databasesStartingWith,
  psqlRows,
  SCRATCH_LAYOUT_TIMEOUT_MS,
  type ScratchLayout,
  TRST1_DB_PREFIX,
} from './scratch.ts';
import {
  backdateTenant,
  RESTORE_TEST_PLAN,
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import {
  appliedEntries,
  type Compare,
  captureOf,
  fillTables,
  liveRows,
  onTenant,
  snapshotRows,
  takeEmptySettings,
  VERSIONED,
  versionsOf,
} from './swap-support.ts';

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

const SPLIT = process.env.ERP_TEST_ENV === 'split';
const LABEL = SPLIT ? 'split' : 'one';
const kit = restoreKit(`admin-restore-others-${LABEL}`);
const HOOK_MS = SCRATCH_LAYOUT_TIMEOUT_MS;
const CASE_MS = 120_000;
const hex = () => newId().replaceAll('-', '').slice(-10);
const REASON = `other tenants ${hex()}`;
const MAIL_TOPIC = 'otherstest.mail.send';
const STOP = new Set(['done', 'failed', 'cancelled', 'needs_command']);
/** The schemas of every database the comparison reads. */
const SCHEMAS = ['tenant', 'jobs', 'meta', 'pgboss', 'platform', 'auth', 'staff'];
/** The only tables whose new or changed rows may be other than A's: the flow's own records. */
const ALLOWED_NOT_A = ['platform.tenant_restore_runs', 'platform.staff_audit'];

const byKind = (kind: TenantTableInfo['restore']) =>
  Object.entries(TENANT_TABLES)
    .filter(([, info]) => info.restore === kind)
    .map(([name]) => name)
    .sort();
const RESTORE_TABLES = byKind('restore');
const KEEP_TABLES = byKind('keep');
/** The configuration's tables get their rows from the configuration store, not the factories. */
const CONFIG_TABLES = [
  'config_versions',
  'config_state',
  'config_draft_entries',
  'config_object_revs',
];
const FILL = [...RESTORE_TABLES.filter((t) => !CONFIG_TABLES.includes(t)), ...KEEP_TABLES];

let layout: ScratchLayout | undefined;
/** The values the run's environment had before the scratch URLs replaced them. */
const targetEnvBefore = new Map<string, string | undefined>();
let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let sharedId = '';
let newcomerId = '';
let at: Date;
let captures: string[] = [];
let api: ReturnType<typeof adminTestApp>;
let before: Fingerprint;

// ---- the fingerprint of every row ----

interface Print {
  db: string;
  table: string;
  /** `xmin` and `md5(row::text)`. */
  print: string;
  /** The row is A's: its tenant column holds A, or (a queue job) its data names A. */
  isA: boolean;
}
/** `<database>|<schema.table>|<key>` to the row's print. */
type Fingerprint = Map<string, Print>;

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** One database's rows of the compared schemas, as the local superuser (no policy applies). */
function fingerprintOf(db: string, tenantId: string, into: Fingerprint): void {
  if (!/^[0-9a-f-]{36}$/.test(tenantId)) throw new Error('not a tenant id');
  const tables = psqlRows(
    db,
    `select n.nspname, c.relname,
            coalesce((select string_agg(format('t.%I', a.attname), ', ' order by k.ord)
                        from pg_catalog.pg_index i
                        cross join lateral unnest(i.indkey::int2[]) with ordinality k(attnum, ord)
                        join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                       where i.indrelid = c.oid and i.indisprimary), '') as key,
            coalesce((select string_agg(a.attname, ',' order by a.attname)
                        from pg_catalog.pg_attribute a
                       where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                         and a.attname = any(array[${OUTSIDE_TENANT_COLUMNS.map((x) => `'${x}'`).join(', ')}])),
                     '') as cols,
            exists (select 1 from pg_catalog.pg_attribute a
                     where a.attrelid = c.oid and a.attname = 'data' and not a.attisdropped
                       and a.atttypid in ('json'::regtype, 'jsonb'::regtype)) as has_data
       from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = any(array[${SCHEMAS.map((s) => `'${s}'`).join(', ')}])
        and c.relkind = 'r'
      order by 1, 2`,
  );
  if (tables.length === 0) return;
  const selects = tables.map(([schema = '', table = '', key = '', cols = '', hasData = '']) => {
    const name = `${schema}.${table}`;
    const keyExpr = key ? `json_build_array(${key})::text` : `'md5:' || md5(t::text)`;
    const mine: string[] = cols
      .split(',')
      .filter(Boolean)
      .map((col) => `t.${quote(col)}::text = '${tenantId}'`);
    if (hasData === 't' && schema === 'pgboss') {
      mine.push(`position('${tenantId}' in coalesce(t.data::text, '')) > 0`);
    }
    const isA = mine.length > 0 ? `coalesce(${mine.join(' or ')}, false)` : 'false';
    return `select '${name}', ${keyExpr}, t.xmin::text || '|' || md5(t::text), (${isA})::text
              from ${quote(schema)}.${quote(table)} t`;
  });
  const rows = psqlRows(db, selects.join('\nunion all\n'));
  const seen = new Map<string, number>();
  for (const [table = '', key = '', print = '', isA = ''] of rows) {
    // A table without a primary key keys a row by its md5: identical rows are counted apart.
    const base = `${db}|${table}|${key}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    into.set(n === 1 ? base : `${base}#${n}`, { db, table, print, isA: isA === 'true' });
  }
}

/** Every row of every compared schema of every scratch database. */
function fingerprint(): Fingerprint {
  const out: Fingerprint = new Map();
  for (const db of (layout as ScratchLayout).databases) fingerprintOf(db, a.tenantId, out);
  return out;
}

interface Comparison {
  /** Rows not A's that are gone or changed, or new outside the allowed tables. */
  violations: string[];
  /** New or changed rows not A's of the allowed tables, by table. */
  allowed: Record<string, number>;
}

/** KR1: what changed since `then` beyond A's rows and the allowed tables. */
function compare(then: Fingerprint, now: Fingerprint): Comparison {
  const violations: string[] = [];
  const allowed: Record<string, number> = {};
  const allow = (table: string) => {
    allowed[table] = (allowed[table] ?? 0) + 1;
  };
  for (const [key, row] of then) {
    if (row.isA) continue;
    const after = now.get(key);
    if (!after) violations.push(`removed ${key}`);
    else if (after.print === row.print) continue;
    else if (ALLOWED_NOT_A.includes(row.table)) allow(row.table);
    else violations.push(`changed ${key}`);
  }
  for (const [key, row] of now) {
    if (row.isA || then.has(key)) continue;
    if (ALLOWED_NOT_A.includes(row.table)) allow(row.table);
    else violations.push(`added ${key}`);
  }
  return { violations: violations.sort(), allowed };
}

const platformSql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** The staff log rows written since `then` that are not our staff member's rows about A. */
async function strayStaffRows(then: Fingerprint): Promise<string[]> {
  const known = new Set<string>();
  for (const key of then.keys()) {
    const [, table, id] = key.split('|');
    if (table === 'platform.staff_audit' && id) known.add(String(JSON.parse(id)[0]));
  }
  const rows = await platformSql<{ id: string; staff_id: string | null; target: string | null }>(
    'select id::text as id, staff_id::text as staff_id, target from platform.staff_audit',
  );
  return rows
    .filter((r) => !known.has(r.id))
    .filter(
      (r) =>
        r.staff_id !== staff.staffId ||
        (r.target !== a.tenantId && r.target !== `tenant:${a.tenantId}`),
    )
    .map((r) => `${r.id} ${r.staff_id ?? ''} ${r.target ?? ''}`);
}

// ---- KR2 ----

/** How each restore table is compared with the capture (the republished version aside). */
function restoreCompare(newVersion: number | null): Record<string, Compare> {
  const out: Record<string, Compare> = {};
  for (const table of RESTORE_TABLES) out[table] = {};
  // The built-in step `records.versions.raise` gives these rows a version of its own.
  for (const table of VERSIONED) out[table] = { leaveOut: ['version'] };
  if (newVersion !== null) {
    out.config_versions = { where: `t.version <> ${Number(newVersion)}` };
    out.config_state = { leaveOut: ['published_version', 'draft_base_version', 'draft_rev'] };
  }
  // The built-in step `records.imports.stop` fails every import the capture holds `queued` or
  // `running` (design part 6, 2.11): its status, end and errors are the step's, the rest restored.
  out.imports = { leaveOut: ['status', 'finished_at', 'errors'] };
  return out;
}

/** KR2: every restore table of A equals the capture's, table by table. */
async function expectRestored(run: RestoreRun, changes: number): Promise<void> {
  const applied = (await appliedEntries(a.tenantId, run.id))[0] as JsonObject | undefined;
  const config = applied?.config as JsonObject | null | undefined;
  const version = config && typeof config.version === 'number' ? config.version : null;
  const cmp = restoreCompare(version);
  // Every row of such a table has the one version the entry names.
  const given = applied?.versions as Record<string, number>;
  for (const [table, seen] of Object.entries(await versionsOf(a.tenantId))) {
    if (given[table] !== undefined)
      expect([table, seen]).toEqual([table, { top: given[table], one: true }]);
  }
  expect(Object.keys(given).length).toBeGreaterThanOrEqual(VERSIONED.length - 1);
  const live = await liveRows(a.tenantId, cmp);
  const snap = await snapshotRows(a.tenantId, await captureOf(a.tenantId, captures), cmp);
  // Each change of A after the capture made one more setting.
  expect(await takeEmptySettings(a.tenantId, live, snap)).toHaveLength(changes);
  for (const table of RESTORE_TABLES) expect([table, live[table]]).toEqual([table, snap[table]]);
}

// ---- setup helpers ----

/** A pending event of the tenant, written by a change (with its pointer). */
async function writeMail(tenant: RestoreTestTenant): Promise<void> {
  await commitChange(getTenantDb(tenant.tenantId), {
    actor: { userId: tenant.ownerId, staffId: null, requestId: newId() },
    action: 'otherstest.mail',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [{ topic: MAIL_TOPIC, payload: {} }],
  });
}

/** Tenant B: in database `b` under split, else beside A; an owner and an organization. */
async function seedTenantB(): Promise<RestoreTestTenant> {
  const subdomain = `rstb${hex()}`;
  const ownerEmail = `owner.${subdomain}@restore.test`;
  const tenant = await createTestTenant({
    subdomain,
    planKey: RESTORE_TEST_PLAN,
    database: SPLIT ? 'b' : 'main',
  });
  const ownerId = await findOrCreateUser(ownerEmail);
  await provisionOrganization(
    tenant.tenantId,
    `Tenant ${subdomain}`,
    ownerId,
    undefined,
    tenant.host,
  );
  await backdateTenant(tenant.tenantId);
  return {
    tenantId: tenant.tenantId,
    subdomain,
    host: tenant.host,
    users: { [ownerEmail]: ownerId },
    ownerEmail,
    ownerId,
  };
}

/** A session of the user in the tenant, as a sign-in leaves it. */
async function insertSession(userId: string, tenantId: string): Promise<void> {
  await platformSql(
    `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id,
                               active_organization_id)
     values ($1::uuid, now() + interval '1 day', $2, now(), $3::uuid, $4::uuid, $4::uuid)`,
    [newId(), `tok-${newId()}`, userId, tenantId],
  );
}

/** A pending invitation to the tenant. */
async function insertInvitation(tenant: RestoreTestTenant): Promise<void> {
  await platformSql(
    `insert into auth.invitation (id, organization_id, email, role, expires_at, inviter_id)
     values ($1::uuid, $2::uuid, $3, 'member', now() + interval '7 days', $4::uuid)`,
    [newId(), tenant.tenantId, `invited.${hex()}@restore.test`, tenant.ownerId],
  );
}

/** The user's memberships, by tenant. */
async function membershipsOf(userId: string): Promise<string[]> {
  const rows = await platformSql<{ organization_id: string }>(
    'select organization_id::text as organization_id from auth.member where user_id = $1::uuid',
    [userId],
  );
  return rows.map((r) => r.organization_id).sort();
}

/** How often `drive` looks again while the run goes on (`again` comes back after one second). */
const POLL_MS = 200;
/** How long `drive` waits in all between its looks: 60 waits of 1.1 s, as before. */
const DRIVE_WAIT_MS = 60 * 1_100;

/** Runs A's jobs (only the restore job is registered) until the run stops. */
async function drive(runId: string): Promise<RestoreRun> {
  for (let waited = 0; ; waited += POLL_MS) {
    await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    const run = (await loadRestoreRun(runId)) as RestoreRun;
    if (STOP.has(run.state)) return run;
    if (waited >= DRIVE_WAIT_MS) break;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`the run ${runId} did not stop`);
}

/** Runs the command; answers its exit code and the lines it printed. */
async function command(argv: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, {
    source: kit.source,
    io: { out: (line) => void out.push(line), err: (line) => void err.push(line) },
  });
  return { code, out, err };
}

/** The run id of the command's last line `tenant:restore <run id>: ...`. */
const runIdOf = (lines: string[]): string => {
  const m = /^tenant:restore ([0-9a-f-]{36}): /.exec(lines.at(-1) ?? '');
  if (!m?.[1]) throw new Error(`no run id in ${JSON.stringify(lines)}`);
  return m[1];
};

/** Changes A after a flow, so the next real run has work to do (A's rows only). */
async function changeA(): Promise<void> {
  await fillTables(a.tenantId, FILL);
  await writeMail(a);
  await addOrganizationMember(a.tenantId, newcomerId);
}

/** After a real run: KR1 against the fingerprint, KR2, and the sign-in rows of the shared users. */
async function expectOnlyARestored(real: RestoreRun, changes: number): Promise<void> {
  const { violations, allowed } = compare(before, fingerprint());
  expect(violations).toEqual([]);
  expect(Object.keys(allowed).every((t) => ALLOWED_NOT_A.includes(t))).toBe(true);
  expect(allowed['platform.staff_audit'] ?? 0).toBeGreaterThan(0);
  expect(await strayStaffRows(before)).toEqual([]);
  await expectRestored(real, changes);
  // The member added to both after the point lost A only; the shared user keeps both.
  expect(await membershipsOf(newcomerId)).toEqual([b.tenantId]);
  expect(await membershipsOf(sharedId)).toEqual([a.tenantId, b.tenantId].sort());
}

beforeAll(async () => {
  layout = createScratchLayout(LABEL);
  for (const [key, value] of Object.entries(layout.env)) {
    targetEnvBefore.set(key, process.env[key]);
    process.env[key] = value;
  }
  await kit.cleanUp();
  // As `pnpm seed:platform` does: the key exists, so `overrides.setFeature` may name it.
  await platformSql('insert into platform.features (key) values ($1) on conflict do nothing', [
    'tenant_restore',
  ]);
  // A first: its seeding makes the plan B's tenant row names. Then the staff member, B and the
  // shared user, which are independent of each other: made side by side.
  a = await seedRestoreTenant('a');
  // A's records are written to the old table, so A is in the old layout: a restore leaves the old
  // tables of a `split` tenant alone (migration 3812).
  await setRecordStorage(a.tenantId, 'legacy');
  [staff, b, sharedId] = await Promise.all([
    restoreStaffOwner(),
    seedTenantB(),
    findOrCreateUser(`shared.${hex()}@restore.test`),
  ]);
  await Promise.all(
    [a, b].map(async (tenant) => {
      await addOrganizationMember(tenant.tenantId, sharedId);
      await insertSession(sharedId, tenant.tenantId);
      await fillTables(tenant.tenantId, FILL);
      await writeMail(tenant);
    }),
  );
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  captures = await kit.capture(takenAt);

  // After the capture: more rows and events in both, a member of both, an invitation in both.
  newcomerId = await findOrCreateUser(`newcomer.${hex()}@restore.test`);
  await Promise.all(
    [a, b].map(async (tenant) => {
      await fillTables(tenant.tenantId, FILL);
      await writeMail(tenant);
      await addOrganizationMember(tenant.tenantId, newcomerId);
      await insertInvitation(tenant);
    }),
  );
  await onTenant(a.tenantId, (q) =>
    q(
      `insert into tenant.records (tenant_id, id, type_id, data) values ($1::uuid, $2::uuid,
         $3::uuid, '{}'::jsonb)`,
      [a.tenantId, newId(), newId()],
    ),
  );

  api = adminTestApp({
    session: { staffId: staff.staffId, roleKey: 'owner', secondFactor: true },
  });
  const res = await api.call('overrides.setFeature', {
    tenantId: a.tenantId,
    key: 'tenant_restore',
    enabled: true,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  setRestoreRuntime({ source: kit.source });
  // The pass of a request without its look at the databases, which notes what this host reaches: no part of
  // a restore, and the comparison of every row stays exact.
  startPassesBy(() => void runStaffTasks({ budgetMs: 20_000 }));
  // The admin process's role: the staff job's event is queued from staff code only.
  setDbRole('admin');
  resetJobs();
  registerTenantRestoreJob();

  before = fingerprint();
}, HOOK_MS);

afterAll(async () => {
  startPassesBy(passHere);
  setRestoreRuntime({});
  setDbRole('client');
  resetJobs();
  try {
    await closeJobsHarness();
    await kit.cleanUp();
    expect(await kit.leftovers()).toEqual([]);
  } finally {
    for (const [key, value] of targetEnvBefore) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    const mine = layout?.databases ?? [];
    layout?.drop();
    expect(databasesStartingWith(TRST1_DB_PREFIX).filter((d) => mine.includes(d))).toEqual([]);
  }
}, HOOK_MS);

describe('a restore of A leaves every other row alone and A at its point', () => {
  it(
    'through the admin app and the staff job: a dry run, then a real run',
    async () => {
      const preview = await api.call('tenantRestore.preview', {
        tenantId: a.tenantId,
        at: at.toISOString(),
        reason: REASON,
      });
      expect(preview.status, JSON.stringify(preview.data)).toBe(200);
      const dryId = (preview.data as { runId: string }).runId;
      const dry = await drive(dryId);
      expect([dry.state, dry.errorCode, dry.dryRun]).toEqual(['done', null, true]);
      // A dry run changes nothing but A's rows and the flow's records.
      expect(compare(before, fingerprint()).violations).toEqual([]);
      expect(await membershipsOf(newcomerId)).toEqual([a.tenantId, b.tenantId].sort());

      const start = await api.call('tenantRestore.start', {
        previewRunId: dryId,
        confirmSubdomain: a.subdomain,
        confirmAccessChanges: true,
      });
      expect(start.status, JSON.stringify(start.data)).toBe(200);
      const real = await drive((start.data as { runId: string }).runId);
      expect([real.state, real.errorCode, real.dryRun]).toEqual(['done', null, false]);
      expect(real.swappedAt).not.toBeNull();
      await expectOnlyARestored(real, 1);
    },
    CASE_MS,
  );

  it(
    'through the command: a dry run, then a real run',
    async () => {
      await changeA();
      const preview = await command([
        'preview',
        '--tenant',
        a.tenantId,
        '--at',
        at.toISOString(),
        '--reason',
        REASON,
        '--staff',
        staff.email,
      ]);
      expect([preview.code, preview.err], preview.out.join('\n')).toEqual([0, []]);
      const dryId = runIdOf(preview.out);
      const dry = (await loadRestoreRun(dryId)) as RestoreRun;
      expect([dry.state, dry.errorCode, dry.dryRun, dry.via]).toEqual([
        'done',
        null,
        true,
        'command',
      ]);
      expect(compare(before, fingerprint()).violations).toEqual([]);

      const start = await command([
        'start',
        '--preview',
        dryId,
        '--confirm',
        a.subdomain,
        '--confirm-access-changes',
        '--staff',
        staff.email,
      ]);
      expect([start.code, start.err], start.out.join('\n')).toEqual([0, []]);
      const real = (await loadRestoreRun(runIdOf(start.out))) as RestoreRun;
      expect([real.state, real.errorCode, real.dryRun, real.via]).toEqual([
        'done',
        null,
        false,
        'command',
      ]);
      await expectOnlyARestored(real, 2);
    },
    CASE_MS,
  );

  it(
    'the comparison itself: a change to a row of B is seen, one to a row of A is not',
    async () => {
      await onTenant(b.tenantId, (q) =>
        q(
          `update tenant.records set data = '{"touched": true}'::jsonb where tenant_id = $1::uuid`,
          [b.tenantId],
        ),
      );
      await platformSql(
        `update auth.session set updated_at = now() + interval '1 second' where tenant_id = $1::uuid`,
        [b.tenantId],
      );
      await changeA();
      const { violations } = compare(before, fingerprint());
      const tables = [...new Set(violations.map((v) => v.split('|')[1]))].sort();
      expect(tables).toEqual(['auth.session', 'tenant.records']);
      expect(violations.every((v) => v.startsWith('changed '))).toBe(true);
    },
    CASE_MS,
  );
});
