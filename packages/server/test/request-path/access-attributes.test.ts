// The request path loads attributes (step T12CS07; design part 12, 2.8; permissions.md §7.5).
// Every request builds its policy with the member's units, groups and colleagues, read through
// one attribute cache of 30 seconds, only when a live role of the configuration names a role
// variable. The tenant database is wrapped with a counter (`getTenantDb` and `commitChange` of
// `@erp/db`), so a test sees every statement a request sends to it: a tenant without a variable
// role sends exactly what it sent before the step, and one with a variable role reads the
// attributes once per 30 seconds.

import { createHash } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import {
  commitVersion,
  loadAccess,
  loadConfigInput,
  loaderStats,
  resetLoaderCaches,
  roleVarsUsed,
} from '@erp/config/server';
import { type Change, getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import {
  type AttributeCache,
  createAttributeCache,
  createRoleCache,
  saveOrgUnit,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { permissionsVersion } from '../../src/context.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { seedTenant, signInAs, type TestApp, testApp } from '../../src/testing.ts';
import {
  answer,
  CRM_TEMPLATE,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What the counter saw while `on`: `<read>` and `<write action>` open a transaction. */
const probe = vi.hoisted(() => ({ on: false, log: [] as string[] }));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const realOf = new WeakMap<object, TenantDb>();
  const counting = <X extends TenantReadTx>(tx: X): X =>
    ({
      tenantId: tx.tenantId,
      storage: tx.storage,
      query: (text: string, params?: unknown[]) => {
        if (probe.on) probe.log.push(text);
        return tx.query(text, params as never);
      },
    }) as unknown as X;
  return {
    ...real,
    getTenantDb: (tenantId: string, role?: never) => {
      const db = real.getTenantDb(tenantId, role);
      const wrapped: TenantDb = {
        tenantId: db.tenantId,
        read: (fn) =>
          db.read((tx) => {
            if (probe.on) probe.log.push('<read>');
            return fn(counting(tx));
          }),
      };
      realOf.set(wrapped, db);
      return wrapped;
    },
    // The stages of a write are counted; the audit and outbox rows of `commitChange` itself are
    // the same for every write and are not.
    commitChange: <T>(db: TenantDb, change: Change<T>) => {
      if (probe.on) probe.log.push(`<write ${change.action}>`);
      return real.commitChange(realOf.get(db) ?? db, {
        ...change,
        authorize: (tx) => change.authorize(counting(tx)),
        validate: (tx) => change.validate(counting(tx)),
        apply: (tx) => change.apply(counting(tx)),
      });
    },
  };
});

/** A statement with its white space collapsed, every id `<id>` and every number `<n>`. */
const normalise = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\b\d+\b/g, '<n>');

/** Runs `fn` with the counter on; the normalised statements it sent. */
async function counted<T>(fn: () => Promise<T>): Promise<{ result: T; sent: string[] }> {
  probe.log = [];
  probe.on = true;
  try {
    const result = await fn();
    return { result, sent: probe.log.map(normalise) };
  } finally {
    probe.on = false;
  }
}
const statementsOf = (sent: readonly string[]) => sent.filter((s) => !s.startsWith('<'));
/** The one statement of `getUserAttributes` (`ATTRIBUTES_SQL` of `@erp/permissions/server`). */
const attributeReads = (sent: readonly string[]) =>
  sent.filter((s) => s.startsWith('with below as (')).length;

/**
 * The statements of `me.get`, `records.list` and `records.create` (a deal: the CRM type has no
 * `orgUnit` field) of the CRM member `sales`, for a tenant without a variable role: `cold` after
 * `resetLoaderCaches` with a new app and role cache, `warm` right after the same call. Measured
 * before this step's first edit on the plan commit 79b9d7802e9f0a9328acf732fb25a3b88b5ce493
 * ("autobuild: plan for erp-final-T12C"), in a `git worktree` outside the repository, by the
 * statement test below; these literals are what it printed. Equal on the commit before the step.
 * At the merge of `main` (track T02B) the statements of the record table, the list page and the
 * index entries became those of the split layout (`tenant.records_v2`, `data_long`,
 * `tenant.record_index_v2`, and the entry of the deal's indexed text field), as `main` sends them;
 * the statements and their count are otherwise unchanged.
 */
const READ = '<read>';
const STATE = 'select published_version from tenant.config_state';
const CONFIG_STATE =
  "select published_version, storage, draft, draft_pins, draft_base_version, draft_rev, draft_updated_by::text as draft_updated_by, to_char(draft_updated_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as draft_updated_at, case when $<n>::boolean and storage = <n> and draft is not null then (select coalesce(jsonb_agg(jsonb_build_object( 'id', e.object_id, 'format', e.format, 'entry', e.entry)), '[]'::jsonb) from tenant.config_draft_entries e where e.tenant_id = s.tenant_id) end as draft_entries from tenant.config_state s where s.tenant_id = $<n>::uuid";
const VERSION_ROW =
  'select version, source, note, pins, created_by::text as created_by, to_char(created_at at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') as created_at from tenant.config_versions where version = $<n>';
const VERSION_DOC =
  'select doc from tenant.config_versions where tenant_id = $<n>::uuid and version = $<n>';
const USER_ROLES =
  'select role_id::text as role_id from tenant.user_roles where tenant_id = $<n>::uuid and user_id = $<n>::uuid order by role_id';
const JIT_OFF = "select set_config('jit', 'off', true)";
const LIST_PAGE =
  'select x.* from unnest(array(select r.id from tenant.records_v2 r where r.type_id = $<n>::uuid and r.deleted_at is null order by r.id asc limit $<n>)) with ordinality as p(id, plan_pos) cross join lateral (select r.id::text as id, r.owner_id::text as owner_id, to_char(r.created_at at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') as created_at, r.created_by::text as created_by, to_char(r.updated_at at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') as updated_at, r.updated_by::text as updated_by, r.version, (r.data || r.data_long) as vals from tenant.records_v2 r where r.type_id = $<n>::uuid and r.id = p.id offset <n>) x order by p.plan_pos';
const WRITE_CREATE = '<write record.create>';
const INSERT_RECORD =
  'insert into tenant.records_v2 as r (tenant_id, id, type_id, owner_id, created_at, created_by, updated_at, updated_by, version, data, data_long) values ($<n>::uuid, $<n>::uuid, $<n>::uuid, $<n>::uuid, now(), $<n>::uuid, now(), $<n>::uuid, <n>, $<n>::jsonb, $<n>::jsonb) returning r.id::text as id, r.owner_id::text as owner_id, to_char(r.created_at at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') as created_at, r.created_by::text as created_by, to_char(r.updated_at at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') as updated_at, r.updated_by::text as updated_by, r.version, (r.data || r.data_long) as vals';
const SEARCH_ROW =
  "insert into tenant.search_index (tenant_id, type_id, record_id, tsv) values ($<n>::uuid, $<n>::uuid, $<n>::uuid, to_tsvector('simple', $<n>)) on conflict (tenant_id, type_id, record_id) do update set tsv = excluded.tsv";
const INDEX_FIELDS =
  'insert into tenant.record_index_fields (tenant_id, type_id, field_id) select $<n>::uuid, $<n>::uuid, f.id from unnest($<n>::uuid[]) as f(id) on conflict (tenant_id, type_id, field_id) do nothing';
const INDEX_ROWS =
  "with vals as ( select v.field_id, v.v_num, v.v_date, v.v_time, v.v_text, v.v_id from tenant.records_v2 r cross join lateral (values ($<n>::uuid, null::numeric, null::date, null::timestamptz, left(((r.data->>'<id>'))::text, <n>), null::uuid), ($<n>::uuid, null::numeric, null::date, null::timestamptz, null::text, ((r.data->>'<id>')::uuid)::uuid), ($<n>::uuid, null::numeric, null::date, null::timestamptz, null::text, ((r.data->>'<id>')::uuid)::uuid), ($<n>::uuid, null::numeric, null::date, null::timestamptz, ((r.data->>'<id>'))::text, null::uuid), ($<n>::uuid, null::numeric, ((r.data->>'<id>')::date)::date, null::timestamptz, null::text, null::uuid), ($<n>::uuid, ((r.data->>'<id>')::numeric)::numeric, null::date, null::timestamptz, null::text, null::uuid), ($<n>::uuid, null::numeric, null::date, null::timestamptz, null::text, ((r.data->>'<id>')::uuid)::uuid)) as v(field_id, v_num, v_date, v_time, v_text, v_id) where r.tenant_id = $<n>::uuid and r.type_id = $<n>::uuid and r.id = $<n>::uuid and r.deleted_at is null ), kept as ( select vals.* from vals where num_nonnulls(vals.v_num, vals.v_date, vals.v_time, vals.v_text, vals.v_id) > <n> and (vals.field_id = any($<n>::uuid[]) or exists (select <n> from tenant.record_index_fields s where s.tenant_id = $<n>::uuid and s.type_id = $<n>::uuid and s.field_id = vals.field_id)) ), gone as ( delete from tenant.record_index_v2 i where i.tenant_id = $<n>::uuid and i.type_id = $<n>::uuid and i.record_id = $<n>::uuid and not exists (select <n> from kept where kept.field_id = i.field_id) and (i.field_id = any($<n>::uuid[]) or not exists (select <n> from vals)) ) insert into tenant.record_index_v2 (tenant_id, type_id, record_id, field_id, v_num, v_date, v_time, v_text, v_id) select $<n>::uuid, $<n>::uuid, $<n>::uuid, kept.field_id, kept.v_num, kept.v_date, kept.v_time, kept.v_text, kept.v_id from kept on conflict (tenant_id, type_id, record_id, field_id) do update set v_num = excluded.v_num, v_date = excluded.v_date, v_time = excluded.v_time, v_text = excluded.v_text, v_id = excluded.v_id";
const RECORD_VERSION =
  'insert into tenant.record_versions (tenant_id, type_id, record_id, version, action, changes, base_version, cause, actor_user_id, actor_staff_id, command_id) values ($<n>::uuid, $<n>::uuid, $<n>::uuid, $<n>::int, $<n>::text, $<n>::jsonb, $<n>::int, $<n>::jsonb, $<n>::uuid, $<n>::uuid, $<n>::uuid)';
const BEFORE: Record<string, readonly string[]> = {
  'me.get cold': [
    READ,
    STATE,
    READ,
    CONFIG_STATE,
    VERSION_ROW,
    VERSION_DOC,
    READ,
    USER_ROLES,
    READ,
    STATE,
  ],
  'me.get warm': [READ, STATE, READ, STATE],
  'records.list cold': [
    READ,
    STATE,
    READ,
    CONFIG_STATE,
    VERSION_ROW,
    VERSION_DOC,
    READ,
    USER_ROLES,
    READ,
    STATE,
    READ,
    JIT_OFF,
    LIST_PAGE,
  ],
  'records.list warm': [READ, STATE, READ, STATE, READ, JIT_OFF, LIST_PAGE],
  'records.create cold': [
    READ,
    STATE,
    READ,
    CONFIG_STATE,
    VERSION_ROW,
    VERSION_DOC,
    READ,
    USER_ROLES,
    READ,
    STATE,
    WRITE_CREATE,
    INSERT_RECORD,
    SEARCH_ROW,
    INDEX_FIELDS,
    INDEX_ROWS,
    RECORD_VERSION,
  ],
  'records.create warm': [
    READ,
    STATE,
    READ,
    STATE,
    WRITE_CREATE,
    INSERT_RECORD,
    SEARCH_ROW,
    INDEX_FIELDS,
    INDEX_ROWS,
    RECORD_VERSION,
  ],
};
const COUNTS = {
  'me.get cold': 6,
  'me.get warm': 2,
  'records.list cold': 8,
  'records.list warm': 4,
  'records.create cold': 11,
  'records.create warm': 7,
};

const seedActor = { userId: null, staffId: null, requestId: 'access-attributes-test' };
const expr = (root: Record<string, unknown>) => ({ v: 1, root });
const BRANCH = newId();
const SCOPED = newId();
/** A deal's org unit, filled with the creator's primary unit when left empty. */
const branchField = {
  id: BRANCH,
  kind: 'field',
  key: 'x_branch',
  rev: 1,
  body: {
    typeId: DEAL,
    type: 'orgUnit',
    name: { en: 'Branch' },
    order: 200,
    orgUnitDefault: 'creator',
  },
} as ConfigObject;
/** Reads the deals of the member's units and those below; creates deals. */
const scopedRole = {
  id: SCOPED,
  kind: 'role',
  key: 'x_scoped',
  rev: 1,
  body: {
    name: { en: 'Scoped' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: expr({ op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnitsBelow' }] }),
        },
        create: { allow: true },
      },
    },
  },
} as ConfigObject;

/**
 * The one role of the CRM template that names a role variable (`warehouse`, T16CS15), hidden by the
 * tenant: a tenant that has no such role, as every CRM tenant was before that step.
 */
const WAREHOUSE = objectOf('role', 'warehouse');
const withoutWarehouse = {
  id: WAREHOUSE.id,
  kind: 'role',
  key: WAREHOUSE.key,
  rev: 1,
  base: { layer: CRM_TEMPLATE, rev: WAREHOUSE.rev },
  removed: true,
} as unknown as ConfigObject;

interface Row {
  id: string;
  values: Record<string, unknown>;
}
interface Me {
  roles: { id: string }[];
  configVersion: number;
  permissionsVersion: number;
}

/** A clock a test moves, and an attribute cache on it. */
function clocked(): { cache: AttributeCache; tick: (ms: number) => void } {
  let now = 1_000_000;
  return {
    cache: createAttributeCache({ now: () => now }),
    tick: (ms) => {
      now += ms;
    },
  };
}

const unit = async (db: TenantDb, label: string): Promise<string> =>
  (await saveOrgUnit(db, seedActor, { parentId: null, kind: 'department', name: { en: label } }))
    .id;
const placeIn = (db: TenantDb, userId: string, unitId: string) =>
  setMembership(db, seedActor, userId, [{ orgUnitId: unitId, isPrimary: true }]);

async function call<T>(
  app: TestApp,
  m: { session: { cookie: string } },
  host: string,
  path: string,
  input?: unknown,
) {
  const res = await answer<T>(app.as(m.session, host).call(path, input));
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
const createDeal = (app: TestApp, m: Member, host: string, name: string, values = {}) =>
  call<Row>(app, m, host, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: name, [STAGE]: 'lead', ...values },
  });
/** The names of the deals the member lists, of those named with `prefix`, sorted. */
const dealNames = async (app: TestApp, m: Member, host: string, prefix: string) =>
  (await call<{ rows: Row[] }>(app, m, host, 'records.list', { typeId: DEAL })).rows
    .map((r) => String(r.values[NAME]))
    .filter((n) => n.startsWith(prefix))
    .sort();

/** `permissionsVersion` as it was before attributes existed: role ids and version only. */
const legacyVersion = (roleIds: readonly string[], configVersion: number): number =>
  createHash('sha256')
    .update(JSON.stringify([[...roleIds].sort(), configVersion]))
    .digest()
    .readUInt32BE(0) & 0x7fffffff;

describe('a tenant without a variable role pays nothing', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace('standard', [withoutWarehouse]);
  }, 120_000);

  it('the configuration has no role with a variable', async () => {
    expect(roleVarsUsed(await loadConfigInput(ws.tenantId))).toBe(false);
  });

  it('me.get, records.list and records.create send exactly the statements of before the step', async () => {
    const app = testApp({ roles: createRoleCache() });
    const runs: Record<string, (client: ReturnType<TestApp['as']>) => Promise<{ status: number }>> =
      {
        'me.get': (c) => c.call('me.get'),
        'records.list': (c) => c.call('records.list', { typeId: DEAL }),
        'records.create': (c) =>
          c.call('records.create', {
            typeId: DEAL,
            values: { [NAME]: 'Counted', [STAGE]: 'lead' },
          }),
      };
    const seen: Record<string, string[]> = {};
    for (const [name, run] of Object.entries(runs)) {
      for (const phase of ['cold', 'warm'] as const) {
        if (phase === 'cold') resetLoaderCaches();
        const client = (phase === 'cold' ? testApp({ roles: createRoleCache() }) : app).as(
          ws.members.sales.session,
          ws.host,
        );
        if (phase === 'warm') await run(client);
        const { result, sent } = await counted(() => run(client));
        expect(result.status, `${name} ${phase}`).toBe(200);
        seen[`${name} ${phase}`] = sent;
      }
    }
    expect(seen).toEqual(BEFORE);
    expect(
      Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, statementsOf(v).length])),
    ).toEqual(COUNTS);
    // No attribute is read, and `loadAccess` answers without any.
    expect(
      Object.values(seen)
        .flat()
        .filter((s) => s.includes('user_org_units')),
    ).toEqual([]);
    const access = await loadAccess({
      tenantId: ws.tenantId,
      user: { id: ws.members.sales.userId },
      features: [],
    });
    expect(access.attributes).toBeNull();
  });

  it('permissionsVersion is the number it was before the step', async () => {
    const app = testApp();
    const me = await call<Me>(app, ws.members.sales, ws.host, 'me.get');
    const held = me.roles.map((r) => r.id);
    expect(held).toEqual([ROLE_IDS.sales]);
    expect(me.permissionsVersion).toBe(legacyVersion(held, me.configVersion));
    expect(permissionsVersion(held, me.configVersion, '')).toBe(
      legacyVersion(held, me.configVersion),
    );
    expect(permissionsVersion(held, me.configVersion, 'a'.repeat(64))).not.toBe(
      legacyVersion(held, me.configVersion),
    );
  });
});

describe('a tenant on the CRM template as it is', () => {
  it('has the variable role `warehouse`: a member without it costs one attribute read per 30 s, and is told nothing else', async () => {
    const ws = await crmWorkspace();
    expect(roleVarsUsed(await loadConfigInput(ws.tenantId))).toBe(true);
    const { cache, tick } = clocked();
    resetLoaderCaches();
    const client = testApp({ roles: createRoleCache(), attributes: cache }).as(
      ws.members.sales.session,
      ws.host,
    );
    const list = async () => {
      const { result, sent } = await counted(() => client.call('records.list', { typeId: DEAL }));
      expect(result.status).toBe(200);
      return sent;
    };
    // What the request sends beside the attributes is what a tenant without the role sends.
    const cold = await list();
    expect(attributeReads(cold)).toBe(1);
    expect(statementsOf(cold).filter((s) => !s.startsWith('with below as ('))).toEqual(
      statementsOf(BEFORE['records.list cold'] ?? []),
    );
    tick(29_999);
    expect(await list()).toEqual(BEFORE['records.list warm']);
    tick(1);
    expect(attributeReads(await list())).toBe(1);
  }, 120_000);
});

describe('a tenant with a variable role', () => {
  let ws: Workspace;
  let a: string;
  let b: string;
  /** The deals of this block are named with this prefix. */
  const tag = unique('v');
  beforeAll(async () => {
    ws = await crmWorkspace('standard', [branchField, scopedRole]);
    a = await unit(ws.db, 'A');
    b = await unit(ws.db, 'B');
    // `mover` and `limited` hold the scoped role, the first in A, the second in B.
    for (const [m, at] of [
      [ws.mover, a],
      [ws.members.limited, b],
    ] as const) {
      await setUserRoles(ws.db, seedActor, m.userId, [SCOPED]);
      await placeIn(ws.db, m.userId, at);
    }
    const admin = testApp();
    await createDeal(admin, ws.members.admin, ws.host, `${tag} in A`, { [BRANCH]: a });
    await createDeal(admin, ws.members.admin, ws.host, `${tag} in B`, { [BRANCH]: b });
  }, 120_000);

  it('the configuration has a role with a variable', async () => {
    expect(roleVarsUsed(await loadConfigInput(ws.tenantId))).toBe(true);
  });

  it('the first request reads the attributes once, a second within 30 s none; 30 s after a membership change the list and permissionsVersion follow', async () => {
    const { cache, tick } = clocked();
    const app = testApp({ attributes: cache });
    const first = await counted(() => dealNames(app, ws.mover, ws.host, tag));
    expect(first.result).toEqual([`${tag} in A`]);
    expect(attributeReads(first.sent)).toBe(1);
    tick(29_999);
    const second = await counted(() => dealNames(app, ws.mover, ws.host, tag));
    expect(second.result).toEqual([`${tag} in A`]);
    expect(attributeReads(second.sent)).toBe(0);
    const before = await call<Me>(app, ws.mover, ws.host, 'me.get');
    expect(before.permissionsVersion).not.toBe(
      legacyVersion(
        before.roles.map((r) => r.id),
        before.configVersion,
      ),
    );

    // The mover moves to B: within the 30 s the cached attributes still answer.
    await placeIn(ws.db, ws.mover.userId, b);
    expect(await dealNames(app, ws.mover, ws.host, tag)).toEqual([`${tag} in A`]);
    expect((await call<Me>(app, ws.mover, ws.host, 'me.get')).permissionsVersion).toBe(
      before.permissionsVersion,
    );
    tick(1);
    const moved = await counted(() => dealNames(app, ws.mover, ws.host, tag));
    expect(moved.result).toEqual([`${tag} in B`]);
    expect(attributeReads(moved.sent)).toBe(1);
    const after = await call<Me>(app, ws.mover, ws.host, 'me.get');
    expect(after.roles.map((r) => r.id)).toEqual(before.roles.map((r) => r.id));
    expect(after.configVersion).toBe(before.configVersion);
    expect(after.permissionsVersion).not.toBe(before.permissionsVersion);
  });

  it('two members with the same roles and different units share one resolved configuration without unit ids, and get different policies', async () => {
    // The viewer joins the scoped role in A; `limited` holds it in B.
    await setUserRoles(ws.db, seedActor, ws.members.viewer.userId, [SCOPED]);
    await placeIn(ws.db, ws.members.viewer.userId, a);
    resetLoaderCaches();
    const of = (userId: string) =>
      loadAccess({ tenantId: ws.tenantId, user: { id: userId }, features: [] });
    const inA = await of(ws.members.viewer.userId);
    const inB = await of(ws.members.limited.userId);
    expect(loaderStats()).toEqual({ resolved: 1, hits: 1 });
    expect(inA.config).toBe(inB.config);
    const text = JSON.stringify(inA.config);
    expect(text).not.toContain(a);
    expect(text).not.toContain(b);
    expect(inA.attributes?.primaryOrgUnit).toBe(a);
    expect(inB.attributes?.primaryOrgUnit).toBe(b);
    expect(inA.policy).not.toEqual(inB.policy);
    const readOf = (access: typeof inA) => JSON.stringify(access.policy.types[DEAL]?.read);
    expect(readOf(inA)).toContain(a);
    expect(readOf(inA)).not.toContain(b);
    expect(readOf(inB)).toContain(b);
    expect(readOf(inB)).not.toContain(a);
  });

  it('attribute members on input.user of loadAccess change nothing', async () => {
    resetLoaderCaches();
    const userId = ws.members.limited.userId;
    const own = await loadAccess({ tenantId: ws.tenantId, user: { id: userId }, features: [] });
    const given = await loadAccess({
      tenantId: ws.tenantId,
      user: {
        id: userId,
        orgUnits: [a],
        orgUnitsBelow: [a],
        groups: [newId()],
        colleagues: [newId()],
        primaryOrgUnit: a,
      },
      features: [],
    });
    expect(given.policy).toEqual(own.policy);
    expect(given.attributes).toEqual(own.attributes);
    expect(given.config).toBe(own.config);
    expect(JSON.stringify(given.policy)).not.toContain(a);
    // On a preview as roles too, both sides are built with the stored attributes only.
    const asRoles = { stack: 'full' as const, readOnly: true, asRoles: [SCOPED] };
    const previewOwn = await loadAccess({
      tenantId: ws.tenantId,
      user: { id: userId },
      features: [],
      preview: asRoles,
    });
    const previewGiven = await loadAccess({
      tenantId: ws.tenantId,
      user: { id: userId, orgUnitsBelow: [a], primaryOrgUnit: a },
      features: [],
      preview: asRoles,
    });
    expect(previewGiven.policy).toEqual(previewOwn.policy);
    expect(JSON.stringify(previewOwn.policy)).toContain(b);
    expect(JSON.stringify(previewOwn.policy)).not.toContain(a);
  });

  it('a job reading as a member gets the policy of a request of theirs', async () => {
    const job = await recipientAccess(
      ws.db,
      ws.tenantId,
      ws.members.limited.userId,
      'access-attributes-job',
    );
    if (!job) throw new Error('limited is a member');
    const names = (await job.store.list({ typeId: DEAL })).rows
      .map((r) => String(r.values[NAME]))
      .filter((n) => n.startsWith(tag))
      .sort();
    expect(names).toEqual([`${tag} in B`]);
    expect(names).toEqual(await dealNames(testApp(), ws.members.limited, ws.host, tag));
  });

  it('without an injected cache every app and job of the process share one cache, which resetLoaderCaches empties', async () => {
    resetLoaderCaches();
    const member = ws.members.limited;
    const first = await counted(() => dealNames(testApp(), member, ws.host, tag));
    expect(first.result).toEqual([`${tag} in B`]);
    expect(attributeReads(first.sent)).toBe(1);
    // Another app of the same process, and a job reading as the member: the entry answers both.
    const second = await counted(() => dealNames(testApp(), member, ws.host, tag));
    expect(second.result).toEqual([`${tag} in B`]);
    expect(attributeReads(second.sent)).toBe(0);
    const job = await counted(() =>
      recipientAccess(ws.db, ws.tenantId, member.userId, 'access-attributes-shared'),
    );
    expect(job.result).not.toBeNull();
    expect(attributeReads(job.sent)).toBe(0);
    resetLoaderCaches();
    const third = await counted(() => dealNames(testApp(), member, ws.host, tag));
    expect(third.result).toEqual([`${tag} in B`]);
    expect(attributeReads(third.sent)).toBe(1);
  });

  it('records.create fills the creator primary unit from the loaded attributes', async () => {
    const app = testApp({ attributes: clocked().cache });
    const { result, sent } = await counted(() =>
      createDeal(app, ws.members.limited, ws.host, `${tag} default`),
    );
    expect(result.values[BRANCH]).toBe(b);
    expect(attributeReads(sent)).toBe(1);
    // The store checks the given unit and does not read the creator's units itself.
    expect(sent.some((s) => s.startsWith('select id::text as id from tenant.org_units'))).toBe(
      true,
    );
    expect(sent.some((s) => s.includes('u.is_primary'))).toBe(false);
  });
});

describe('records.create without loaded attributes', () => {
  it('fills the creator primary unit when no role names a variable (the store reads it)', async () => {
    const ws = await crmWorkspace('standard', [branchField, withoutWarehouse]);
    expect(roleVarsUsed(await loadConfigInput(ws.tenantId))).toBe(false);
    const x = await unit(ws.db, 'X');
    await placeIn(ws.db, ws.members.sales.userId, x);
    const app = testApp();
    const { result, sent } = await counted(() =>
      createDeal(app, ws.members.sales, ws.host, 'Defaulted'),
    );
    expect(result.values[BRANCH]).toBe(x);
    expect(attributeReads(sent)).toBe(0);
    expect(sent.some((s) => s.includes('u.is_primary'))).toBe(true);
  }, 120_000);
});

describe('a member of two tenants', () => {
  it('gets the attributes of each tenant in that tenant, from one cache', async () => {
    const one = await crmWorkspace('standard', [branchField, scopedRole]);
    const shared = one.members.viewer;
    const owner = `${unique('owner')}@example.test`;
    const two = await seedTenant({
      subdomain: unique('two'),
      plan: 'standard',
      users: [owner, shared.email],
    });
    expect(two.users[shared.email]).toBe(shared.userId);
    const twoDb = getTenantDb(two.tenantId);
    await commitVersion(twoDb, seedActor, {
      source: 'provision',
      expectedVersion: null,
      pins: [one.pin],
      doc: { schemaVersion: 1, objects: [branchField, scopedRole] },
    });
    await setUserRoles(twoDb, seedActor, two.users[owner] as string, [ROLE_IDS.admin]);
    await setUserRoles(twoDb, seedActor, shared.userId, [SCOPED]);
    await setUserRoles(one.db, seedActor, shared.userId, [SCOPED]);
    const inOne = await unit(one.db, 'One');
    const otherOne = await unit(one.db, 'Other one');
    const inTwo = await unit(twoDb, 'Two');
    await placeIn(one.db, shared.userId, inOne);
    await placeIn(twoDb, shared.userId, inTwo);

    const app = testApp({ attributes: clocked().cache });
    const tag = unique('m');
    const ownerOfTwo: Member = {
      role: 'admin',
      email: owner,
      userId: two.users[owner] as string,
      session: await signInAs(owner, two.host),
    };
    await createDeal(app, one.members.admin, one.host, `${tag} one`, { [BRANCH]: inOne });
    await createDeal(app, one.members.admin, one.host, `${tag} other`, { [BRANCH]: otherOne });
    await createDeal(app, ownerOfTwo, two.host, `${tag} two`, { [BRANCH]: inTwo });
    const onTwo: Member = { ...shared, session: await signInAs(shared.email, two.host) };

    const first = await counted(() => dealNames(app, shared, one.host, tag));
    expect(first.result).toEqual([`${tag} one`]);
    expect(attributeReads(first.sent)).toBe(1);
    const second = await counted(() => dealNames(app, onTwo, two.host, tag));
    expect(second.result).toEqual([`${tag} two`]);
    expect(attributeReads(second.sent)).toBe(1);
    // Each tenant's entry stays its own.
    expect(await dealNames(app, shared, one.host, tag)).toEqual([`${tag} one`]);
    expect(await dealNames(app, onTwo, two.host, tag)).toEqual([`${tag} two`]);
    const created = await createDeal(app, onTwo, two.host, `${tag} two again`);
    expect(created.values[BRANCH]).toBe(inTwo);
  }, 120_000);
});
