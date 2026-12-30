// The reach of the role `warehouse` of the CRM template (T16CS15) through the API: every place a
// person reads stock without a new screen shows a member what is in their warehouse alone, and no
// cost, by value or by asking for it: `records.get`, `list`, `totals`, `history`, `search` and
// `exportCsv`, `changes.since`, `device.open`, `inventory.moves.preview` and `audit.list`. The
// rules themselves are tested in `crm-template.test.ts`; `admin` is the control that the costs are
// there to leak. One workspace, made once.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { waitForHorizonPast } from '@erp/db/testing';
import { createRoleCache, setMembership, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { insertSql, inTenant } from '../../db/test/contract/support.ts';
import { stockRow } from '../../db/test/documents/stock-support.ts';
import type { MovePreview } from '../src/inventory/preview.ts';
import { testApp } from '../src/testing.ts';
import {
  addBalance,
  addDraft,
  addProduct,
  DAY,
  type Draft,
  type InventoryWorkspace,
  inventoryWorkspace,
  plantPosted,
} from './inventory/support.ts';
import { overrideFeatures } from './permissions/support.ts';
import { answer, type Member, objectOf } from './procedures/support.ts';

const WAREHOUSE = objectOf('role', 'warehouse').id;
/** A role of the company that opens the audit log and gives no right to a record. */
const AUDITOR = '0190f300-0000-7000-8000-000000002015';
const auditor = {
  id: AUDITOR,
  kind: 'role',
  key: 'x_auditor',
  rev: 1,
  body: { name: { en: 'Auditor' }, grants: { manageMembers: true }, rules: {} },
} as unknown as ConfigObject;

/** Every cost planted is this amount or these three pieces of it, as minor units or printed. */
const COST = 9_123_457;
const VALUE = 3 * COST;
const COST_TEXTS = [COST, VALUE].flatMap((n) => [String(n), (n / 100).toFixed(2)]);
const leaks = (data: unknown) => COST_TEXTS.filter((t) => JSON.stringify(data).includes(t));

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
type Place = 'north' | 'south';
const TYPES = ['move', 'line', 'entry', 'balance', 'reorder'] as const;
type TypeName = (typeof TYPES)[number];

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let w: InventoryWorkspace;
/** The member with the role `warehouse` alone, in the unit `north`. */
let keeper: Member;
let priced = '';
const draft = {} as Record<Place, Draft>;
/** One record of each type in each warehouse; the move is posted, the line is its line. */
const at = {} as Record<Place, Record<TypeName, string>>;

const call = <T>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, w.ws.host).call(path, input));
async function ok<T>(m: Member, path: string, input?: unknown): Promise<T> {
  const res = await call<T>(m, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
const costsOf = (name: TypeName | 'product') =>
  w.types[name].fields.filter((f) => f.tags?.includes('financial'));

beforeAll(async () => {
  w = await inventoryWorkspace([auditor]);
  await overrideFeatures(w.ws.tenantId, {
    'inventory.core': true,
    'org.units': true,
    'money.entities': true,
    'records.history': true,
    'records.csv': true,
    'records.search': true,
    'changes.feed': true,
    'device.copy': true,
    'audit.log': true,
  });
  keeper = w.ws.mover;
  await setUserRoles(w.ws.db, w.actor, keeper.userId, [WAREHOUSE]);
  await setMembership(w.ws.db, w.actor, keeper.userId, [
    { orgUnitId: w.north, includeBelow: true },
  ]);
  priced = await addProduct(w, { name: 'Zirconstock bolt', standardCost: COST });
  for (const place of ['north', 'south'] as const) {
    const warehouse_id = w[place];
    const line = { product_id: priced, quantity: '3', note: `Zirconstock ${place}` };
    const cost = { unit_cost: COST, unit_cost_currency: 'EUR' };
    draft[place] = await addDraft(w, { warehouse_id }, [line]);
    const posted = await addDraft(w, { warehouse_id }, [{ ...line, ...cost }]);
    await plantPosted(w, posted, { lines: [{ delta: '3', value: VALUE }], total: VALUE });
    await addBalance(
      w,
      { warehouse: warehouse_id, product: priced, entity: w.main },
      { onHand: '3', value: VALUE, rate: COST },
    );
    const entry = stockRow('rt_stock_entry', w.ws.tenantId, {
      type_id: w.types.entry.id,
      legal_entity_id: w.main.id,
      warehouse_id,
      product_id: priced,
      move_id: posted.id,
      line_id: posted.lines[0],
      entry_date: DAY,
      value: VALUE,
      value_after: VALUE,
    });
    const { text, params } = insertSql('rt_stock_entry', entry);
    await inTenant('admin', 'tenant', w.ws.tenantId, (c) => c.query(text, params), true);
    const { reorder, balance } = w.f;
    const rule = await ok<Row>(w.ws.members.admin, 'records.create', {
      typeId: w.types.reorder.id,
      values: {
        [reorder.warehouse_id]: warehouse_id,
        [reorder.product_id]: priced,
        [reorder.min_quantity]: 1,
      },
    });
    const balances = await ok<{ rows: Row[] }>(w.ws.members.admin, 'records.list', {
      typeId: w.types.balance.id,
    });
    const held = balances.rows.find((r) => r.values[balance.warehouse_id] === warehouse_id);
    at[place] = {
      move: posted.id,
      line: posted.lines[0] as string,
      entry: String(entry.id),
      balance: held?.id ?? '',
      reorder: rule.id,
    };
    // The cost of the draft comes in by the API, so history, feed and audit log know of it.
    await ok(w.ws.members.admin, 'records.update', {
      typeId: w.types.line.id,
      id: draft[place].lines[0],
      expectedVersion: 1,
      values: { [w.f.line.unit_cost]: { amount: COST, currency: 'EUR' } },
    });
  }
}, 180_000);

describe('the role warehouse through the API', () => {
  it('get, list, totals and the export show its warehouse alone, without a cost', async () => {
    const { admin } = w.ws.members;
    for (const name of TYPES) {
      const typeId = w.types[name].id;
      const costs = costsOf(name);
      const all = await ok(admin, 'records.list', { typeId });
      if (costs.length > 0) expect(leaks(all).length, `${name} control`).toBeGreaterThan(0);

      const own = await ok<Row>(keeper, 'records.get', { typeId, id: at.north[name] });
      const { rows } = await ok<{ rows: Row[] }>(keeper, 'records.list', { typeId });
      const csv = await ok<{ csv: string; rows: number }>(keeper, 'records.exportCsv', { typeId });
      const count = await ok<{ groups: { values: number[] }[] }>(keeper, 'records.totals', {
        typeId,
        measures: [{ fn: 'count' }],
      });
      const mine = [
        at.north[name],
        ...(name === 'move' ? [draft.north.id] : name === 'line' ? draft.north.lines : []),
      ];
      expect(rows.map((r) => r.id).sort(), name).toEqual(mine.sort());
      expect([csv.rows, count.groups[0]?.values[0]], name).toEqual([mine.length, mine.length]);
      expect(leaks([own, rows, csv]), name).toEqual([]);
      for (const cost of costs) {
        for (const row of [own, ...rows]) expect(row.values, cost.key).not.toHaveProperty(cost.id);
        expect(csv.csv.split('\r\n')[0]?.split(','), cost.key).not.toContain(cost.key);
        // Nor may a cost be asked for: by its sum, by the order or by a condition.
        for (const [path, input] of [
          ['records.totals', { measures: [{ fn: 'sum', field: cost.id }] }],
          ['records.totals', { groupBy: { field: cost.id }, measures: [{ fn: 'count' }] }],
          ['records.list', { sort: [{ field: cost.id, dir: 'desc' }] }],
          ['records.list', { filter: { v: 1, root: { op: 'empty', arg: { field: cost.id } } } }],
        ] as const) {
          const res = await call(keeper, path, { typeId, ...input });
          expect(res.status, `${path} ${name}.${cost.key}`).toBe(422);
        }
      }
      const outside = await call(keeper, 'records.get', { typeId, id: at.south[name] });
      const none = await call(keeper, 'records.get', { typeId, id: newId() });
      expect(outside, name).toEqual(none);
    }
    const product = await ok<Row>(keeper, 'records.get', {
      typeId: w.types.product.id,
      id: priced,
    });
    expect(leaks(product)).toEqual([]);
  });

  it('history, search, the feed and the audit log tell no cost and nothing of another warehouse', async () => {
    const { admin } = w.ws.members;
    const typeId = w.types.line.id;
    const [mine, theirs] = [draft.north.lines[0] as string, draft.south.lines[0] as string];
    const history = (m: Member, id: string) => call(m, 'records.history', { typeId, id });
    expect(leaks(await history(admin, mine)).length).toBeGreaterThan(0);
    const own = await history(keeper, mine);
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(leaks(own)).toEqual([]);
    expect(await history(keeper, theirs)).toEqual(await history(keeper, newId()));

    const found = await ok<{ rows: Row[] }>(keeper, 'records.search', { query: 'zirconstock' });
    const foundIds = found.rows.map((r) => r.id);
    expect(foundIds).not.toContain(theirs);
    expect(foundIds).not.toContain(at.south.line);
    expect(leaks(found)).toEqual([]);
    const byCost = await ok<{ rows: Row[] }>(keeper, 'records.search', { query: String(COST) });
    expect(byCost.rows).toEqual([]);

    const { cursor } = await ok<{ cursor: string }>(keeper, 'changes.since', { cursor: null });
    for (const id of [mine, theirs]) {
      const { version } = await ok<Row>(admin, 'records.get', { typeId, id });
      await ok(admin, 'records.update', {
        typeId,
        id,
        expectedVersion: version,
        values: { [w.f.line.unit_cost]: { amount: VALUE, currency: 'EUR' } },
      });
    }
    // The feed names a commit once no older transaction runs in the whole database, another test
    // file's too: before that it would tell nothing, of the other warehouse neither.
    const [now] = await inTenant('admin', 'tenant', w.ws.tenantId, (c) =>
      c.query<{ txid: string }>('select pg_current_xact_id()::text as txid'),
    );
    await waitForHorizonPast('main', BigInt(now?.txid ?? ''), 10_000);
    const news = JSON.stringify(await ok(keeper, 'changes.since', { cursor }));
    expect(news).toContain(mine);
    expect(news).not.toContain(theirs);
    expect(leaks(news)).toEqual([]);

    await setUserRoles(w.ws.db, w.actor, keeper.userId, [WAREHOUSE, AUDITOR]);
    try {
      type Log = { items: { objectId: string; detail: { changes?: Record<string, unknown> } }[] };
      const log = (m: Member) => ok<Log>(m, 'audit.list', { limit: 100 });
      expect(leaks(await log(admin)).length).toBeGreaterThan(0);
      const { items } = await log(keeper);
      const of = (id: string) => items.filter((i) => i.objectId === id);
      expect(of(mine).length).toBeGreaterThan(0);
      expect(of(theirs).length).toBeGreaterThan(0);
      for (const item of of(theirs)) expect(item.detail).toEqual({});
      expect(leaks(items)).toEqual([]);
    } finally {
      await setUserRoles(w.ws.db, w.actor, keeper.userId, [WAREHOUSE]);
    }
  }, 15_000);

  it('the device copy and the preview of a move tell quantities of its warehouse and no cost', async () => {
    const opened = await ok<{ types: { typeId: string }[] }>(keeper, 'device.open', {
      storeId: null,
      index: null,
    });
    expect(opened.types.map((t) => t.typeId).sort()).toEqual(
      [w.types.product.id, ...TYPES.map((name) => w.types[name].id)].sort(),
    );
    expect(leaks(opened)).toEqual([]);

    const preview = (id: string) => call<MovePreview>(keeper, 'inventory.moves.preview', { id });
    const issue = (warehouse_id: string, over: Record<string, string> = {}) =>
      addDraft(w, { kind: 'issue', warehouse_id, ...over }, [
        { product_id: priced, quantity: '2' },
        // Nothing was ever booked of these goods: the member may know that of their own warehouse.
        { product_id: w.goods, quantity: '1' },
      ]);
    const mine = await issue(w.north);
    const transfer = await issue(w.north, { kind: 'transfer', to_warehouse_id: w.south });
    for (const { id, lines } of [mine, transfer]) {
      const { status, data } = await preview(id);
      expect(status, JSON.stringify(data)).toBe(200);
      expect(data).toEqual({
        lines: [
          { id: lines[0], delta: '-2', onHand: '3', after: '1', value: null, issue: null },
          {
            ...{ id: lines[1], delta: '0', onHand: '0', after: null, value: null },
            issue: 'insufficient_stock',
          },
        ],
        totalValue: null,
        issues: [{ path: `lines.${lines[1]}.quantity`, code: 'insufficient_stock' }],
      });
    }
    const stored = await preview(at.north.move);
    expect(stored.status).toBe(200);
    expect(leaks(stored)).toEqual([]);
    const entering = await issue(w.south, { kind: 'transfer', to_warehouse_id: w.north });
    const none = await preview(newId());
    expect(none.status).toBe(404);
    for (const id of [entering.id, at.south.move, draft.south.id]) {
      expect(await preview(id)).toEqual(none);
    }
  });
});
