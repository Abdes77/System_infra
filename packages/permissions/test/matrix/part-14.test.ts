// K2, part 14 (docs/design/part-14.md section 5, "K2 cases"). Case 1: each admin procedure of
// `money.*` called by a member without `customize` is FORBIDDEN; each `money.*` procedure with its
// feature off is NOT_FOUND, for an admin too; the member procedures answer a plain member
// (`money.context`, and `money.currencies.list` where its feature is on).
//
// The set-up is shared by the steps of part 14 that add procedures (T14ES06, T14ES08, T14ES10):
// they add a row to `ADMIN_ROWS` or `MEMBER_ROWS` (and the feature key to `PART_14_KEYS` when
// it is new), and their own cases below. Case 2 (T14ES10, its own describe at the end, with a
// workspace of its own): `records.totals` with `convert` over a money field hidden for a role, a
// row rule and the currencies `conversion.rates` names; the `not_available` row of case 1 is in
// case 1's describe. Cases 3 to 5 (T14FS05, each its own describe with workspaces of its own): the
// field type `legalEntity` under hidden and read-only modes, the default entity a creator who may
// not write the field gets, and a row rule on the field. The rows of `money.packs.*` (design P11,
// step T14KS04) are in case 1's tables: `apply` is an admin row, `list`, `status` and `defaults` are
// member rows; `granted`'s entity is in `SE`, so that the admin's `apply` is answered by the shipped
// pack; their own cases ("K2 packs") are in the last describe, with a workspace where `money.packs`
// alone is on.
//
// Two workspaces on the CRM template (case 1): `granted`, with every
// key of `PART_14_KEYS` on through an override, and `bare`, with none of them (they are in no
// plan). Each has a default legal entity. The server's test helpers are imported by relative path.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { ensureDefaultEntity } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEntity, updateEntity } from '../../../server/src/money/entities.ts';
import { testApp } from '../../../server/src/testing.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  PROBABILITY,
  ROLE_NAMES,
  STAGE,
  type Workspace,
} from '../../../server/test/procedures/support.ts';

/** The feature keys of part 14 (all start off). */
const PART_14_KEYS = ['money.entities', 'money.currencies', 'money.packs'] as const;

/** A workspace of this file and the ids a valid call needs. */
interface K2Workspace extends Workspace {
  entityId: string;
}
interface Row {
  path: string;
  /** The feature key of the procedure (`core` cannot be off). */
  feature: 'core' | (typeof PART_14_KEYS)[number];
  /** A call the admin of the workspace may make (valid in `granted`). */
  input?: (ws: K2Workspace) => unknown;
}

let codes = 0;
/** An entity code no entity of the workspace has yet. */
const freshCode = () => {
  codes += 1;
  return `K2${Date.now().toString(36).toUpperCase().slice(-4)}${codes}`.slice(0, 8);
};

/** The procedures behind `customize` (design 4.3, "admin"). */
const ADMIN_ROWS: Row[] = [
  { path: 'money.entities.list', feature: 'money.entities' },
  {
    path: 'money.entities.create',
    feature: 'money.entities',
    input: () => ({ code: freshCode(), name: 'K2 entity', baseCurrency: 'EUR' }),
  },
  {
    path: 'money.entities.update',
    feature: 'money.entities',
    // The version is read again before each call (`versionOf`).
    input: (ws) => ({ id: ws.entityId, expectedVersion: -1, patch: { legalName: 'K2' } }),
  },
  {
    path: 'money.entities.setArchived',
    feature: 'money.entities',
    input: (ws) => ({ id: ws.entityId, archived: false }),
  },
  {
    path: 'money.entities.setDefault',
    feature: 'money.entities',
    input: (ws) => ({ id: ws.entityId }),
  },
  {
    path: 'money.currencies.set',
    feature: 'money.currencies',
    input: () => ({ codes: ['EUR', 'SEK'] }),
  },
  { path: 'money.rates.list', feature: 'money.currencies' },
  {
    path: 'money.rates.set',
    feature: 'money.currencies',
    input: () => ({ base: 'USD', quote: 'SEK', day: '2026-01-05', rate: '10.5' }),
  },
  {
    path: 'money.rates.remove',
    feature: 'money.currencies',
    // The rate is set again before each call (`inputOf`), so the admin's control call finds it.
    input: () => ({ base: 'EUR', quote: 'NOK', day: '2026-01-05' }),
  },
  {
    path: 'money.packs.apply',
    feature: 'money.packs',
    input: (ws) => ({ legalEntityId: ws.entityId }),
  },
];

/** The procedures every member may call (design 4.3, "member"). */
const MEMBER_ROWS: Row[] = [
  { path: 'money.context', feature: 'core' },
  { path: 'money.currencies.list', feature: 'money.currencies' },
  { path: 'money.rates.table', feature: 'money.currencies' },
  { path: 'money.packs.list', feature: 'money.packs' },
  { path: 'money.packs.status', feature: 'money.packs' },
  { path: 'money.packs.defaults', feature: 'money.packs', input: () => ({ country: 'SE' }) },
];

const app = testApp();
let granted: K2Workspace;
let bare: K2Workspace;
const seedActor = { userId: null, staffId: null, requestId: 'k2-part-14-seed' };

/** Turns the keys on for a tenant, before its first call (without `keys`: all of part 14's). */
async function grantAll(
  tenantId: string,
  keys: readonly (typeof PART_14_KEYS)[number][] = PART_14_KEYS,
): Promise<void> {
  const on = JSON.stringify(Object.fromEntries(keys.map((k) => [k, true])));
  await withConn('migrator', 'platform', async (c) => {
    for (const key of keys) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, on],
    );
  });
}

async function workspace(on: boolean, extra: ConfigObject[] = []): Promise<K2Workspace> {
  const ws = await crmWorkspace('standard', extra);
  if (on) await grantAll(ws.tenantId);
  const entity = await ensureDefaultEntity(ws.db, seedActor, { name: 'K2 company' });
  return { ...ws, entityId: entity.id };
}

/** What the entity functions need of a caller, for set-up past the API. */
const entityContext = (ws: Workspace) => ({
  db: ws.db,
  actor: seedActor,
  tenant: { id: ws.tenantId, name: 'K2 company' },
  limits: { 'money.entities': 50 },
});

beforeAll(async () => {
  [granted, bare] = await Promise.all([workspace(true), workspace(false)]);
  // The shipped registry has a pack for `SE`: without it the admin's `apply` is refused.
  await updateEntity(entityContext(granted), {
    id: granted.entityId,
    expectedVersion: await versionOf(granted),
    patch: { country: 'SE' },
  });
}, 180_000);

/** The input of a row for a workspace, with the entity's current version where one is asked. */
async function inputOf(row: Row, ws: K2Workspace): Promise<unknown> {
  const input = row.input?.(ws);
  if (row.path === 'money.rates.remove' && ws === granted) await rateFor(input);
  if (input && typeof input === 'object' && 'expectedVersion' in input) {
    return { ...input, expectedVersion: await versionOf(ws) };
  }
  return input;
}
/** Stores the manual rate of `key` in `granted` (as its admin), so a remove of it is answered. */
async function rateFor(key: unknown): Promise<void> {
  const res = await answer(
    app
      .as(granted.members.admin.session, granted.host)
      .call('money.rates.set', { ...(key as object), rate: '11' }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
}
/** The stored version of the workspace's entity, read as the migrator in its tenant. */
async function versionOf(ws: K2Workspace): Promise<number> {
  const [row] = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query('select version from tenant.legal_entities where id = $1::uuid', [
      ws.entityId,
    ]);
    await c.query('commit');
    return rows;
  });
  return Number(row?.version ?? 1);
}

const call = async (ws: K2Workspace, m: Member, row: Row) =>
  answer<{ code?: string }>(app.as(m.session, ws.host).call(row.path, await inputOf(row, ws)));

/** The members of a workspace whose roles do not hold `customize`. */
const plainMembers = (ws: K2Workspace): Member[] =>
  ROLE_NAMES.filter((r) => r !== 'admin').map((r) => ws.members[r]);

describe('part 14 K2 case 1: who may call the money procedures', () => {
  it.each(ADMIN_ROWS.map((r) => [r.path, r] as const))(
    'part 14 K2 case 1: %s by a member without customize is FORBIDDEN',
    async (_path, row) => {
      for (const m of plainMembers(granted)) {
        const res = await call(granted, m, row);
        expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(403);
        expect(res.data.code, m.role).toBe('FORBIDDEN');
      }
      // The control: the admin of the same workspace is answered.
      const own = await call(granted, granted.members.admin, row);
      expect(own.status, JSON.stringify(own.data)).toBe(200);
    },
  );

  it.each(
    [...ADMIN_ROWS, ...MEMBER_ROWS]
      .filter((r) => r.feature !== 'core')
      .map((r) => [r.path, r] as const),
  )(
    'part 14 K2 case 1: %s with its feature off is NOT_FOUND, for an admin too',
    async (_path, row) => {
      for (const m of [bare.members.admin, ...plainMembers(bare)]) {
        const res = await call(bare, m, row);
        expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(404);
        expect(res.data.code, m.role).toBe('NOT_FOUND');
      }
    },
  );

  it.each(MEMBER_ROWS.map((r) => [r.path, r] as const))(
    'part 14 K2 case 1: %s answers a plain member where its feature is on (core: on or off)',
    async (_path, row) => {
      // A `core` row is answered in both workspaces; another row in `granted` only (its feature
      // off in `bare` is the NOT_FOUND case above).
      for (const ws of row.feature === 'core' ? [granted, bare] : [granted]) {
        for (const m of plainMembers(ws)) {
          const res = await call(ws, m, row);
          expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(200);
        }
      }
    },
  );

  it('part 14 K2 case 1: money.context answers a plain member names, never a tax number or address', async () => {
    const res = await call(granted, granted.members.viewer, MEMBER_ROWS[0] as Row);
    expect(res.status).toBe(200);
    const entities = (res.data as unknown as { entities: Record<string, unknown>[] }).entities;
    expect(entities.length).toBeGreaterThan(0);
    for (const e of entities) {
      expect(Object.keys(e).sort()).toEqual(
        [
          'archived',
          'baseCurrency',
          'code',
          'fiscalYearStartMonth',
          'id',
          'isDefault',
          'name',
          'timeZone',
        ].sort(),
      );
    }
  });
});

describe('part 14 K2 case 1: records.totals with convert needs money.currencies', () => {
  const query = { typeId: DEAL, measures: [{ fn: 'count' }], convert: {} };

  it('part 14 K2 case 1: records.totals with convert without money.currencies is not_available', async () => {
    for (const m of [bare.members.admin, ...plainMembers(bare)]) {
      const res = await answer<{ code?: string; data?: { issues?: unknown } }>(
        app.as(m.session, bare.host).call('records.totals', query),
      );
      expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(422);
      expect(res.data.code, m.role).toBe('VALIDATION');
      expect(res.data.data?.issues, m.role).toEqual([{ path: 'convert', code: 'not_available' }]);
      // Without `convert` the same total is answered.
      const { convert: _, ...plain } = query;
      const ok = await answer(app.as(m.session, bare.host).call('records.totals', plain));
      expect(ok.status, m.role).toBe(200);
    }
    // The control: with the feature on, the same call is answered.
    const own = await answer(
      app.as(granted.members.viewer.session, granted.host).call('records.totals', query),
    );
    expect(own.status, JSON.stringify(own.data)).toBe(200);
  });
});

/** A role of case 2: reads the deals in stage `won` only, every field of them. */
const WON_ONLY_ROLE = '0190f300-0000-7000-8000-000000014002';
const wonOnly: ConfigObject = {
  id: WON_ONLY_ROLE,
  kind: 'role',
  key: 'x_k2_won_only',
  rev: 1,
  body: {
    name: { en: 'Won deals only' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
        },
      },
    },
  },
} as ConfigObject;

describe('part 14 K2 case 2: converted totals under hidden fields and row rules', () => {
  /** A day no reference rate run reaches: the manual rates set here are the only ones on it. */
  const DAY = '2011-03-07';
  /** The prefix of the deals of this case: a filter on it leaves out every other deal. */
  const PREFIX = `K2C2 ${Date.now().toString(36)} `;
  let ws: K2Workspace;
  /** The mover of `ws`, holding `WON_ONLY_ROLE`. */
  let rowMember: Member;

  const totals = (m: Member, query: Record<string, unknown>) =>
    answer<{
      code?: string;
      data?: unknown;
      groups?: { values: unknown[] }[];
      conversion?: { rates: Record<string, unknown>; missing: string[] };
    }>(app.as(m.session, ws.host).call('records.totals', { typeId: DEAL, ...query }));
  const mine = {
    v: 1,
    root: { op: 'startsWith', left: { field: NAME }, right: { value: PREFIX } },
  };
  const convert = { currency: 'EUR', day: DAY };
  const money = [
    { fn: 'sum', field: AMOUNT },
    { fn: 'avg', field: AMOUNT },
  ];

  beforeAll(async () => {
    ws = await workspace(true, [wonOnly]);
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [WON_ONLY_ROLE]);
    rowMember = ws.mover;
    const admin = app.as(ws.members.admin.session, ws.host);
    for (const [base, rate] of [
      ['USD', '0.5'],
      ['SEK', '0.1'],
    ]) {
      const set = await answer(
        admin.call('money.rates.set', { base, quote: 'EUR', day: DAY, rate }),
      );
      expect(set.status, JSON.stringify(set.data)).toBe(200);
    }
    for (const [stage, currency, amount] of [
      ['won', 'USD', 1000],
      ['won', 'SEK', 5000],
      ['lead', 'EUR', 700],
      ['lead', 'NOK', 300],
    ] as const) {
      const made = await answer(
        admin.call('records.create', {
          typeId: DEAL,
          values: {
            [NAME]: `${PREFIX}${currency}`,
            [STAGE]: stage,
            [AMOUNT]: { amount, currency },
          },
        }),
      );
      expect(made.status, JSON.stringify(made.data)).toBe(200);
    }
  }, 180_000);

  it('part 14 K2 case 2: a hidden money field is refused with convert exactly as without', async () => {
    const queries: Record<string, unknown>[] = [
      { filter: mine, measures: [{ fn: 'sum', field: AMOUNT }] },
      { filter: mine, measures: money },
      { filter: mine, measures: [{ fn: 'count' }], groupBy: { field: AMOUNT } },
      {
        filter: { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: AMOUNT } } } },
        measures: [{ fn: 'count' }],
      },
    ];
    for (const m of [ws.members.viewer, ws.members.limited]) {
      for (const query of queries) {
        const without = await totals(m, query);
        expect(without.status, `${m.role} ${JSON.stringify(without.data)}`).toBe(422);
        const withConvert = await totals(m, { ...query, convert });
        expect(withConvert.status, m.role).toBe(without.status);
        expect(withConvert.data, m.role).toEqual(without.data);
      }
    }
    // The control: the admin is answered the converted total.
    const own = await totals(ws.members.admin, { filter: mine, measures: money, convert });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
  });

  it('part 14 K2 case 2: conversion.rates names only currencies of measures the caller sees', async () => {
    // The amount is hidden from the viewer and from `limited`: their totals of what they see
    // name no currency at all.
    for (const m of [ws.members.viewer, ws.members.limited]) {
      const res = await totals(m, {
        filter: mine,
        measures: [{ fn: 'count' }, { fn: 'sum', field: PROBABILITY }],
        convert,
      });
      expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(200);
      expect(res.data.conversion, m.role).toEqual({
        currency: 'EUR',
        day: DAY,
        rateType: 'spot',
        rates: {},
        missing: [],
      });
      expect(res.data.groups?.[0]?.values[0], m.role).toBe(4);
    }
    // The member of the row rule sees the won deals only (USD and SEK): NOK is named nowhere.
    const rows = await totals(rowMember, { filter: mine, measures: money, convert });
    expect(rows.status, JSON.stringify(rows.data)).toBe(200);
    expect(Object.keys(rows.data.conversion?.rates ?? {}).sort()).toEqual(['SEK', 'USD']);
    expect(rows.data.conversion?.missing).toEqual([]);
    expect(JSON.stringify(rows.data)).not.toContain('NOK');
    // The admin sees all four; NOK has no rate.
    const all = await totals(ws.members.admin, { filter: mine, measures: money, convert });
    expect(Object.keys(all.data.conversion?.rates ?? {}).sort()).toEqual(['SEK', 'USD']);
    expect(all.data.conversion?.missing).toEqual(['NOK']);
  });

  it('part 14 K2 case 2: a row rule limits a converted total to the rows the caller may read', async () => {
    const rows = await totals(rowMember, {
      filter: mine,
      measures: [{ fn: 'count' }, ...money],
      convert,
    });
    expect(rows.status, JSON.stringify(rows.data)).toBe(200);
    // 10.00 USD at 0.5 and 50.00 SEK at 0.1: 5.00 + 5.00 EUR over two deals.
    expect(rows.data.groups).toEqual([
      {
        key: null,
        values: [2, [{ currency: 'EUR', amount: 1000 }], [{ currency: 'EUR', amount: 500 }]],
      },
    ]);
    // The control: the admin's total holds the lead deals too (7.00 EUR, and 3.00 NOK unconverted).
    const all = await totals(ws.members.admin, {
      filter: mine,
      measures: [{ fn: 'count' }, ...money],
      convert,
    });
    expect(all.data.groups).toEqual([
      {
        key: null,
        values: [
          4,
          [
            { currency: 'EUR', amount: 1700 },
            { currency: 'NOK', amount: 300 },
          ],
          [
            // (500 + 500 + 700) / 3 = 566.67, rounded half away from zero.
            { currency: 'EUR', amount: 567 },
            { currency: 'NOK', amount: 300 },
          ],
        ],
      },
    ]);
    // Grouped by stage, the row member has the won group only.
    const grouped = await totals(rowMember, {
      filter: mine,
      groupBy: { field: STAGE },
      measures: [{ fn: 'sum', field: AMOUNT }],
      convert,
    });
    expect(grouped.data.groups).toEqual([
      { key: 'won', values: [[{ currency: 'EUR', amount: 1000 }]] },
    ]);
  });

  it("part 14 K2 case 2: a client's moneyCounts never reaches the store", async () => {
    for (const extra of [{}, { convert }]) {
      const res = await totals(ws.members.admin, {
        filter: mine,
        measures: money,
        moneyCounts: true,
        ...extra,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      for (const value of res.data.groups?.[0]?.values ?? []) {
        for (const entry of value as Record<string, unknown>[]) {
          expect(Object.keys(entry).sort()).toEqual(['amount', 'currency']);
        }
      }
    }
  });
});

// ---------- cases 3 to 5: the field type `legalEntity` ----------

interface Rec {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Refusal {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}

/** A field of the tenant's own; a `legalEntity` field unless `body` says otherwise. */
const fieldOn = (typeId: string, id: string, key: string, body: object = {}): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: { en: key }, order: 500, type: 'legalEntity', ...body },
  }) as ConfigObject;
/** A role with these rules by record type. */
const roleWith = (id: string, key: string, rules: Record<string, object>): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;
const may = { read: { allow: true }, create: { allow: true }, update: { allow: true } };

/** Adds a live entity to a workspace, past the API: the feature `money.entities` may be off. */
async function addEntity(ws: Workspace, code: string, id: string = newId()): Promise<string> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query(
      `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency)
       values ($1::uuid, $2::uuid, $3, $3, 'EUR')`,
      [ws.tenantId, id, code],
    );
    await c.query('commit');
  });
  return id;
}
/** The members `sales` and `viewer` of `ws` with one role each, before their first call. */
async function giveRoles(ws: Workspace, sales: string, viewer: string): Promise<void> {
  await setUserRoles(ws.db, seedActor, ws.members.sales.userId, [sales]);
  await setUserRoles(ws.db, seedActor, ws.members.viewer.userId, [viewer]);
}
const callIn = <T>(ws: Workspace, m: Member, path: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const okIn = async <T>(ws: Workspace, m: Member, path: string, input: unknown): Promise<T> => {
  const res = await callIn<T>(ws, m, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
/** The deal as the admin, who sees every field and record, reads it. */
const asAdmin = (ws: Workspace, id: string, typeId = DEAL) =>
  okIn<Rec | null>(ws, ws.members.admin, 'records.get', { typeId, id });
/** How many records of a type there are, as the admin counts them. */
const countIn = async (ws: Workspace, typeId = DEAL): Promise<unknown> =>
  (
    await okIn<{ groups: { values: unknown[] }[] }>(ws, ws.members.admin, 'records.totals', {
      typeId,
      measures: [{ fn: 'count' }],
    })
  ).groups[0]?.values[0];
const expr = (root: object) => ({ v: 1, root });

describe('part 14 K2 case 3: a hidden and a read-only legalEntity field', () => {
  const ENTITY = newId();
  /** A second hidden field of the same role, of a type that filters and groups the same way. */
  const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
  const [HIDDEN_ROLE, READONLY_ROLE] = [newId(), newId()];
  let ws: K2Workspace;
  let hidden: Member;
  let readonly: Member;
  let second = '';

  beforeAll(async () => {
    // `money.entities` stays off here: the field works without it (design D14).
    ws = await workspace(false, [
      fieldOn(DEAL, ENTITY, 'x_entity'),
      roleWith(HIDDEN_ROLE, 'x_entity_hidden', {
        [DEAL]: { ...may, fields: { [ENTITY]: 'hidden', [DEAL_COMPANY]: 'hidden' } },
      }),
      roleWith(READONLY_ROLE, 'x_entity_ro', {
        [DEAL]: { ...may, fields: { [ENTITY]: 'readonly', [PROBABILITY]: 'readonly' } },
      }),
    ]);
    await grantTenantFeature(ws.tenantId, 'records.csv');
    await grantTenantFeature(ws.tenantId, 'records.history');
    await giveRoles(ws, HIDDEN_ROLE, READONLY_ROLE);
    hidden = ws.members.sales;
    readonly = ws.members.viewer;
    second = await addEntity(ws, 'SECOND');
  }, 180_000);

  const deal = (values: Record<string, unknown> = {}) =>
    okIn<Rec>(ws, ws.members.admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'K2C3', [STAGE]: 'lead', ...values },
    });

  it('part 14 K2 case 3: the feature money.entities is off in this workspace, and the field works', async () => {
    const list = await callIn<Refusal>(ws, ws.members.admin, 'money.entities.list', undefined);
    expect([list.status, list.data.code]).toEqual([404, 'NOT_FOUND']);
    expect((await deal({ [ENTITY]: second })).values[ENTITY]).toBe(second);
  });

  it('part 14 K2 case 3: a hidden field is absent from get, list, history and the CSV export', async () => {
    const { id } = await deal({ [ENTITY]: second });
    const { rows } = await okIn<{ rows: Rec[] }>(ws, hidden, 'records.list', { typeId: DEAL });
    const answers: Record<string, unknown> = {
      get: await okIn<Rec>(ws, hidden, 'records.get', { typeId: DEAL, id }),
      list: rows.filter((r) => r.id === id),
      history: await okIn(ws, hidden, 'records.history', { typeId: DEAL, id }),
      csv: await okIn(ws, hidden, 'records.exportCsv', { typeId: DEAL }),
      // The answer of a save, too.
      update: await okIn(ws, hidden, 'records.update', {
        typeId: DEAL,
        id,
        expectedVersion: 1,
        values: { [NAME]: 'K2C3 renamed' },
      }),
    };
    expect(answers.list).toHaveLength(1);
    for (const [what, data] of Object.entries(answers)) {
      const text = JSON.stringify(data);
      expect(text, `${what} holds the record`).toContain('K2C3');
      for (const secret of [ENTITY, second, 'x_entity', 'SECOND']) {
        expect(text, `${what} names ${secret}`).not.toContain(secret);
      }
    }
    // The controls: the admin's answers hold the value, and the hidden user's save left it.
    const own = await okIn<{ csv: string }>(ws, ws.members.admin, 'records.exportCsv', {
      typeId: DEAL,
    });
    expect(own.csv).toContain('x_entity');
    expect(own.csv).toContain('SECOND');
    expect((await asAdmin(ws, id))?.values[ENTITY]).toBe(second);
  });

  it('part 14 K2 case 3: a filter, a sort, a groupBy and a thenBy on a hidden field are refused as on any hidden field', async () => {
    await deal({ [ENTITY]: second });
    const count = [{ fn: 'count' }];
    const queries: [string, string, (field: string) => object][] = [
      [
        'filter eq',
        'records.list',
        (field) => ({ filter: expr({ op: 'eq', left: { field }, right: { value: second } }) }),
      ],
      [
        'filter in',
        'records.list',
        (field) => ({ filter: expr({ op: 'in', left: { field }, right: [{ value: second }] }) }),
      ],
      [
        'filter empty',
        'records.exportCsv',
        (field) => ({ filter: expr({ op: 'empty', arg: { field } }) }),
      ],
      ['sort', 'records.list', (field) => ({ sort: [{ field, dir: 'asc' }] })],
      ['groupBy', 'records.totals', (field) => ({ measures: count, groupBy: { field } })],
      [
        'thenBy',
        'records.totals',
        (field) => ({ measures: count, groupBy: { field: STAGE }, thenBy: { field } }),
      ],
      [
        'filter of a total',
        'records.totals',
        (field) => ({
          measures: count,
          filter: expr({ op: 'eq', left: { field }, right: { value: second } }),
        }),
      ],
    ];
    for (const [what, path, query] of queries) {
      const ask = (m: Member, field: string) =>
        callIn<Refusal>(ws, m, path, { typeId: DEAL, ...query(field) });
      const refused = await ask(hidden, ENTITY);
      expect(refused.status, `${what} ${JSON.stringify(refused.data)}`).toBe(422);
      expect(
        refused.data.data?.issues?.map((i) => i.code),
        what,
      ).toEqual(['unknown_field']);
      // Word for word the answer for another hidden field, and for a field that does not exist.
      expect(await ask(hidden, DEAL_COMPANY), what).toEqual(refused);
      expect(await ask(hidden, newId()), what).toEqual(refused);
      // The control: who sees the field is answered (an id has no order, so no sort).
      if (what !== 'sort') expect((await ask(readonly, ENTITY)).status, what).toBe(200);
    }
  });

  it('part 14 K2 case 3: a value sent for a read-only field is dropped as for any read-only field, and the value stays readable', async () => {
    // Values that would be refused in a field the caller may write are not even validated.
    for (const sent of [second, newId(), 'no id', 7, null]) {
      const values = { [NAME]: 'K2C3 ro', [STAGE]: 'lead', [ENTITY]: sent, [PROBABILITY]: sent };
      const made = await okIn<Rec>(ws, readonly, 'records.create', { typeId: DEAL, values });
      expect(Object.keys(made.values).sort(), String(sent)).toEqual([NAME, STAGE].sort());

      const stored = await deal({ [ENTITY]: ws.entityId, [PROBABILITY]: 30 });
      const next = await okIn<Rec>(ws, readonly, 'records.update', {
        typeId: DEAL,
        id: stored.id,
        expectedVersion: 1,
        values: { [ENTITY]: sent, [PROBABILITY]: sent },
      });
      expect(next, String(sent)).toMatchObject({
        version: 2,
        values: { [ENTITY]: ws.entityId, [PROBABILITY]: 30 },
      });
      expect((await asAdmin(ws, stored.id))?.values).toEqual(stored.values);
    }
    const { id } = await deal({ [ENTITY]: second });
    const got = await okIn<Rec>(ws, readonly, 'records.get', { typeId: DEAL, id });
    expect(got.values[ENTITY]).toBe(second);
    const { rows } = await okIn<{ rows: Rec[] }>(ws, readonly, 'records.list', {
      typeId: DEAL,
      filter: expr({ op: 'eq', left: { field: ENTITY }, right: { value: second } }),
    });
    expect(rows.find((r) => r.id === id)?.values[ENTITY]).toBe(second);
  });
});

describe('part 14 K2 case 4: a required legalEntity field the creator may not write', () => {
  /** On `deal`: `required`, without a formula. On `company`: one whose formula reads `x_picked`. */
  const [REQUIRED, PICKED, FORMULA] = [newId(), newId(), newId()];
  const [HIDDEN_ROLE, READONLY_ROLE, NAMELESS_ROLE] = [newId(), newId(), newId()];
  const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
  const locks = (mode: 'hidden' | 'readonly') => ({
    [DEAL]: { ...may, fields: { [REQUIRED]: mode } },
    [COMPANY]: { ...may, fields: { [FORMULA]: mode } },
  });
  const extra: ConfigObject[] = [
    fieldOn(DEAL, REQUIRED, 'x_billing', { required: true }),
    fieldOn(COMPANY, PICKED, 'x_picked', { type: 'user' }),
    fieldOn(COMPANY, FORMULA, 'x_issuer', {
      required: true,
      defaultValue: { formula: 'x_picked' },
    }),
    roleWith(HIDDEN_ROLE, 'x_billing_hidden', locks('hidden')),
    roleWith(READONLY_ROLE, 'x_billing_ro', locks('readonly')),
    roleWith(NAMELESS_ROLE, 'x_billing_nameless', {
      [DEAL]: { ...may, fields: { [REQUIRED]: 'hidden', [NAME]: 'readonly' } },
    }),
  ];
  let ws: K2Workspace;
  /** The same configuration in a tenant without any legal entity. */
  let none: Workspace;
  let second = '';
  const lockedMembers = (w: Workspace) =>
    [
      ['hidden', w.members.sales],
      ['readonly', w.members.viewer],
    ] as const;

  beforeAll(async () => {
    [ws, none] = await Promise.all([workspace(true, extra), crmWorkspace('standard', extra)]);
    for (const w of [ws, none]) await giveRoles(w, HIDDEN_ROLE, READONLY_ROLE);
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [NAMELESS_ROLE]);
    second = await addEntity(ws, 'SECOND');
  }, 180_000);

  const create = (
    w: Workspace,
    m: Member,
    values: Record<string, unknown>,
    typeId: string = DEAL,
  ) =>
    callIn<Rec & Refusal>(w, m, 'records.create', {
      typeId,
      values: typeId === DEAL ? { [NAME]: 'K2C4', [STAGE]: 'lead', ...values } : values,
    });

  it("part 14 K2 case 4: the record gets the default entity, whatever the creator sent, and a hidden field is not in the creator's answer", async () => {
    for (const [mode, m] of lockedMembers(ws)) {
      for (const sent of [undefined, second, newId(), 'no id', null]) {
        const what = `${mode} ${String(sent)}`;
        const made = await create(ws, m, sent === undefined ? {} : { [REQUIRED]: sent });
        expect(made.status, `${what} ${JSON.stringify(made.data)}`).toBe(200);
        if (mode === 'hidden') {
          const text = JSON.stringify(made.data);
          for (const secret of [REQUIRED, ws.entityId, second]) {
            expect(text, what).not.toContain(secret);
          }
        } else expect(made.data.values[REQUIRED], what).toBe(ws.entityId);
        expect((await asAdmin(ws, made.data.id))?.values[REQUIRED], what).toBe(ws.entityId);
      }
    }
    // The control: who may write the field chooses.
    const own = await create(ws, ws.members.admin, { [REQUIRED]: second });
    expect(own.data.values[REQUIRED]).toBe(second);
  });

  it('part 14 K2 case 4: a field whose default formula reads a sent field refuses the create, so the caller cannot choose the entity', async () => {
    const before = await countIn(ws, COMPANY);
    const refusals: unknown[] = [];
    for (const [mode, m] of lockedMembers(ws)) {
      for (const values of [
        { [PICKED]: second },
        { [PICKED]: ws.entityId },
        { [PICKED]: newId() },
        {},
      ]) {
        const res = await create(ws, m, { [COMPANY_NAME]: 'K2C4', ...values }, COMPANY);
        expect([res.status, res.data.code], `${mode} ${JSON.stringify(values)}`).toEqual([
          403,
          'FORBIDDEN',
        ]);
        expect(JSON.stringify(res.data)).not.toContain(FORMULA);
        refusals.push(res.data);
      }
    }
    // One answer for all of them: it tells nothing of the entity that was picked.
    for (const refusal of refusals) expect(refusal).toEqual(refusals[0]);
    expect(await countIn(ws, COMPANY)).toBe(before);
    // The control: for who may write the field the formula is a default as any other.
    const own = await create(
      ws,
      ws.members.admin,
      { [COMPANY_NAME]: 'K2C4', [PICKED]: second },
      COMPANY,
    );
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(own.data.values[FORMULA]).toBe(second);
  });

  it('part 14 K2 case 4: another required field locked for the creator still refuses the create', async () => {
    const before = await countIn(ws);
    for (const values of [{}, { [REQUIRED]: second }]) {
      const res = await create(ws, ws.mover, values);
      expect([res.status, res.data.code], JSON.stringify(res.data)).toEqual([403, 'FORBIDDEN']);
    }
    expect(await countIn(ws)).toBe(before);
  });

  it('part 14 K2 case 4: without a default entity the create is refused: forbidden where the field is locked, required where it is not', async () => {
    for (const [mode, m] of lockedMembers(none)) {
      // An invalid value beside it changes nothing: the refusal comes before validation.
      for (const values of [{}, { [REQUIRED]: second }, { [PROBABILITY]: 'many' }]) {
        const res = await create(none, m, values);
        expect([res.status, res.data.code], `${mode} ${JSON.stringify(res.data)}`).toEqual([
          403,
          'FORBIDDEN',
        ]);
        expect(JSON.stringify(res.data)).not.toContain(REQUIRED);
      }
    }
    const open = await create(none, none.members.admin, {});
    expect(open.status).toBe(422);
    expect(open.data.data?.issues).toEqual([{ path: REQUIRED, code: 'required' }]);
    expect(await countIn(none)).toBe(0);
  });
});

describe('part 14 K2 case 5: a row rule on a legalEntity field', () => {
  const ENTITY = newId();
  /** The entity the rule admits; its id is in the role, so it is fixed before the workspace. */
  const E1 = newId();
  const [ALL_RULED, READ_RULED] = [newId(), newId()];
  const DAY = '2011-03-07';
  const inE1 = {
    allow: true,
    when: expr({ op: 'in', left: { field: ENTITY }, right: [{ value: E1 }] }),
  };
  let ws: K2Workspace;
  /** Reads, creates and updates in E1 only; and one who reads in E1 only but writes anywhere. */
  let ruled: Member;
  let reader: Member;
  /** The default entity, which the rule does not admit. */
  let e2 = '';

  beforeAll(async () => {
    ws = await workspace(true, [
      fieldOn(DEAL, ENTITY, 'x_entity', { required: true }),
      roleWith(ALL_RULED, 'x_in_e1', { [DEAL]: { read: inE1, create: inE1, update: inE1 } }),
      roleWith(READ_RULED, 'x_reads_e1', { [DEAL]: { ...may, read: inE1 } }),
    ]);
    await giveRoles(ws, ALL_RULED, READ_RULED);
    ruled = ws.members.sales;
    reader = ws.members.viewer;
    e2 = ws.entityId;
    await addEntity(ws, 'E1', E1);
    await okIn(ws, ws.members.admin, 'money.rates.set', {
      base: 'USD',
      quote: 'EUR',
      day: DAY,
      rate: '0.5',
    });
  }, 180_000);

  const deal = (prefix: string, entity: string, amount?: [number, string]) =>
    okIn<Rec>(ws, ws.members.admin, 'records.create', {
      typeId: DEAL,
      values: {
        [NAME]: `${prefix} deal`,
        [STAGE]: 'lead',
        [ENTITY]: entity,
        ...(amount ? { [AMOUNT]: { amount: amount[0], currency: amount[1] } } : {}),
      },
    });
  const named = (prefix: string) =>
    expr({ op: 'startsWith', left: { field: NAME }, right: { value: prefix } });

  it('part 14 K2 case 5: list, get and converted totals cover the records of the admitted entity only', async () => {
    const prefix = `K2C5 ${newId()}`;
    const mine = [await deal(prefix, E1, [1000, 'USD']), await deal(prefix, E1, [300, 'EUR'])].map(
      (r) => r.id,
    );
    const other = await deal(prefix, e2, [7000, 'NOK']);
    const query = {
      typeId: DEAL,
      filter: named(prefix),
      measures: [{ fn: 'count' }, { fn: 'sum', field: AMOUNT }],
      convert: { currency: 'EUR', day: DAY },
    };
    interface Totals {
      groups: { key: unknown; values: unknown[] }[];
      conversion: { rates: Record<string, unknown>; missing: string[] };
    }
    for (const m of [ruled, reader]) {
      const { rows } = await okIn<{ rows: Rec[] }>(ws, m, 'records.list', {
        typeId: DEAL,
        filter: named(prefix),
      });
      expect(rows.map((r) => r.id).sort()).toEqual([...mine].sort());
      expect((await okIn<Rec>(ws, m, 'records.get', { typeId: DEAL, id: mine[0] })).id).toBe(
        mine[0],
      );
      // The other record is answered as one that does not exist.
      const hiddenRow = await callIn(ws, m, 'records.get', { typeId: DEAL, id: other.id });
      expect(hiddenRow).toEqual(await callIn(ws, m, 'records.get', { typeId: DEAL, id: newId() }));
      const total = await okIn<Totals>(ws, m, 'records.totals', query);
      // 10.00 USD at 0.5 and 3.00 EUR.
      expect(total.groups).toEqual([
        { key: null, values: [2, [{ currency: 'EUR', amount: 800 }]] },
      ]);
      expect(total.conversion.missing).toEqual([]);
      expect(JSON.stringify(total)).not.toContain('NOK');
      const grouped = await okIn<Totals>(ws, m, 'records.totals', {
        ...query,
        groupBy: { field: ENTITY },
      });
      expect(grouped.groups.map((g) => g.key)).toEqual([E1]);
      // A filter on the other entity finds nothing: it does not widen the rule.
      const asked = await okIn<{ rows: Rec[] }>(ws, m, 'records.list', {
        typeId: DEAL,
        filter: expr({ op: 'eq', left: { field: ENTITY }, right: { value: e2 } }),
      });
      expect(asked.rows).toEqual([]);
    }
    // The control: the admin's total covers both entities.
    const all = await okIn<Totals>(ws, ws.members.admin, 'records.totals', query);
    expect(all.groups[0]?.values[0]).toBe(3);
    expect(all.conversion.missing).toEqual(['NOK']);
  });

  it('part 14 K2 case 5: a create that would put the record in another entity is refused, the default fill included', async () => {
    const before = await countIn(ws);
    const create = (m: Member, values: Record<string, unknown>) =>
      callIn<Rec & Refusal>(ws, m, 'records.create', {
        typeId: DEAL,
        values: { [NAME]: 'K2C5 create', [STAGE]: 'lead', ...values },
      });
    // Sent, or filled by the store with the default entity (permissions.md §4.2: the new row).
    for (const values of [{ [ENTITY]: e2 }, {}]) {
      const res = await create(ruled, values);
      expect([res.status, res.data.code], JSON.stringify(res.data)).toEqual([403, 'FORBIDDEN']);
    }
    expect(await countIn(ws)).toBe(before);
    const own = await create(ruled, { [ENTITY]: E1 });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    // The read rule does not limit `create`: the row is answered and cannot be read back.
    const away = await create(reader, { [ENTITY]: e2 });
    expect(away.status, JSON.stringify(away.data)).toBe(200);
    expect(await okIn(ws, reader, 'records.get', { typeId: DEAL, id: away.data.id })).toBeNull();
    expect((await asAdmin(ws, away.data.id))?.values[ENTITY]).toBe(e2);
  });

  it('part 14 K2 case 5: an update cannot move a record out of the admitted entity, and a record outside does not exist', async () => {
    const update = (m: Member, id: string, values: Record<string, unknown>) =>
      callIn<Rec & Refusal>(ws, m, 'records.update', {
        typeId: DEAL,
        id,
        expectedVersion: 1,
        values,
      });
    const inside = await deal('K2C5 update', E1);
    const outside = await deal('K2C5 update', e2);
    const moved = await update(ruled, inside.id, { [ENTITY]: e2 });
    expect([moved.status, moved.data.code], JSON.stringify(moved.data)).toEqual([403, 'FORBIDDEN']);
    // Nor can one bring a record in that one may not read.
    for (const m of [ruled, reader]) {
      const brought = await update(m, outside.id, { [ENTITY]: E1 });
      expect([brought.status, brought.data.code]).toEqual([404, 'NOT_FOUND']);
      expect(brought).toEqual(await update(m, newId(), { [ENTITY]: E1 }));
    }
    for (const row of [inside, outside]) {
      expect(await asAdmin(ws, row.id)).toEqual(row);
    }
    // permissions.md §4.5: a move out of what one reads is answered once by one's own update.
    const left = await update(reader, inside.id, { [ENTITY]: e2 });
    expect(left.status, JSON.stringify(left.data)).toBe(200);
    expect(left.data.values[ENTITY]).toBe(e2);
    expect(await okIn(ws, reader, 'records.get', { typeId: DEAL, id: inside.id })).toBeNull();
  });
});

/** A role of the `K2 packs` cases: the grant `customize` and nothing else. */
const CUSTOMIZE_ONLY_ROLE = '0190f300-0000-7000-8000-000000014004';
const customizeOnly: ConfigObject = {
  id: CUSTOMIZE_ONLY_ROLE,
  kind: 'role',
  key: 'x_k2_customize_only',
  rev: 1,
  body: { name: { en: 'Customize only' }, grants: { customize: true }, rules: {} },
} as ConfigObject;

describe('part 14 K2 packs: who may reach the country packs of a workspace', () => {
  /** `money.packs` on, every other key of part 14 off. */
  let ws: K2Workspace;

  beforeAll(async () => {
    ws = await workspace(false, [customizeOnly]);
    await grantAll(ws.tenantId, ['money.packs']);
  }, 180_000);

  /** A new entity of `SE` in `ws` with no pack applied; answers its id. */
  const swedish = async () =>
    (
      await createEntity(entityContext(ws), {
        code: freshCode(),
        name: 'K2 packs',
        baseCurrency: 'SEK',
        country: 'SE',
      })
    ).id;

  /** Everything an apply writes in `ws`, read as the migrator in its tenant. */
  const written = () =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const [row] = await c.query(
        `select (select coalesce(json_agg(p order by legal_entity_id), '[]')
                   from tenant.country_pack_entities p) as rows,
                (select count(*) from tenant.audit_log)::int as audit,
                (select count(*) from tenant.outbox)::int as events,
                (select count(*) from tenant.rt_ledger_account)::int as accounts`,
      );
      await c.query('commit');
      return row as {
        rows: Record<string, unknown>[];
        audit: number;
        events: number;
        accounts: number;
      };
    });
  /** The topics of the `n` newest events of the workspace, by name. */
  const newestTopics = (n: number) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query<{ topic: string }>(
        'select topic from tenant.outbox order by id desc limit $1',
        [n],
      );
      await c.query('commit');
      return rows.map((row) => row.topic).sort();
    });
  const rowOf = async (id: string) => (await written()).rows.find((r) => r.legal_entity_id === id);

  const send = (who: Member, path: string, input?: unknown) =>
    answer<{ code?: string }>(app.as(who.session, ws.host).call(path, input));
  /** The four procedures with a call of each that the admin of `ws` may make for `id`. */
  const four = (id: string): [string, unknown][] => [
    ['money.packs.list', undefined],
    ['money.packs.status', { legalEntityId: id }],
    ['money.packs.defaults', { country: 'SE' }],
    ['money.packs.apply', { legalEntityId: id }],
  ];

  it('part 14 K2 packs: a member refused on apply leaves no row, no audit row and no event', async () => {
    const id = await swedish();
    const before = await written();
    for (const m of plainMembers(ws)) {
      const res = await send(m, 'money.packs.apply', { legalEntityId: id });
      expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(403);
      expect(res.data.code, m.role).toBe('FORBIDDEN');
    }
    expect(await rowOf(id)).toBeUndefined();
    expect(await written()).toEqual(before);
    // The control: the same call by the admin writes one row, one audit row and the events of the
    // apply, of the tax applier (T15K) and of the chart's (T18L): one per account and one for the
    // ledger settings; so the reading sees them.
    const own = await send(ws.members.admin, 'money.packs.apply', { legalEntityId: id });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    const after = await written();
    expect(after.rows).toHaveLength(before.rows.length + 1);
    const accounts = after.accounts - before.accounts;
    expect(accounts).toBeGreaterThan(0);
    const events = [
      'finance.tax.changed',
      'ledger.settings.changed',
      'money.pack.applied',
      ...Array.from({ length: accounts }, () => 'record.created'),
    ];
    expect([after.audit, after.events]).toEqual([before.audit + 1, before.events + events.length]);
    expect(await newestTopics(events.length)).toEqual(events);
  });

  it('part 14 K2 packs: a member whose role holds customize and nothing else may apply', async () => {
    const id = await swedish();
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [CUSTOMIZE_ONLY_ROLE]);
    const res = await send(ws.mover, 'money.packs.apply', { legalEntityId: id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await rowOf(id)).toMatchObject({ pack_id: 'se', applied_by: ws.mover.userId });
  });

  it('part 14 K2 packs: with money.packs on and money.entities off the four procedures answer', async () => {
    const id = await swedish();
    const off = await send(ws.members.admin, 'money.entities.list');
    expect(off.status, JSON.stringify(off.data)).toBe(404);
    for (const [path, input] of four(id)) {
      const res = await send(ws.members.admin, path, input);
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
    }
    expect(await rowOf(id)).toMatchObject({ pack_id: 'se' });
  });

  it("part 14 K2 packs: another workspace's admin on this host reaches none of the four", async () => {
    const id = await swedish();
    // An admin who may make all four calls in the workspace of their own.
    const outsider = granted.members.admin;
    const own = await answer(
      app.as(outsider.session, granted.host).call('money.packs.status', undefined),
    );
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    const before = await written();
    for (const [path, input] of four(id)) {
      const res = await send(outsider, path, input);
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(401);
      expect(res.data.code, path).toBe('UNAUTHENTICATED');
      expect(JSON.stringify(res.data), path).not.toContain(id);
    }
    expect(await written()).toEqual(before);
  });
});
