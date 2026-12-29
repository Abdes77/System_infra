// The hardening pass of the field type `legalEntity` (step T14FS05; docs/design/part-14.md 4.5 and
// section 5, reviewer item 8; docs/THREAT_MODEL.md TE-6), through the API as a careless or hostile
// member: malformed ids in values and filters, another tenant's id, a merged save, a default
// formula of a locked field, a repeated command, a default entity that moves and an entity archived
// between two saves, a tenant without a default entity, and the writes no person makes in the
// request: workflow steps and the commands of an offline queue. Every refusal is a 4xx of the
// contract, names nothing the caller may not see and writes nothing. The repairs of the CSV dry run
// have their tests in `../csv/legal-entity.test.ts` and `../csv/csv-dry-numbered.test.ts`.
//
// Each describe has a workspace of its own; no case relies on another.
import type { ConfigObject } from '@erp/config';
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  type Answer,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DESCRIPTION = objectOf('field', 'description', DEAL).id;
/**
 * On `deal`: an optional entity, a `required` one, a person the caller sends, and an optional
 * entity whose default formula reads that person.
 */
const ENTITY = newId();
const BILLING = newId();
const PICKED = newId();
const FROM_PICKED = newId();
const HIDDEN_ROLE = newId();
const READONLY_ROLE = newId();

const field = (id: string, key: string, body: object = {}): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, name: { en: key }, order: 500, type: 'legalEntity', ...body },
  }) as ConfigObject;
const role = (id: string, key: string, fields: Record<string, string>): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: key },
      grants: {},
      rules: {
        [DEAL]: {
          read: { allow: true },
          create: { allow: true },
          update: { allow: true },
          fields,
        },
      },
    },
  }) as ConfigObject;
const all = (mode: string) => ({ [ENTITY]: mode, [BILLING]: mode, [FROM_PICKED]: mode });
const CONFIG: ConfigObject[] = [
  field(ENTITY, 'x_entity'),
  field(BILLING, 'x_billing', { required: true }),
  field(PICKED, 'x_picked', { type: 'user' }),
  field(FROM_PICKED, 'x_from_picked', { defaultValue: { formula: 'x_picked' } }),
  role(HIDDEN_ROLE, 'x_entity_hidden', all('hidden')),
  role(READONLY_ROLE, 'x_entity_ro', all('readonly')),
];

interface Rec {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Refusal {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}
type Res = Answer<Rec & Refusal>;

const app = testApp();
const seedActor = { userId: null, staffId: null, requestId: 'test.money.entity-field' };
const tenants: TestTenant[] = [];
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

/** Runs `sql` in a tenant as the owner of the tables. */
const inTenant = <T>(tenantId: string, sql: string, params: unknown[] = []): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as T[];
  });

async function addEntity(tenantId: string, code: string, isDefault = false): Promise<string> {
  const id = newId();
  await inTenant(
    tenantId,
    `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency, is_default)
     values ($1::uuid, $2::uuid, $3, $3, 'EUR', $4)`,
    [tenantId, id, code, isDefault],
  );
  return id;
}

/** A workspace with its members, entities and shorthands. */
async function space(extra: ConfigObject[] = [], withDefault = true) {
  const ws: Workspace = await crmWorkspace('standard', [...CONFIG, ...extra]);
  await overrideFeatures(ws.tenantId, {
    'money.entities': true,
    'money.packs': true,
    'workflows.core': true,
  });
  await setUserRoles(ws.db, seedActor, ws.members.sales.userId, [HIDDEN_ROLE]);
  await setUserRoles(ws.db, seedActor, ws.members.viewer.userId, [READONLY_ROLE]);
  const other = await createTestTenant();
  tenants.push(other);
  const main = await addEntity(ws.tenantId, 'MAIN', withDefault);
  const south = await addEntity(ws.tenantId, 'SOUTH');
  const old = await addEntity(ws.tenantId, 'OLD');
  /** The live default entity of another tenant. */
  const foreign = await addEntity(other.tenantId, 'FOREIGN', true);
  const { admin, sales: hidden, viewer: readonly } = ws.members;

  const call = <T = Rec & Refusal>(m: Member, path: string, input: unknown) =>
    answer<T>(app.as(m.session, ws.host).call(path, input));
  const ok = async <T>(m: Member, path: string, input: unknown): Promise<T> => {
    const res = await call<T>(m, path, input);
    expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  };
  const create = (values: Record<string, unknown>, m: Member = admin, more: object = {}) =>
    call(m, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Attack', [STAGE]: 'lead', ...values },
      ...more,
    });
  const made = async (values: Record<string, unknown> = {}, m: Member = admin): Promise<Rec> => {
    const res = await create(values, m);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data;
  };
  const update = (
    id: string,
    expectedVersion: number,
    values: Record<string, unknown>,
    m: Member = admin,
    more: object = {},
  ) => call(m, 'records.update', { typeId: DEAL, id, expectedVersion, values, ...more });
  const archive = (id: string, archived = true) =>
    ok(admin, 'money.entities.setArchived', { id, archived });
  await archive(old);
  return {
    ws,
    admin,
    hidden,
    readonly,
    main,
    south,
    old,
    foreign,
    call,
    ok,
    create,
    made,
    update,
    archive,
    makeDefault: (id: string) => ok(admin, 'money.entities.setDefault', { id }),
    /** The record as the admin, who sees every field, reads it. */
    read: (id: string) => ok<Rec | null>(admin, 'records.get', { typeId: DEAL, id }),
    /** How much the writes of records left: records, audit rows and events. */
    traces: async () => {
      const total = await ok<{ groups: { values: unknown[] }[] }>(admin, 'records.totals', {
        typeId: DEAL,
        measures: [{ fn: 'count' }],
      });
      const [rows] = await inTenant<{ audit: string; events: string }>(
        ws.tenantId,
        `select (select count(*) from tenant.audit_log where action like 'record.%') as audit,
                (select count(*) from tenant.outbox where topic like 'record.%') as events`,
      );
      return {
        records: total.groups[0]?.values[0],
        audit: Number(rows?.audit),
        events: Number(rows?.events),
      };
    },
  };
}
type Space = Awaited<ReturnType<typeof space>>;

const issuesOf = (res: Res) => (res.data.data?.issues ?? []).map((i) => [i.path, i.code]);
/** The refusal of a save: 422 with exactly these issues. */
const refusedWith = (res: Res, issues: [string, string][], what = '') => {
  expect(res.status, `${what} ${JSON.stringify(res.data)}`).toBe(422);
  expect(res.data.code, what).toBe('VALIDATION');
  expect(issuesOf(res), what).toEqual(issues);
};
const expr = (root: object) => ({ v: 1, root });

/** Values that are no id, each with the issue `records.create` and `records.update` answer. */
const malformed = (id: string): [string, unknown, string][] => [
  ['no id', 'MAIN', 'invalid_format'],
  ['a NUL character', `${id.slice(0, -1)}\u0000`, 'invalid_format'],
  ['a NUL character after the id', `${id}\u0000`, 'invalid_format'],
  ['half a surrogate pair', `${id.slice(0, -1)}\ud800`, 'invalid_format'],
  ['spaces inside', `${id.slice(0, 8)} ${id.slice(9)}`, 'invalid_format'],
  ['no hyphens', id.replaceAll('-', ''), 'invalid_format'],
  ['braces, which PostgreSQL would take', `{${id}}`, 'invalid_format'],
  ['two ids', `${id}${id}`, 'invalid_format'],
  ['a very long text', 'a'.repeat(300_000), 'invalid_format'],
  ['SQL', `${id}' or true --`, 'invalid_format'],
  ['a number', 7, 'invalid_type'],
  ['a boolean', true, 'invalid_type'],
  ['an array with the id', [id], 'invalid_type'],
  ['an empty array', [], 'invalid_type'],
];

describe('malformed and foreign ids', () => {
  let s: Space;
  beforeAll(async () => {
    s = await space();
  }, 180_000);

  it('a value that is no id is refused on create and update, in a required field too, and writes nothing', async () => {
    const row = await s.made({ [ENTITY]: s.south });
    const before = await s.traces();
    for (const [what, value, code] of malformed(s.south)) {
      refusedWith(await s.create({ [ENTITY]: value }), [[ENTITY, code]], what);
      // Only "no value" is filled: a bad value is not replaced by the default entity.
      refusedWith(await s.create({ [BILLING]: value }), [[BILLING, code]], what);
      refusedWith(await s.update(row.id, 1, { [ENTITY]: value }), [[ENTITY, code]], what);
    }
    // An object is no value of any field but money: the input schema refuses it before the store.
    for (const res of [
      await s.create({ [ENTITY]: { id: s.south } }),
      await s.update(row.id, 1, { [ENTITY]: { id: s.south } }),
    ]) {
      expect([res.status, res.data.code]).toEqual([400, 'BAD_REQUEST']);
    }
    expect(await s.traces()).toEqual(before);
    expect(await s.read(row.id)).toEqual(row);
  });

  it('an own id in upper case or with spaces around it is stored in its one form', async () => {
    for (const sent of [s.south.toUpperCase(), `  ${s.south}\n`, ` ${s.south.toUpperCase()} `]) {
      const row = await s.made({ [ENTITY]: sent });
      expect(row.values[ENTITY]).toBe(s.south);
      // Sent again in the other form on an update: the value stays, an archived one included.
      const next = await s.update(row.id, 1, { [ENTITY]: sent });
      expect(next.data.values[ENTITY]).toBe(s.south);
      const [audit] = await inTenant<{ detail: { changes: Record<string, unknown> } }>(
        s.ws.tenantId,
        `select detail from tenant.audit_log where object_id = $1 and action = 'record.update'`,
        [row.id],
      );
      expect(audit?.detail.changes).toEqual({});
    }
    refusedWith(await s.create({ [ENTITY]: s.old.toUpperCase() }), [[ENTITY, 'archived_entity']]);
  });

  it("another tenant's id is answered as a random one on create and update, in upper case too", async () => {
    const row = await s.made();
    const before = await s.traces();
    for (const shape of [(id: string) => id, (id: string) => ` ${id.toUpperCase()} `]) {
      for (const save of [
        (id: string) => s.create({ [ENTITY]: id }),
        (id: string) => s.update(row.id, 1, { [ENTITY]: id }),
      ]) {
        const foreign = await save(shape(s.foreign));
        refusedWith(foreign, [[ENTITY, 'unknown_entity']]);
        expect(foreign).toEqual(await save(shape(newId())));
        expect(JSON.stringify(foreign.data).toLowerCase()).not.toContain(s.foreign);
      }
    }
    expect(await s.traces()).toEqual(before);
  });

  it("another tenant's id in a filter finds nothing and is answered as a random one", async () => {
    await s.made({ [ENTITY]: s.south });
    const filters = (id: string): [string, object][] => [
      ['eq', { op: 'eq', left: { field: ENTITY }, right: { value: id } }],
      ['in', { op: 'in', left: { field: ENTITY }, right: [{ value: id }] }],
      ['eq on the required field', { op: 'eq', left: { field: BILLING }, right: { value: id } }],
    ];
    const random = filters(newId());
    for (const [at, [what, root]] of filters(s.foreign).entries()) {
      const list = (r: object) =>
        s.call<{ rows: unknown[] }>(s.admin, 'records.list', { typeId: DEAL, filter: expr(r) });
      const totals = (r: object) =>
        s.call<{ groups: unknown }>(s.admin, 'records.totals', {
          typeId: DEAL,
          filter: expr(r),
          measures: [{ fn: 'count' }],
        });
      const other = random[at]?.[1] as object;
      const found = await list(root);
      expect(found.status, what).toBe(200);
      expect(found.data.rows, what).toEqual([]);
      expect(found, what).toEqual(await list(other));
      expect(await totals(root), what).toEqual(await totals(other));
    }
    // Beside an own id only the own rows come back, as many as without the foreign one.
    const rowsIn = async (ids: string[]) =>
      (
        await s.ok<{ rows: Rec[] }>(s.admin, 'records.list', {
          typeId: DEAL,
          filter: expr({
            op: 'in',
            left: { field: ENTITY },
            right: ids.map((value) => ({ value })),
          }),
        })
      ).rows;
    const own = await rowsIn([s.south]);
    expect(own.length).toBeGreaterThan(0);
    expect(await rowsIn([s.foreign, s.south])).toEqual(own);
  });

  it('a malformed id in a filter is refused, never a server error and never a match', async () => {
    await s.made({ [ENTITY]: s.south });
    for (const [what, value] of malformed(s.south)) {
      for (const root of [
        { op: 'eq', left: { field: ENTITY }, right: { value } },
        { op: 'in', left: { field: ENTITY }, right: [{ value }] },
      ]) {
        const res = await s.call<Refusal & { rows?: unknown[] }>(s.admin, 'records.list', {
          typeId: DEAL,
          filter: expr(root),
        });
        const where = `${what} ${root.op} ${JSON.stringify(res.data).slice(0, 300)}`;
        expect([400, 422], where).toContain(res.status);
      }
    }
  });
});

describe('a merged save', () => {
  it('checks the entity it sets as any other save, before the version', async () => {
    const s = await space();
    const row = await s.made({ [ENTITY]: s.main });
    // Another save made version 2; every save below is based on version 1.
    expect((await s.update(row.id, 1, { [DESCRIPTION]: 'Second' })).data.version).toBe(2);
    const before = await s.traces();
    refusedWith(await s.update(row.id, 1, { [ENTITY]: s.old }), [[ENTITY, 'archived_entity']]);
    const foreign = await s.update(row.id, 1, { [ENTITY]: s.foreign });
    refusedWith(foreign, [[ENTITY, 'unknown_entity']]);
    expect(foreign).toEqual(await s.update(row.id, 1, { [ENTITY]: newId() }));
    expect(await s.traces()).toEqual(before);

    const merged = await s.update(row.id, 1, { [ENTITY]: s.south });
    expect(merged.data, JSON.stringify(merged.data)).toMatchObject({
      version: 3,
      values: { [ENTITY]: s.south, [DESCRIPTION]: 'Second' },
    });
    // The entity was changed since version 2: a save of it based on that version is a conflict, and
    // one that a role may not write is dropped, so it clashes with nothing and names no field.
    const clash = await s.update(row.id, 2, { [ENTITY]: s.main });
    expect([clash.status, clash.data.code]).toEqual([409, 'CONFLICT']);
    const dropped = await s.update(
      row.id,
      2,
      { [ENTITY]: s.main, [DESCRIPTION]: 'Fourth' },
      s.hidden,
    );
    expect(dropped.status, JSON.stringify(dropped.data)).toBe(200);
    expect(JSON.stringify(dropped.data)).not.toContain(ENTITY);
    expect((await s.read(row.id))?.values).toMatchObject({
      [ENTITY]: s.south,
      [DESCRIPTION]: 'Fourth',
    });
  }, 180_000);
});

describe('a default formula of a field the creator may not write', () => {
  it('no answer names the field, whatever the formula gives; a refused result is no value', async () => {
    const s = await space();
    for (const [mode, m] of [
      ['hidden', s.hidden],
      ['readonly', s.readonly],
    ] as const) {
      for (const [what, picked] of [
        ['an archived entity', s.old],
        ["another tenant's", s.foreign],
        ['nothing', newId()],
      ] as const) {
        const res = await s.create({ [PICKED]: picked }, m);
        expect(res.status, `${mode} ${what} ${JSON.stringify(res.data)}`).toBe(200);
        expect(JSON.stringify(res.data), `${mode} ${what}`).not.toContain(FROM_PICKED);
        expect((await s.read(res.data.id))?.values).not.toHaveProperty(FROM_PICKED);
      }
      // What the formula reads is the caller's own value: only that one is named.
      const before = await s.traces();
      for (const [what, value, code] of malformed(s.south)) {
        const res = await s.create({ [PICKED]: value }, m);
        refusedWith(res, [[PICKED, code]], `${mode} ${what}`);
        expect(JSON.stringify(res.data), `${mode} ${what}`).not.toContain(FROM_PICKED);
      }
      expect(await s.traces()).toEqual(before);
    }
    // The control: who may write the field is told, and a live entity is stored.
    refusedWith(await s.create({ [PICKED]: s.old }), [[FROM_PICKED, 'archived_entity']]);
    expect((await s.made({ [PICKED]: s.south })).values[FROM_PICKED]).toBe(s.south);
  }, 180_000);
});

describe('saves around a change of the entities', () => {
  let s: Space;
  beforeAll(async () => {
    s = await space();
  }, 180_000);

  it('a repeated command answers the first record, after the default moved and its entity was archived', async () => {
    const first = await addEntity(s.ws.tenantId, `A${newId().slice(-6).toUpperCase()}`);
    await s.makeDefault(first);
    const command = { commandId: newId() };
    const made = await s.create({}, s.admin, command);
    expect(made.data.values[BILLING], JSON.stringify(made.data)).toBe(first);
    const locked = { commandId: newId() };
    const byHidden = await s.create({ [BILLING]: s.south }, s.hidden, locked);
    expect(byHidden.status, JSON.stringify(byHidden.data)).toBe(200);

    await s.makeDefault(s.main);
    await s.archive(first);
    const before = await s.traces();
    expect(await s.create({}, s.admin, command)).toEqual(made);
    // The replay of a hidden field's record does not name it either.
    const again = await s.create({ [BILLING]: s.south }, s.hidden, locked);
    expect(again).toEqual(byHidden);
    for (const secret of [BILLING, first, s.south]) {
      expect(JSON.stringify(again.data)).not.toContain(secret);
    }
    expect(await s.traces()).toEqual(before);
    expect((await s.read(byHidden.data.id))?.values[BILLING]).toBe(first);
  });

  it('a command refused for its entity is not spent: it succeeds once the entity is live again', async () => {
    const entity = await addEntity(s.ws.tenantId, `B${newId().slice(-6).toUpperCase()}`);
    await s.archive(entity);
    const command = { commandId: newId() };
    refusedWith(await s.create({ [ENTITY]: entity }, s.admin, command), [
      [ENTITY, 'archived_entity'],
    ]);
    await s.archive(entity, false);
    const made = await s.create({ [ENTITY]: entity }, s.admin, command);
    expect(made.data.values[ENTITY], JSON.stringify(made.data)).toBe(entity);
  });

  it('the default entity is the one of the moment of the save, for a hidden field too', async () => {
    await s.makeDefault(s.main);
    const before = [await s.made(), await s.made({}, s.hidden)];
    await s.makeDefault(s.south);
    const after = [await s.made(), await s.made({}, s.hidden)];
    const billed = async (rows: Rec[]) =>
      Promise.all(rows.map(async (r) => (await s.read(r.id))?.values[BILLING]));
    expect(await billed(after)).toEqual([s.south, s.south]);
    // The earlier records keep theirs.
    expect(await billed(before)).toEqual([s.main, s.main]);
    // The default entity cannot be archived, so the fill never gives an archived one.
    const refused = await s.call(s.admin, 'money.entities.setArchived', {
      id: s.south,
      archived: true,
    });
    expect(refused.status, JSON.stringify(refused.data)).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
    expect(await billed([await s.made({}, s.hidden)])).toEqual([s.south]);
  });

  it('an entity archived between two saves stays on the record and cannot be set again', async () => {
    const entity = await addEntity(s.ws.tenantId, `C${newId().slice(-6).toUpperCase()}`);
    const row = await s.made({ [ENTITY]: entity });
    await s.archive(entity);
    // Sent unchanged with another change: kept.
    const kept = await s.update(row.id, 1, { [ENTITY]: entity, [DESCRIPTION]: 'Kept' });
    expect(kept.data, JSON.stringify(kept.data)).toMatchObject({
      version: 2,
      values: { [ENTITY]: entity, [DESCRIPTION]: 'Kept' },
    });
    expect((await s.update(row.id, 2, { [ENTITY]: s.main })).status).toBe(200);
    refusedWith(await s.update(row.id, 3, { [ENTITY]: entity }), [[ENTITY, 'archived_entity']]);
    refusedWith(await s.create({ [ENTITY]: entity }), [[ENTITY, 'archived_entity']]);
    expect((await s.read(row.id))?.values[ENTITY]).toBe(s.main);
  });

  it('an entity with an applied country pack is archived and restored like any other: its records keep it, and its pack stays', async () => {
    const entity = await addEntity(s.ws.tenantId, `D${newId().slice(-6).toUpperCase()}`);
    const change = (expectedVersion: number, patch: object) =>
      s.call<{ version: number } & Refusal>(s.admin, 'money.entities.update', {
        id: entity,
        expectedVersion,
        patch,
      });
    const placed = await change(1, { country: 'SE' });
    expect(placed.status, JSON.stringify(placed.data)).toBe(200);
    const row = await s.made({ [ENTITY]: entity });
    await s.ok(s.admin, 'money.packs.apply', { legalEntityId: entity });
    const status = () => s.ok(s.admin, 'money.packs.status', { legalEntityId: entity });
    const applied = await status();
    expect(applied).toMatchObject({ status: 'ready', country: 'SE', rowVersion: 1 });

    // The pack fixes the country; a new name is taken. Neither touches the record.
    const moved = await change(placed.data.version, { country: 'FI' });
    expect([moved.status, moved.data.data?.issues]).toEqual([
      422,
      [{ path: 'country', code: 'locked' }],
    ]);
    expect((await change(placed.data.version, { name: 'Renamed' })).status).toBe(200);
    expect(await s.read(row.id)).toEqual(row);

    await s.archive(entity);
    expect(await s.read(row.id)).toEqual(row);
    refusedWith(await s.create({ [ENTITY]: entity }), [[ENTITY, 'archived_entity']]);
    expect(await status()).toEqual(applied);
    await s.archive(entity, false);
    expect((await s.made({ [ENTITY]: entity })).values[ENTITY]).toBe(entity);
    expect(await status()).toEqual(applied);
  });
});

describe('a tenant without a default entity', () => {
  it('refuses every create that would need one, takes a sent one, and fills as soon as there is one', async () => {
    const s = await space([], false);
    const before = await s.traces();
    for (const value of [undefined, null, '', ' \t']) {
      refusedWith(await s.create(value === undefined ? {} : { [BILLING]: value }), [
        [BILLING, 'required'],
      ]);
    }
    for (const m of [s.hidden, s.readonly]) {
      for (const values of [{}, { [BILLING]: s.south }, { [BILLING]: s.foreign }]) {
        const res = await s.create(values, m);
        expect([res.status, res.data.code], JSON.stringify(res.data)).toEqual([403, 'FORBIDDEN']);
        expect(JSON.stringify(res.data)).not.toContain(BILLING);
      }
    }
    expect(await s.traces()).toEqual(before);
    expect((await s.made({ [BILLING]: s.south })).values[BILLING]).toBe(s.south);
    // An update needs no default entity: it never fills.
    const row = await s.made({ [BILLING]: s.south });
    expect((await s.update(row.id, 1, { [DESCRIPTION]: 'x' }, s.hidden)).status).toBe(200);
    refusedWith(await s.update(row.id, 2, { [BILLING]: null }), [[BILLING, 'required']]);

    // Nothing remembers that there was none.
    await s.makeDefault(s.main);
    expect((await s.read((await s.made({}, s.hidden)).id))?.values[BILLING]).toBe(s.main);
  }, 180_000);
});

describe('writes that do not come from a person in the request', () => {
  const [OPEN_BOT, LOCKED_BOT] = [newId(), newId()];
  const f = (formula: string) => ({ formula });
  /** A button workflow of one step, run as a role. */
  const workflow = (id: string, stepId: string, key: string, roleId: string, step: object) =>
    ({
      id,
      kind: 'workflow',
      key,
      rev: 1,
      body: {
        name: { en: key },
        enabled: true,
        start: stepId,
        trigger: { kind: 'button', typeId: DEAL },
        runAs: { kind: 'role', roleId },
        steps: [{ id: stepId, ...step }],
      },
    }) as ConfigObject;
  const W = Object.fromEntries(
    ['open', 'locked', 'set', 'setLocked', 'reads'].map((k) => [k, newId()]),
  ) as Record<'open' | 'locked' | 'set' | 'setLocked' | 'reads', string>;
  const copy = {
    type: 'createRecord',
    typeId: DEAL,
    values: { [NAME]: f('"Copy of " & name'), [STAGE]: f('stage'), [ENTITY]: f('x_picked') },
    saveAs: 'copy',
  };
  const set = {
    type: 'updateRecord',
    target: { kind: 'trigger' },
    values: { [ENTITY]: f('x_picked') },
  };
  const extra: ConfigObject[] = [
    role(OPEN_BOT, 'x_bot_open', { [BILLING]: 'hidden' }),
    role(LOCKED_BOT, 'x_bot_locked', all('hidden')),
    workflow(W.open, newId(), 'x_wf_copy', OPEN_BOT, copy),
    workflow(W.locked, newId(), 'x_wf_copy_locked', LOCKED_BOT, copy),
    workflow(W.set, newId(), 'x_wf_set', OPEN_BOT, set),
    workflow(W.setLocked, newId(), 'x_wf_set_locked', LOCKED_BOT, set),
    workflow(W.reads, newId(), 'x_wf_reads', LOCKED_BOT, {
      type: 'updateRecord',
      target: { kind: 'trigger' },
      // Would tell every reader of the description which entity the record names.
      values: { [DESCRIPTION]: f('IF(ISBLANK(x_entity), "none", "some")') },
    }),
  ];
  let s: Space;

  beforeAll(async () => {
    s = await space(extra);
    resetJobs();
    registerServerJobs();
    setStepRuntime(runtimeReader());
  }, 180_000);
  afterAll(async () => {
    setStepRuntime(null);
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [s.ws.tenantId]),
    );
    resetJobs();
  }, 30_000);

  /** Runs a workflow on a record to its end; its row and the row of its one step. */
  const run = async (workflowId: string, recordId: string) => {
    const started = await startRun(
      s.ws.db,
      null,
      {
        workflowId,
        trigger: { kind: 'button', recordId, commandId: newId() },
        startedBy: s.admin.userId,
        depth: 1,
      },
      { runtime: runtimeReader() },
    );
    if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
    await runJobsUntilIdle({ tenantIds: [s.ws.tenantId], maxPasses: 500 });
    const [row] = await inTenant<{
      status: string;
      error_code: string | null;
      vars: { copy?: { id: string } };
      error_detail: string | null;
    }>(
      s.ws.tenantId,
      `select r.status, r.error_code, r.vars, st.error_detail
         from tenant.workflow_runs r
         join tenant.workflow_step_runs st on st.tenant_id = r.tenant_id and st.run_id = r.id
        where r.id = $1::uuid`,
      [started.runId],
    );
    if (!row) throw new Error('the run is gone');
    return row;
  };
  /** A deal whose person `x_picked` is `id`; its other entity fields are empty or the default. */
  const picks = async (id: string) => {
    const row = await s.made({ [PICKED]: id, [FROM_PICKED]: null });
    expect(row.values).not.toHaveProperty(ENTITY);
    return row;
  };

  it('a workflow step that sets an entity is checked: unknown, foreign and archived ids fail it and write nothing', async () => {
    for (const [picked, code] of [
      [s.foreign, 'unknown_entity'],
      [newId(), 'unknown_entity'],
      [s.old, 'archived_entity'],
    ] as const) {
      const source = await picks(picked);
      const before = await s.traces();
      for (const id of [W.open, W.set]) {
        expect(await run(id, source.id)).toMatchObject({
          status: 'failed',
          error_code: 'invalid_value',
          error_detail: `${ENTITY}:${code}`,
        });
      }
      expect(await s.traces()).toEqual(before);
      expect(await s.read(source.id)).toEqual(source);
    }
    // The control: a live entity is set, by the create and by the update.
    const source = await picks(s.south);
    const done = await run(W.open, source.id);
    expect(done.status).toBe('done');
    expect((await s.read(done.vars.copy?.id ?? ''))?.values).toMatchObject({
      [ENTITY]: s.south,
      [BILLING]: s.main,
    });
    expect((await run(W.set, source.id)).status).toBe('done');
    expect((await s.read(source.id))?.values[ENTITY]).toBe(s.south);
  }, 60_000);

  it('a workflow run as a role that may not write the field: the value is dropped, the required one filled', async () => {
    const source = await picks(s.south);
    const done = await run(W.locked, source.id);
    expect(done).toMatchObject({ status: 'done', error_code: null });
    const made = await s.read(done.vars.copy?.id ?? '');
    expect(made?.values[BILLING]).toBe(s.main);
    expect(made?.values).not.toHaveProperty(ENTITY);
    expect((await run(W.setLocked, source.id)).status).toBe('done');
    expect((await s.read(source.id))?.values).not.toHaveProperty(ENTITY);
  }, 60_000);

  it('a workflow run as a role that may not see the field cannot read it into another field', async () => {
    const source = await s.made({ [ENTITY]: s.south });
    expect(await run(W.reads, source.id)).toMatchObject({
      status: 'failed',
      error_code: 'definition_stale',
    });
    expect(await s.read(source.id)).toEqual(source);
  }, 60_000);

  it('a queued offline command is judged when it arrives, not when it was made', async () => {
    // The queue sends `records.create` with the id and the command id the device made, and
    // `records.update` with the version it was based on.
    const entity = await addEntity(s.ws.tenantId, 'QUEUED');
    const row = await s.made();
    const create = { id: newId(), commandId: newId() };
    const change = { commandId: newId() };
    const send = async () => [
      await s.create({ [ENTITY]: entity }, s.admin, create),
      await s.update(row.id, 1, { [ENTITY]: entity }, s.admin, change),
    ];
    await s.archive(entity);
    // While the device was away another save was made: the queued update would be merged.
    expect((await s.update(row.id, 1, { [DESCRIPTION]: 'Meanwhile' })).status).toBe(200);
    const before = await s.traces();
    for (const round of [1, 2]) {
      for (const res of await send()) {
        refusedWith(res, [[ENTITY, 'archived_entity']], `round ${round}`);
      }
    }
    expect(await s.read(create.id)).toBeNull();
    expect(await s.traces()).toEqual(before);
    // A device of a member who may not write the field: dropped, filled, and never in the answer.
    const queued = { id: newId(), commandId: newId() };
    for (const _ of [1, 2]) {
      const res = await s.create({ [ENTITY]: entity, [BILLING]: s.south }, s.hidden, queued);
      expect(res.data.id, JSON.stringify(res.data)).toBe(queued.id);
      for (const secret of [ENTITY, BILLING, entity, s.south, s.main]) {
        expect(JSON.stringify(res.data)).not.toContain(secret);
      }
    }
    const stored = await s.read(queued.id);
    expect(stored?.values[BILLING]).toBe(s.main);
    expect(stored?.values).not.toHaveProperty(ENTITY);
  });
});
