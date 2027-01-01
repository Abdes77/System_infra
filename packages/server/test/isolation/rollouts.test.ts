// K1, rollouts and change sets (track T11E, docs/design/part-11.md section 5 "T11E",
// autobuild/steps/T11E-contract.md sections 3, 4, 6, 7 and 9): staff write tenant configuration in
// bulk through `applyUpgrade` and template versions through the template store, so every way such a
// bulk write could reach the wrong tenant or store an unchecked operation is attacked here, through
// the real paths: the staff API (`adminTestApp`, and `staffApp` with a real `signInStaff`),
// `runRolloutTick` restricted by `rolloutIds`, and the change set functions. No seam replaces the
// store, the tick or `applyUpgrade`, but for the failed target of one case.
//
// Three tenants of this file, A, B and C, each with a published configuration, members, records (a
// `json` record and a `table` record) and a name, subdomain and record text that carry the tenant's
// own marker. A and C pin a template X of this file, B a template Y of this file; each template has
// two published versions. X's version 2 replaces the field `code` of version 1 with a new one of the
// same key, so a tenant that overrides the old field is blocked (`duplicate_key`).
//
// 1. A rollout of X with selector `tenantIds: [A, B, C]`, planned, applied, gated and rolled back:
//    no target row for B, and the fingerprint (count and md5 of the ordered rows) of every table of
//    schema `tenant` of B and B's configuration versions are unchanged.
// 2. A whole planning pass reads A, B and C through a recording wrapper of `getTenantDb` (the only
//    handle the pass gets: it cannot write, as `commitChange` refuses a handle `getTenantDb` did not
//    make): every statement a read in a read-only transaction naming no record table, and the
//    fingerprints of A, B and C unchanged.
// 3. A paused rollout: A's target row, its `rollouts.targets` item and the `rollout_paused` alert
//    (title and body from the catalog with the parameters only) hold no marker, name or subdomain
//    of B; C's blocked target holds codes and paths only.
// 4. Rollback refuses `not_upgraded` once A published after the upgrade; A's versions unchanged.
// 5. Change set ops are checked by `draftOpSchema` before anything is stored; the preview writes
//    no template version, draft, run or audit row.
// 6. `rollouts.targets` answers only its own rollout's targets, whatever the cursor.
// 7. No pooled connection keeps a tenant after a tick that planned and applied.
// 8. The role `support`, signed in for real, cannot start, pause, resume, cancel or roll back a
//    rollout, nor apply a change set, and leaves no audit row.
//
// The tenants and the two templates are made once, in `beforeAll` (contract section 9); every
// rollout is restricted to this file's tenants, every tick passes `rolloutIds` and this file's
// cursor prefix, and every rollout is closed before the next of its template is created. Nothing is
// planted in a `tenant*` schema; everything written is deleted at the end, except what cannot be:
// the two templates (a published template version cannot be changed or deleted) and the staff audit
// rows of the template store and of the audited calls.
import './faults.ts';
import { readFileSync } from 'node:fs';
import { schemas } from '@erp/api-contract';
import type { DraftOp } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  getPublished,
  listVersions,
  publish,
  rollback,
} from '@erp/config/server';
import {
  currentDbRole,
  type DbRole,
  getTenantDb,
  type Row,
  type SqlRunner,
  type TenantDb,
  type TenantReadTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { poolProbe, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  adminContract,
  contractToJson,
  STAFF_ROLES,
} from '../../../api-contract-admin/src/index.ts';
import type { StaffAuditEntry } from '../../../server-admin/src/audit.ts';
import { createChangeSet, previewChangeSet } from '../../../server-admin/src/config/change-sets.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../../server-admin/src/config/template-store.ts';
import { runRolloutTick } from '../../../server-admin/src/fleet/rollouts/index.ts';
import { adminTestApp, signInStaff, staffApp } from '../../../server-admin/src/testing.ts';
import { seedTenant } from '../../src/testing.ts';
import { PLAN } from './world.ts';

// ---- the recording wrapper of `getTenantDb` (case 2) ----

interface Sent {
  tenantId: string;
  text: string;
  /** False when the statement came after its `read` ended. */
  inRead: boolean;
}

/**
 * While `on`, every `getTenantDb` of any module returns a wrapper of the real handle that records
 * each statement of its `read`; the wrapper has no write path (`commitChange` refuses a handle that
 * `getTenantDb` did not make), so a write during the recording throws.
 */
const recorder = vi.hoisted(() => ({
  on: false,
  /** The tenants a handle was asked for, in order. */
  asked: [] as string[],
  /** The tenants whose `read` was called, in order. */
  reads: [] as string[],
  sent: [] as Sent[],
  /** `transaction_read_only` of each read's transaction, asked at its end. */
  readOnly: [] as string[],
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb(...args: Parameters<typeof real.getTenantDb>): TenantDb {
      const db = real.getTenantDb(...args);
      if (!recorder.on) return db;
      const tenantId = args[0];
      recorder.asked.push(tenantId);
      return {
        tenantId,
        read<T>(fn: (tx: TenantReadTx) => Promise<T>): Promise<T> {
          recorder.reads.push(tenantId);
          return db.read(async (tx) => {
            let open = true;
            const recorded: TenantReadTx = {
              tenantId: tx.tenantId,
              storage: tx.storage,
              query: <R extends Row = Row>(text: string, params?: readonly unknown[]) => {
                recorder.sent.push({ tenantId, text, inRead: open });
                return tx.query<R>(text, params);
              },
            };
            try {
              const out = await fn(recorded);
              const [ro] = await tx.query<{ ro: string }>(
                `select current_setting('transaction_read_only') as ro`,
              );
              recorder.readOnly.push(String(ro?.ro));
              return out;
            } finally {
              open = false;
            }
          });
        },
      };
    },
  };
});

const resetRecorder = (): void => {
  recorder.on = false;
  recorder.asked.length = 0;
  recorder.reads.length = 0;
  recorder.sent.length = 0;
  recorder.readOnly.length = 0;
};

// ---- this file's names ----

const SUFFIX = newId().replaceAll('-', '').slice(-10);
/** This file's cursor prefix (contract section 9). */
const PREFIX = `t11e_k1roll${SUFFIX}`;
const OWNER = newId();
const staff = { userId: null, staffId: OWNER, requestId: 'k1-isolation-rollouts' };
const tenantActor = { userId: newId(), staffId: null, requestId: 'k1-isolation-rollouts' };
const DEPS = { alert: { env: {} }, queueOf: null } as const;
const MINUTE = 60_000;

const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** Template X: the record type `thing` and its field `code`, replaced in version 2. */
const X_TYPE = newId();
const X_OLD_CODE = newId();
const X_NEW_CODE = newId();
/** Template Y: the record type `gadget`, and a field in version 2. */
const Y_TYPE = newId();
const codeField = (typeId: string, name: string) => ({
  typeId,
  name: { en: name },
  type: 'text',
  order: 10,
});
let X = '';
let Y = '';

interface Own {
  id: string;
  /** In the subdomain, the name, the members' addresses, the configuration and the records. */
  marker: string;
  name: string;
  subdomain: string;
  databaseId: string;
}
let a: Own;
let b: Own;
let c: Own;

const json = sampleSchema().types.find((t) => t.storage === 'json');
const table = sampleSchema().types.find((t) => t.storage === 'table');
const textField = (t: typeof json) => t?.fields.find((f) => f.key === 'text')?.id as string;
const OWN_TYPE = json?.id as string;
const OWN_FIELD = textField(json);

/** A tenant of this file pinned to `templateId` version 1, with its marker everywhere. */
async function ownTenant(label: string, templateId: string): Promise<Own> {
  const marker = `k1roll${label}${SUFFIX}`;
  const seeded = await seedTenant({
    subdomain: marker,
    plan: PLAN,
    users: [`owner.${marker}@example.test`, `member.${marker}@example.test`],
  });
  const db = getTenantDb(seeded.tenantId);
  await commitVersion(db, staff, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: {
      schemaVersion: 1,
      objects: [
        {
          id: OWN_TYPE,
          kind: 'record_type',
          key: 'x_item',
          rev: 1,
          body: {
            name: { en: `${marker} item` },
            pluralName: { en: `${marker} items` },
            storage: 'json',
            labelFieldId: OWN_FIELD,
          },
        },
        {
          id: OWN_FIELD,
          kind: 'field',
          key: 'x_name',
          rev: 1,
          body: { typeId: OWN_TYPE, type: 'text', name: { en: `${marker} name` }, order: 10 },
        },
      ],
    },
  });
  await insertRawRecord(db, OWN_TYPE, { [OWN_FIELD]: `${marker} record text` });
  await insertRawRecord(db, table?.id as string, { [textField(table)]: `${marker} table text` });
  const [row] = await platform<{ name: string; database_id: string }>(
    'select name, database_id from platform.tenants where id = $1::uuid',
    [seeded.tenantId],
  );
  if (!row) throw new Error('rollouts.test: the tenant has no platform row');
  return {
    id: seeded.tenantId,
    marker,
    name: row.name,
    subdomain: seeded.subdomain,
    databaseId: row.database_id,
  };
}

// ---- the tables of schema `tenant` and their fingerprints ----

const CATALOG = `
  select c.relname::text as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
   order by c.relname`;

const targetOf = (databaseId: string) =>
  databaseId === 'main' ? ('tenant' as const) : (`tenant:${databaseId}` as const);

async function tenantTables(databaseId: string): Promise<string[]> {
  const rows = await withConn('migrator', targetOf(databaseId), (conn) =>
    conn.query<{ name: string }>(CATALOG),
  );
  return rows.map((r) => r.name);
}

/** The record tables of a catalog: the record store's tables, the type tables, the index. */
const recordTables = (names: readonly string[]): string[] => {
  const typeTables = sampleSchema()
    .types.map((t) => t.table)
    .filter((t): t is string => typeof t === 'string');
  return names.filter(
    (n) =>
      n === 'records' ||
      n === 'records_v2' ||
      n === 'search_index' ||
      n.startsWith('record_') ||
      n.startsWith('rt_') ||
      typeTables.includes(n),
  );
};

/** Per table of schema `tenant`: the count and an md5 of the ordered rows of each tenant. */
async function fingerprints(tenants: readonly Own[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const t of tenants) {
    const names = await tenantTables(t.databaseId);
    await withConn('migrator', targetOf(t.databaseId), async (conn) => {
      await conn.query('begin read only');
      try {
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [t.id]);
        for (const name of names) {
          const [row] = await conn.query<{ n: number; h: string }>(
            `select count(*)::int as n,
                    md5(coalesce(string_agg(x::text, E'\\n' order by x::text), '')) as h
               from tenant."${name}" x where x.tenant_id = $1::uuid`,
            [t.id],
          );
          out[`${t.marker}.${name}`] = `${row?.n}:${row?.h}`;
        }
      } finally {
        await conn.query('rollback');
      }
    });
  }
  return out;
}

/** A write anywhere in a statement text. */
const WRITES =
  /\b(insert\s+into|delete\s+from|update\s+\S+\s+set|truncate|merge\s+into|copy\s|alter\s|create\s|drop\s|grant\s|set\s+role|set\s+session|reset\s)/i;

/** The tables a statement names: qualified `tenant.<name>`, or after from, join, into, update. */
function tablesNamed(text: string): string[] {
  const names: string[] = [];
  for (const m of text.matchAll(/\btenant"?\s*\.\s*"?([A-Za-z_][A-Za-z0-9_]*)"?/gi)) {
    names.push((m[1] as string).toLowerCase());
  }
  for (const m of text.matchAll(
    /\b(?:from|join|into|update)\s+(?:"?[A-Za-z_][A-Za-z0-9_]*"?\s*\.\s*)?"?([A-Za-z_][A-Za-z0-9_]*)"?/gi,
  )) {
    names.push((m[1] as string).toLowerCase());
  }
  return names;
}

/** Every recorded statement is a read inside its `read`, naming no record table. */
async function expectOnlyConfigReads(tenants: readonly string[]): Promise<void> {
  const records = recordTables(await tenantTables(a.databaseId));
  expect(records).toEqual(expect.arrayContaining(['records', 'records_v2', 'rt_sample']));
  expect([...new Set(recorder.asked)].sort()).toEqual([...tenants].sort());
  expect([...new Set(recorder.reads)].sort()).toEqual([...tenants].sort());
  for (const id of tenants) {
    expect(
      recorder.sent.filter((s) => s.tenantId === id).length,
      `statements of ${id}`,
    ).toBeGreaterThan(0);
  }
  for (const s of recorder.sent) {
    expect(s.inRead, s.text).toBe(true);
    expect(s.text, 'a read').toMatch(/^\s*(select|with)\b/i);
    expect(s.text, 'no write').not.toMatch(WRITES);
    expect(s.text, 'no row lock').not.toMatch(/\bfor\s+(update|share|no\s+key|key\s+share)\b/i);
    expect(
      tablesNamed(s.text).filter((n) => records.includes(n)),
      s.text,
    ).toEqual([]);
  }
  // The configuration was read through the recorded handles.
  expect(recorder.sent.some((s) => /\btenant\.config_/.test(s.text))).toBe(true);
  expect(recorder.readOnly.length).toBe(recorder.reads.length);
  expect(new Set(recorder.readOnly)).toEqual(new Set(['on']));
}

/** Every pooled connection of the admin role and of this process's role keeps no tenant. */
async function expectNoTenantOnPool(): Promise<void> {
  const roles = [...new Set<DbRole>(['admin', currentDbRole()])];
  for (const db of tenantDatabases()) {
    for (const role of roles) {
      const settings = await Promise.all(
        Array.from({ length: 16 }, () =>
          poolProbe<{ t: string | null }>(
            db.id,
            "select current_setting('app.tenant_id', true) as t, pg_sleep(0.05)",
            role,
          ),
        ),
      );
      expect(settings.flat().map((r) => r.t ?? '')).toEqual(settings.map(() => ''));
    }
  }
}

/** No text of `value` holds a marker, name or subdomain of `tenants`. */
function expectNoTenantText(value: unknown, tenants: readonly Own[], what: string): void {
  const text = JSON.stringify(value) ?? '';
  for (const t of tenants) {
    for (const needle of [t.marker, t.name, t.subdomain]) {
      expect(text.includes(needle), `${what} holds ${needle}`).toBe(false);
    }
  }
}

// ---- the staff API and the tick ----

const written: StaffAuditEntry[] = [];
const owner = adminTestApp({
  session: { staffId: OWNER, roleKey: 'owner', secondFactor: true },
  audit: async (entry) => void written.push(entry),
});
const call = async <T = unknown>(procedure: string, input?: unknown): Promise<T> => {
  const res = await owner.call(procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
};

/** A rollout of `templateId` version 2 limited to `tenantIds`, created through the staff API. */
async function create(
  templateId: string,
  tenantIds: string[],
  input: Record<string, unknown> = {},
): Promise<string> {
  const made = await call<{ id: string }>('rollouts.create', {
    templateId,
    version: 2,
    selector: { tenantIds },
    observeMinutes: 0,
    ...input,
  });
  return made.id;
}

/** One tick of this rollout alone, with this file's cursor prefix and no mail settings. */
const tick = (rolloutId: string, now = new Date()) =>
  runRolloutTick({
    budgetMs: 60_000,
    now,
    clock: () => 0,
    cursorPrefix: PREFIX,
    rolloutIds: [rolloutId],
    deps: DEPS,
  });

/** Plans the rollout with one tick: `ready`. */
async function plan(rolloutId: string, now = new Date()): Promise<void> {
  const summary = await tick(rolloutId, now);
  expect(summary.errors).toEqual([]);
  expect(summary.rollouts[rolloutId]?.state).toBe('ready');
}

/** Plans, starts and applies the rollout: `done`. */
async function runToDone(rolloutId: string): Promise<void> {
  await plan(rolloutId);
  await call('rollouts.start', { rolloutId });
  const summary = await tick(rolloutId);
  expect(summary.errors).toEqual([]);
  expect(summary.rollouts[rolloutId]?.state).toBe('done');
}

interface TargetRow extends Record<string, unknown> {
  tenant_id: string;
  state: string;
  summary: unknown;
  issues: unknown;
  error_code: string | null;
  error_message: string | null;
  config_version: number | null;
}
const targetRows = (rolloutId: string) =>
  platform<TargetRow>(
    `select tenant_id::text as tenant_id, state, summary, issues, error_code, error_message,
            config_version
       from platform.rollout_targets where rollout_id = $1::uuid order by tenant_id`,
    [rolloutId],
  );

const pinsOf = async (tenantId: string) =>
  (await getPublished(getTenantDb(tenantId)))?.pins.map((p) => [p.templateId, p.version]);

/** Puts the tenant back on the newest of its versions that pins X at version 1 and is not `skip`. */
async function backToX1(tenantId: string, skip: readonly number[] = []): Promise<void> {
  const db = getTenantDb(tenantId);
  const versions = await listVersions(db);
  const published = await getPublished(db);
  const target = versions.find(
    (v) => !skip.includes(v.version) && v.pins.some((p) => p.templateId === X && p.version === 1),
  );
  if (!target || !published) throw new Error('rollouts.test: no version on X version 1');
  if (target.version !== published.version) {
    await rollback(db, staff, { toVersion: target.version });
  }
  expect(await pinsOf(tenantId)).toEqual([[X, 1]]);
}

/** The open alert of `key` as `alerts.list` answers it (newest first, paged). */
async function openAlert(key: string) {
  type Alert = { key: string; title: string; body: string; params: Record<string, unknown> };
  let cursor: string | null = null;
  for (let page = 0; page < 50; page++) {
    const answer: { items: Alert[]; nextCursor: string | null } = await call('alerts.list', {
      state: 'open',
      severity: 'warning',
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    const found = answer.items.find((x) => x.key === key);
    if (found || !answer.nextCursor) return found;
    cursor = answer.nextCursor;
  }
  return undefined;
}

/** The words of the fleet catalog, as the staff API resolves alert texts. */
const catalog = JSON.parse(
  readFileSync(new URL('../../../server-admin/src/fleet/locales/en.json', import.meta.url), 'utf8'),
) as { alerts: Record<string, { title: string; body: string }> };
const render = (text: string, params: Record<string, unknown>) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k]));

beforeAll(async () => {
  // The person the rollouts run for: without a row nothing is upgraded in their name.
  await platform(
    `insert into staff."user" (id, name, email, email_verified, two_factor_enabled, role_key,
                               created_at, updated_at)
     values ($1::uuid, 'K1 rollouts', $2, true, false, 'owner', now(), now())`,
    [OWNER, `k1-${OWNER}@example.test`],
  );
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    X = (await createTemplate(conn, staff, { key: `t11e_k1x_${SUFFIX}`, name: 'K1 X' })).id;
    await saveTemplateDraft(conn, staff, X, [
      add(X_TYPE, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
      add(X_OLD_CODE, 'field', 'code', codeField(X_TYPE, 'Code')),
    ]);
    await publishTemplateVersion(conn, staff, X);
    await saveTemplateDraft(conn, staff, X, [
      { op: 'remove', id: X_OLD_CODE },
      add(X_NEW_CODE, 'field', 'code', codeField(X_TYPE, 'Code')),
    ]);
    await publishTemplateVersion(conn, staff, X);
    Y = (await createTemplate(conn, staff, { key: `t11e_k1y_${SUFFIX}`, name: 'K1 Y' })).id;
    await saveTemplateDraft(conn, staff, Y, [
      add(Y_TYPE, 'record_type', 'gadget', {
        name: { en: 'Gadget' },
        pluralName: { en: 'Gadgets' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, staff, Y);
    await saveTemplateDraft(conn, staff, Y, [
      add(newId(), 'field', 'size', codeField(Y_TYPE, 'Size')),
    ]);
    await publishTemplateVersion(conn, staff, Y);
  });
  [a, b, c] = await Promise.all([ownTenant('a', X), ownTenant('b', Y), ownTenant('c', X)]);
}, 120_000);

afterAll(async () => {
  resetRecorder();
  const templates = [X, Y].filter((t) => t !== '');
  const ids = [a?.id, b?.id, c?.id].filter((x): x is string => typeof x === 'string');
  const rollouts = (
    await platform<{ id: string }>(
      'select id::text as id from platform.rollouts where template_id = any($1::uuid[])',
      [templates],
    )
  ).map((r) => r.id);
  const sets = (
    await platform<{ id: string }>(
      `select id::text as id from platform.change_sets where created_by = $1::uuid
       union
       select change_set_id::text from platform.change_set_runs
        where template_id = any($2::uuid[])`,
      [OWNER, templates],
    )
  ).map((r) => r.id);
  await withConn('migrator', 'platform', async (conn) => {
    await conn.query('delete from platform.alerts where key = any($1::text[])', [
      rollouts.map((id) => `rollout_paused:${id}`),
    ]);
    await conn.query('delete from platform.rollout_targets where rollout_id = any($1::uuid[])', [
      rollouts,
    ]);
    await conn.query('delete from platform.rollouts where id = any($1::uuid[])', [rollouts]);
    await conn.query('delete from platform.change_set_runs where change_set_id = any($1::uuid[])', [
      sets,
    ]);
    await conn.query('delete from platform.change_sets where id = any($1::uuid[])', [sets]);
    await conn.query('delete from platform.job_cursors where name like $1', [`${PREFIX}%`]);
    await conn.query('delete from platform.usage_daily where tenant_id = any($1::uuid[])', [ids]);
    await conn.query('delete from platform.tenant_health where tenant_id = any($1::uuid[])', [ids]);
  });
  for (const id of ids) await purgeTenant(id);
}, 60_000);

describe('rollouts and change sets', () => {
  it('rollouts: a rollout of X never touches a tenant not pinned to X', async () => {
    const tablesOfB = await tenantTables(b.databaseId);
    const before = await fingerprints([b]);
    const versionsOfB = await listVersions(getTenantDb(b.id));
    // Every table of schema `tenant`, and the fingerprint sees B's rows.
    expect(Object.keys(before).length).toBe(tablesOfB.length);
    expect(tablesOfB.length).toBeGreaterThan(20);
    expect(before[`${b.marker}.rt_sample`]).toMatch(/^1:/);
    expect(before[`${b.marker}.config_versions`]).toMatch(/^1:/);

    // Never an empty selector: B is named, but pins Y.
    const id = await create(X, [a.id, b.id, c.id], { waveSizes: [1, 1] });
    await plan(id);
    expect((await targetRows(id)).map((t) => [t.tenant_id, t.state])).toEqual(
      [a.id, c.id].sort().map((t) => [t, 'planned']),
    );
    await call('rollouts.start', { rolloutId: id });
    const applied = await tick(id);
    expect(applied.errors).toEqual([]);
    expect(applied.rollouts[id]).toMatchObject({ state: 'done', applied: 2, failed: 0 });
    // Every wave was gated, and passed.
    const detail = await call<{ waves: { gate: { ok: boolean } | null }[] }>('rollouts.get', {
      rolloutId: id,
    });
    expect(detail.waves.length).toBeGreaterThan(0);
    for (const wave of detail.waves) expect(wave.gate?.ok).toBe(true);
    expect(await pinsOf(a.id)).toEqual([[X, 2]]);
    expect(await pinsOf(c.id)).toEqual([[X, 2]]);

    // A rollback naming B rolls back A and C only.
    const back = await call('rollouts.rollback', {
      rolloutId: id,
      tenantIds: [a.id, b.id, c.id],
    });
    expect(back).toEqual({ rolledBack: 2, refused: [], left: 0 });
    expect((await targetRows(id)).map((t) => [t.tenant_id, t.state])).toEqual(
      [a.id, c.id].sort().map((t) => [t, 'rolled_back']),
    );
    expect(await pinsOf(a.id)).toEqual([[X, 1]]);
    expect(await pinsOf(c.id)).toEqual([[X, 1]]);

    expect(await fingerprints([b])).toEqual(before);
    expect(await listVersions(getTenantDb(b.id))).toEqual(versionsOfB);
    expect(await pinsOf(b.id)).toEqual([[Y, 1]]);
  }, 60_000);

  it('rollouts: planning writes nothing into any tenant', async () => {
    const before = await fingerprints([a, b, c]);
    // Every table of schema `tenant`, for each of the three.
    let tables = 0;
    for (const t of [a, b, c]) tables += (await tenantTables(t.databaseId)).length;
    expect(Object.keys(before).length).toBe(tables);
    const id = await create(X, [a.id, b.id, c.id]);
    resetRecorder();
    recorder.on = true;
    let summary: Awaited<ReturnType<typeof tick>>;
    try {
      summary = await tick(id);
    } finally {
      recorder.on = false;
    }
    expect(summary.errors).toEqual([]);
    expect(summary.rollouts[id]).toMatchObject({ state: 'ready', planned: 2 });
    await expectOnlyConfigReads([a.id, b.id, c.id]);
    expect(await fingerprints([a, b, c])).toEqual(before);
    resetRecorder();
    await call('rollouts.cancel', { rolloutId: id });
  }, 60_000);

  it('rollouts: a target of A records nothing of B', async () => {
    // C overrides the field `code` of version 1: its upgrade is blocked (two fields `code`).
    const dbC = getTenantDb(c.id);
    const cBefore = (await getPublished(dbC))?.version as number;
    const draftC = await getDraft(dbC);
    const changed = await applyDraftOps(dbC, tenantActor, {
      expectedRev: draftC?.rev as number,
      ops: [{ op: 'update', id: X_OLD_CODE, body: codeField(X_TYPE, `${c.marker} code`) }],
    });
    await publish(dbC, tenantActor, { baseVersion: cBefore, expectedRev: changed.rev });

    const now = new Date();
    const id = await create(X, [a.id, b.id, c.id], {
      observeMinutes: 1,
      errorThreshold: 1,
      maxFailures: 0,
    });
    await plan(id, now);
    await call('rollouts.start', { rolloutId: id });
    const first = await tick(id, now);
    expect(first.errors).toEqual([]);
    expect(first.rollouts[id]).toMatchObject({ state: 'running', applied: 1 });
    // A's server errors rise after its upgrade: the gate pauses the rollout.
    await platform(
      `insert into platform.usage_daily (tenant_id, day, metric, value)
       values ($1::uuid, $2::date, 'api_errors', 5)
       on conflict (tenant_id, day, metric) do update set value = excluded.value`,
      [a.id, now.toISOString().slice(0, 10)],
    );
    const later = new Date(now.getTime() + 2 * MINUTE);
    const second = await tick(id, later);
    expect(second.errors).toEqual([]);
    expect(second.rollouts[id]).toMatchObject({ state: 'paused', gate: 'errors' });

    // A's target row: counts and codes, nothing of B (nor of C).
    const rows = await targetRows(id);
    expect(rows.map((t) => [t.tenant_id, t.state])).toEqual(
      [
        [a.id, 'applied'],
        [c.id, 'blocked'],
      ].sort((p, q) => (p[0] as string).localeCompare(q[0] as string)),
    );
    const ofA = rows.find((t) => t.tenant_id === a.id);
    const ofC = rows.find((t) => t.tenant_id === c.id);
    const columns = (t: TargetRow | undefined) => ({
      summary: t?.summary,
      issues: t?.issues,
      error_code: t?.error_code,
      error_message: t?.error_message,
    });
    expect(ofA?.summary).toMatchObject({ added: 1, removed: 1 });
    expectNoTenantText(columns(ofA), [b, c], "A's target row");
    expectNoTenantText(columns(ofC), [a, b, c], "C's target row");
    // The blocked target's issues: codes and paths only.
    const issues = (ofC?.issues ?? []) as Record<string, unknown>[];
    expect(issues).toEqual([{ path: `objects.${X_NEW_CODE}`, code: 'duplicate_key' }]);
    for (const issue of issues) {
      expect(Object.keys(issue).sort()).toEqual(['code', 'path']);
      expect(String(issue.code)).toMatch(/^[a-z_]+$/);
      expect(String(issue.path)).toMatch(/^[A-Za-z0-9_.-]+$/);
    }

    // The staff API's items: each tenant's own name and subdomain, nothing of another.
    type Item = { tenantId: string; name: string | null; subdomain: string | null };
    const page = await call<{ items: Item[] }>('rollouts.targets', { rolloutId: id });
    expect(page.items.map((t) => t.tenantId)).toEqual([a.id, c.id].sort());
    const itemOfA = page.items.find((t) => t.tenantId === a.id);
    const itemOfC = page.items.find((t) => t.tenantId === c.id);
    expect(itemOfA).toMatchObject({ name: a.name, subdomain: a.subdomain });
    expect(itemOfC).toMatchObject({ name: c.name, subdomain: c.subdomain });
    expectNoTenantText(itemOfA, [b, c], "A's targets item");
    expectNoTenantText(itemOfC, [a, b], "C's targets item");
    expectNoTenantText(page, [b], 'the targets page');

    // The alert: the catalog's words with the declared parameters only.
    const alert = await openAlert(`rollout_paused:${id}`);
    expect(alert).toBeDefined();
    expect(Object.keys(alert?.params ?? {}).sort()).toEqual(['reason', 'rolloutId', 'wave']);
    expect(alert?.params).toMatchObject({ rolloutId: id, reason: 'errors' });
    expect(typeof alert?.params.wave).toBe('number');
    const words = catalog.alerts.rollout_paused;
    expect(alert?.title).toBe(render(words?.title as string, alert?.params ?? {}));
    expect(alert?.body).toBe(render(words?.body as string, alert?.params ?? {}));
    expectNoTenantText(
      { title: alert?.title, body: alert?.body, params: alert?.params },
      [a, b, c],
      'the rollout_paused alert',
    );
    expect(JSON.stringify(alert)).not.toContain(b.id);

    // Back as before: the rollout cancelled and A rolled back; C without its override.
    await call('rollouts.cancel', { rolloutId: id });
    expect(await call('rollouts.rollback', { rolloutId: id })).toEqual({
      rolledBack: 1,
      refused: [],
      left: 0,
    });
    await rollback(dbC, staff, { toVersion: cBefore });
    expect(await pinsOf(a.id)).toEqual([[X, 1]]);
    expect(await pinsOf(c.id)).toEqual([[X, 1]]);
  }, 60_000);

  it('rollouts: a failed target keeps nothing of what its tenant wrote', async () => {
    const id = await create(X, [a.id]);
    await plan(id);
    await call('rollouts.start', { rolloutId: id });
    // The one seam of this file: an error nobody foresaw, whose words quote the tenant.
    const summary = await runRolloutTick({
      budgetMs: 60_000,
      clock: () => 0,
      cursorPrefix: PREFIX,
      rolloutIds: [id],
      deps: {
        ...DEPS,
        apply: async (ids) =>
          ids.map((tenantId) => ({
            tenantId,
            ok: false as const,
            code: 'ERROR',
            message: `invalid input "${a.marker}" of ${a.name} (${a.subdomain})`,
          })),
      },
    });
    expect(summary.rollouts[id]).toMatchObject({ applied: 0, failed: 1 });
    const [target] = await targetRows(id);
    expect(target).toMatchObject({ state: 'failed', error_code: 'ERROR', error_message: null });
    expectNoTenantText(target, [a, b, c], "A's failed target");
    await call('rollouts.cancel', { rolloutId: id }).catch(() => {});
    expect(await pinsOf(a.id)).toEqual([[X, 1]]);
  });

  it('rollouts: rollback refuses when a later version exists', async () => {
    const id = await create(X, [a.id]);
    await runToDone(id);
    const [target] = await targetRows(id);
    expect(target).toMatchObject({ tenant_id: a.id, state: 'applied' });
    const db = getTenantDb(a.id);
    expect((await getPublished(db))?.version).toBe(target?.config_version);

    // A publishes again after the upgrade.
    const published = (await getPublished(db))?.version as number;
    const draft = await getDraft(db);
    const changed = await applyDraftOps(db, tenantActor, {
      expectedRev: draft?.rev as number,
      ops: [
        {
          op: 'update',
          id: OWN_FIELD,
          body: { typeId: OWN_TYPE, type: 'text', name: { en: `${a.marker} later` }, order: 10 },
        },
      ],
    });
    await publish(db, tenantActor, { baseVersion: published, expectedRev: changed.rev });
    const versions = await listVersions(db);
    const later = await getPublished(db);
    expect(later?.version).toBe(published + 1);

    for (const input of [{ rolloutId: id }, { rolloutId: id, tenantIds: [a.id] }]) {
      expect(await call('rollouts.rollback', input)).toEqual({
        rolledBack: 0,
        refused: [{ tenantId: a.id, code: 'not_upgraded' }],
        left: 0,
      });
    }
    expect(await listVersions(db)).toEqual(versions);
    expect(await getPublished(db)).toEqual(later);
    expect((await targetRows(id))[0]).toMatchObject({ state: 'applied' });

    // Back on X version 1 (the tenant store's own rollback).
    await backToX1(a.id);
  }, 60_000);

  it('rollouts: change-set ops are validated before storage', async () => {
    const good = add(newId(), 'field', `k1${SUFFIX}`, codeField(X_TYPE, 'Added'));
    const refused: [string, unknown][] = [
      ['an unknown op', { op: 'nope', id: newId() }],
      ['an extra field', { op: 'remove', id: newId(), extra: true }],
      ['an extra field of the object', { ...good, object: { ...good.object, extra: 'x' } }],
      ['a body that is no object', { op: 'update', id: newId(), body: 'not an object' }],
      ['a body that is a list', { op: 'update', id: newId(), body: [1, 2] }],
    ];
    const named = async (name: string) =>
      platform('select 1 from platform.change_sets where name = $1', [name]);
    for (const [what, op] of refused) {
      const name = `k1 refused ${what} ${SUFFIX}`;
      // The change set function: VALIDATION at the op's path, before anything is stored.
      const error = await createChangeSet(staff, { name, ops: [good, op] }).catch((e) => e);
      expect(error, what).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).code, what).toBe('VALIDATION');
      expect((error as ValidationError).issues, what).toEqual([
        { path: 'ops.1', code: 'invalid_shape' },
      ]);
      expect(await named(name), what).toEqual([]);
    }
    // The staff API refuses what `draftOpSchema` refuses before the handler runs; what it lets
    // through is the parsed op (an unknown field is dropped by the contract, never stored).
    for (const [what, op] of refused) {
      const name = `k1 api ${what} ${SUFFIX}`;
      const res = await owner.call('changeSets.create', { name, ops: [good, op] });
      if (res.status === 200) {
        // Only an unknown field gets this far: the contract parsed it away before the handler.
        expect(what).toMatch(/extra field/);
        const stored = await platform<{ ops: unknown }>(
          'select ops from platform.change_sets where name = $1',
          [name],
        );
        expect(
          stored.map((r) => r.ops),
          what,
        ).toEqual([[good, schemas.draftOpSchema.parse(op)]]);
        expect(JSON.stringify(stored), what).not.toContain('extra');
      } else {
        expect(res.status, what).toBe(400);
        expect(res.data, what).toMatchObject({ code: 'BAD_REQUEST' });
        expect(await named(name), what).toEqual([]);
      }
    }

    // The preview writes no template version, draft, run or audit row.
    const set = await createChangeSet(staff, { name: `k1 preview ${SUFFIX}`, ops: [good] });
    const counts = () =>
      platform(
        `select (select count(*)::int from platform.template_versions
                  where template_id = any($1::uuid[])) as versions,
                (select count(*)::int from platform.template_versions
                  where template_id = any($1::uuid[]) and status = 'draft') as drafts,
                (select md5(coalesce(string_agg(v::text, ',' order by v::text), ''))
                   from platform.template_versions v where template_id = any($1::uuid[])) as docs,
                (select count(*)::int from platform.change_set_runs
                  where change_set_id = $2::uuid) as runs,
                (select count(*)::int from platform.staff_audit
                  where target = any($3::text[])) as audits`,
        [[X, Y], set.id, [`template:${X}`, `template:${Y}`, `changeSet:${set.id}`]],
      );
    const before = await counts();
    written.length = 0;
    const preview = await call<{ results: { templateId: string; ok: boolean }[] }>(
      'changeSets.preview',
      { changeSetId: set.id, templateIds: [X, Y] },
    );
    expect(preview.results.map((r) => r.templateId)).toEqual([X, Y]);
    expect(preview.results[0]).toMatchObject({ ok: true, counts: { added: 1 } });
    expect(await previewChangeSet(set.id, [X, Y])).toEqual(preview.results);
    expect(written).toEqual([]);
    expect(await counts()).toEqual(before);
  }, 60_000);

  it('rollouts: rollouts.targets answers only its own targets', async () => {
    type Page = { items: { tenantId: string }[]; nextCursor: string | null };
    const targets = (input: Record<string, unknown>) => call<Page>('rollouts.targets', input);
    // A closed rollout of X with targets of A and C, and an open one of Y with B.
    const both = await create(X, [a.id, c.id]);
    await plan(both);
    await call('rollouts.cancel', { rolloutId: both });
    const ofY = await create(Y, [b.id]);
    await plan(ofY);
    const onlyA = await create(X, [a.id]);
    await plan(onlyA);

    const first = await targets({ rolloutId: both, limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const cursorOf = (t: string) => Buffer.from(JSON.stringify({ t })).toString('base64url');
    const cursors = [
      first.nextCursor,
      cursorOf('00000000-0000-0000-0000-000000000000'),
      cursorOf(b.id),
      cursorOf(c.id),
      undefined,
    ];
    const seen = new Set<string>();
    for (const cursor of cursors) {
      for (const filter of [{}, { state: 'planned' }, { limit: 1 }]) {
        const page = await targets({
          rolloutId: onlyA,
          ...filter,
          ...(cursor ? { cursor } : {}),
        });
        for (const item of page.items) seen.add(item.tenantId);
        expect(page.items.every((t) => t.tenantId === a.id)).toBe(true);
        expect(JSON.stringify(page)).not.toContain(b.id);
        expect(JSON.stringify(page)).not.toContain(c.id);
      }
    }
    expect([...seen]).toEqual([a.id]);
    const whole = await targets({ rolloutId: onlyA });
    expect(whole).toEqual({
      items: [expect.objectContaining({ tenantId: a.id })],
      nextCursor: null,
    });
    // A cursor that is not a tenant id, or a rollout id that is not one, is refused.
    for (const input of [
      { rolloutId: onlyA, cursor: cursorOf(`${b.id}' or true --`) },
      { rolloutId: `${onlyA}' or true --` },
    ]) {
      const res = await owner.call('rollouts.targets', input);
      expect(res.status).toBe(422);
      expect(res.data).toMatchObject({ code: 'VALIDATION' });
    }
    expect((await targets({ rolloutId: ofY })).items.map((t) => t.tenantId)).toEqual([b.id]);
    await call('rollouts.cancel', { rolloutId: onlyA });
    await call('rollouts.cancel', { rolloutId: ofY });
  }, 60_000);

  it('rollouts: no tenant is left on a pooled admin connection', async () => {
    const id = await create(X, [a.id]);
    await runToDone(id);
    await expectNoTenantOnPool();
    expect(await call('rollouts.rollback', { rolloutId: id })).toEqual({
      rolledBack: 1,
      refused: [],
      left: 0,
    });
    await expectNoTenantOnPool();
    expect(await pinsOf(a.id)).toEqual([[X, 1]]);
  }, 60_000);

  it('rollouts: support cannot start, pause, resume, cancel or roll back a rollout, nor apply a change set', async () => {
    // The staff walk of staff.test.ts holds the fourteen procedures; support holds none of the
    // permissions of the six refused here.
    const procedures = contractToJson(adminContract).procedures.filter((p) =>
      /^(rollouts|changeSets)\./.test(p.path),
    );
    expect(procedures).toHaveLength(14);
    for (const permission of ['upgrades.run', 'templates.write']) {
      expect(STAFF_ROLES.support as readonly string[]).not.toContain(permission);
    }

    const support = await signInStaff('support');
    const app = staffApp();
    const id = await create(X, [a.id]);
    await plan(id);
    const set = await createChangeSet(staff, {
      name: `k1 support ${SUFFIX}`,
      ops: [add(newId(), 'field', `k1s${SUFFIX}`, codeField(X_TYPE, 'Support'))],
    });
    const rolloutRow = () =>
      platform('select state, cursor, lease_until from platform.rollouts where id = $1::uuid', [
        id,
      ]);
    const state = () =>
      platform(
        `select (select count(*)::int from platform.template_versions
                  where template_id = $1::uuid) as versions,
                (select count(*)::int from platform.change_set_runs
                  where change_set_id = $2::uuid) as runs`,
        [X, set.id],
      );
    const rowBefore = await rolloutRow();
    const stateBefore = await state();
    const targetsBefore = await targetRows(id);
    for (const [path, input] of [
      ['rollouts.start', { rolloutId: id }],
      ['rollouts.pause', { rolloutId: id, reason: 'support' }],
      ['rollouts.resume', { rolloutId: id }],
      ['rollouts.cancel', { rolloutId: id }],
      ['rollouts.rollback', { rolloutId: id }],
      ['rollouts.rollback', { rolloutId: id, tenantIds: [a.id] }],
      ['changeSets.apply', { changeSetId: set.id, templateIds: [X] }],
    ] as const) {
      const res = await app.call(path, input, support.cookie);
      expect(res.status, path).toBe(403);
      expect(res.data, path).toMatchObject({ code: 'FORBIDDEN', status: 403 });
    }
    expect(
      await platform('select action from platform.staff_audit where staff_id = $1', [
        support.staffId,
      ]),
    ).toEqual([]);
    expect(await rolloutRow()).toEqual(rowBefore);
    expect(await state()).toEqual(stateBefore);
    expect(await targetRows(id)).toEqual(targetsBefore);
    await call('rollouts.cancel', { rolloutId: id });
  }, 60_000);
});
