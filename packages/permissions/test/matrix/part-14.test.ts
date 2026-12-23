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
// case 1's describe. The rows of `money.packs.*` (design P11, step T14KS04) are in the same tables:
// `apply` is an admin row, `list`, `status` and `defaults` are member rows; `granted`'s entity is
// in `SE`, so that the admin's `apply` is answered by the shipped pack; their own cases ("K2
// packs") are in the last describe, with a workspace where `money.packs` alone is on. Two workspaces on the CRM template: `granted`, with every
// key of `PART_14_KEYS` on through an override, and `bare`, with none of them (they are in no
// plan). Each has a default legal entity. The server's test helpers are imported by relative path.
import type { ConfigObject } from '@erp/config';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { ensureDefaultEntity } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEntity, updateEntity } from '../../../server/src/money/entities.ts';
import { testApp } from '../../../server/src/testing.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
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
                (select count(*) from tenant.outbox)::int as events`,
      );
      await c.query('commit');
      return row as { rows: Record<string, unknown>[]; audit: number; events: number };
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
    // The control: the same call by the admin writes one row, one audit row and two events (the
    // apply's own and that of the tax applier, T15K), so the reading sees them.
    const own = await send(ws.members.admin, 'money.packs.apply', { legalEntityId: id });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    const after = await written();
    expect(after.rows).toHaveLength(before.rows.length + 1);
    expect([after.audit, after.events]).toEqual([before.audit + 1, before.events + 2]);
    expect(await newestTopics(2)).toEqual(['finance.tax.changed', 'money.pack.applied']);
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
