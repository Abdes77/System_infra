// The whole of purchase orders and goods receipts as one walk (step T17OS17; docs/design/part-17.md
// 4.2 and 4.3): a supplier, a draft that is priced, a closed month, an order placed, received in two
// receipts, one of them reversed, and closed; beside it an order that is cancelled and one of a
// company whose fiscal year starts in July. On the shipped CRM template, through the procedures a
// client calls and the jobs they start. The database is read by nobody but the helpers that check
// the counters (KP3) and list the events. Single rules are in the other files of this folder.
//
// The amounts are worked out by hand, in öre: 10 x 60.00 = 600.00; 2.5 x 333.33 = 833.325, away
// from zero 833.33; 3 x 19.99 less 10 % = 53.973, 53.97; together 1,487.30.
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { ensureDefaultEntity } from '@erp/records/entities';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  objectOf,
  type Workspace,
} from '../procedures/support.ts';
import { expectConsistentOrders, expectEventPerVersion, orderEvents } from './support.ts';

const TYPES = {
  order: objectOf('record_type', 'purchase_order').id,
  orderLine: objectOf('record_type', 'purchase_order_line').id,
  receipt: objectOf('record_type', 'purchase_receipt').id,
  receiptLine: objectOf('record_type', 'purchase_receipt_line').id,
  company: objectOf('record_type', 'company').id,
  product: objectOf('record_type', 'product').id,
};
type TypeName = keyof typeof TYPES;
const PURCHASING = ['order', 'orderLine', 'receipt', 'receiptLine'] as const;
type Purchasing = (typeof PURCHASING)[number];
/** What a viewer does not see. */
const MONEY: Record<Purchasing, string[]> = {
  order: ['net_total'],
  orderLine: ['unit_price', 'net_amount', 'received_value_base', 'grni_cleared_base'],
  receipt: [],
  receiptLine: ['stock_value'],
};

type Values = Record<string, unknown>;
interface Row {
  id: string;
  version: number;
  values: Values;
}
interface Issue {
  path: string;
  code: string;
  available?: string;
}
interface Entry {
  version: number;
  action: string;
  actor: { userId: string | null; staff: boolean; system: boolean };
  changes: Record<string, [unknown, unknown]>;
}

const DAY = '2026-06-15';
const seedActor = { userId: null, staffId: null, requestId: 'test.purchasing.flow' };
const SEK = (amount: number) => ({ amount, currency: 'SEK' });
const fieldId = (type: TypeName, key: string): string => objectOf('field', key, TYPES[type]).id;
const valuesOf = (type: TypeName, values: Values): Values =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [fieldId(type, key), value]));
/** The value of a field by its key, null for none. */
const cell = (type: TypeName, row: Row, key: string): unknown =>
  row.values[fieldId(type, key)] ?? null;
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);

const invalid = (path: string, code: string) => [422, 'VALIDATION', [{ path, code }]];
const FORBIDDEN = [403, 'FORBIDDEN'];

/** The calls of one member, from a browser of their own: no two share a client or its caches. */
function clientOf(ws: Workspace, member: Member) {
  const client = testApp().as(member.session, ws.host);
  const call = <T>(path: string, input?: unknown) => answer<T>(client.call(path, input));
  /** The answer of a call that must be a 200. */
  async function ok<T>(path: string, input?: unknown): Promise<T> {
    const res = await call<T>(path, input);
    expect(res.status, `${member.role} ${path} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  }
  /** The refusal of a call: its status, its code, and its issues or its reason. */
  async function no(path: string, input?: unknown): Promise<unknown[]> {
    const { status, data } = await call<{
      code: string;
      data?: { issues?: Issue[]; reason?: string };
    }>(path, input);
    const { issues, reason } = data.data ?? {};
    const told = issues?.map(({ path: at, code, available }) =>
      available === undefined ? { path: at, code } : { path: at, code, available },
    );
    return [status, data.code, ...(told ? [told] : []), ...(reason ? [reason] : [])];
  }
  const get = (type: TypeName, id: string) => ok<Row>('records.get', { typeId: TYPES[type], id });
  const list = async (type: TypeName) =>
    (await ok<{ rows: Row[] }>('records.list', { typeId: TYPES[type] })).rows.sort(byId);
  /** What a save of the record as it stands asks. */
  const saving = async (type: TypeName, id: string, values: Values) => ({
    typeId: TYPES[type],
    id,
    expectedVersion: (await get(type, id)).version,
    values: valuesOf(type, values),
  });
  /** What a command on a document sends: the version just read, as a screen does. */
  const naming = async (type: 'order' | 'receipt', id: string) => ({
    id,
    commandId: newId(),
    expectedVersion: (await get(type, id)).version,
  });
  /** The lines of a receipt as a screen shows them. */
  const shownLines = async (id: string) =>
    (await list('receiptLine'))
      .filter((row) => cell('receiptLine', row, 'receipt') === id)
      .map((row) => ({
        id: row.id,
        orderLineId: cell('receiptLine', row, 'order_line'),
        quantity: String(cell('receiptLine', row, 'quantity')),
      }));
  return {
    ok,
    no,
    get,
    list,
    saving,
    naming,
    shownLines,
    make: async (type: TypeName, values: Values) =>
      (
        await ok<Row>('records.create', {
          typeId: TYPES[type],
          values: valuesOf(type, values),
        })
      ).id,
    change: async (type: TypeName, id: string, values: Values) =>
      ok<Row>('records.update', await saving(type, id, values)),
    /** Places with the total that `orders.calculate` just showed. */
    place: async (id: string) => {
      const { netTotal, issues } = await ok<{ netTotal: unknown; issues: Issue[] }>(
        'purchasing.orders.calculate',
        { id },
      );
      expect(issues).toEqual([]);
      return ok<Row>('purchasing.orders.place', {
        ...(await naming('order', id)),
        expectedTotal: netTotal,
      });
    },
    receive: async (orderId: string) =>
      (await ok<{ id: string }>('purchasing.receipts.fromOrder', { orderId, commandId: newId() }))
        .id,
    /** What a posting with the lines just shown sends. */
    posting: async (id: string) => ({
      ...(await naming('receipt', id)),
      expectedLines: await shownLines(id),
    }),
  };
}
type Client = ReturnType<typeof clientOf>;

let ws: Workspace;
let tenantId = '';
let first = '';

beforeAll(async () => {
  ws = await crmWorkspace();
  tenantId = ws.tenantId;
  ({ id: first } = await ensureDefaultEntity(ws.db, seedActor, { name: 'Nordic AB' }));
  await overrideFeatures(tenantId, {
    'purchasing.orders': true,
    'money.entities': true,
    'finance.periods': true,
    'audit.log': true,
    'records.history': true,
  });
}, 180_000);
beforeEach(() => {
  // As an operator sets it: nobody asks the real VIES, whatever the shell has set.
  vi.stubEnv('VIES_SOURCE', 'fixture');
  resetJobs();
  registerServerJobs();
});
afterEach(async () => {
  await expectConsistentOrders(tenantId);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  resetJobs();
  await closeJobsHarness();
  await purgeTenant(tenantId);
}, 60_000);

/** What a run may end with: `skipped` is a job whose feature is off, `again` one that goes on. */
const WELL = ['done', 'skipped', 'again'];
/**
 * Runs the jobs of the workspace, those of every part; none may fail. Called after each few saves:
 * one run takes one job of a workspace at a time, 200 at most (finding T17O-F5).
 */
async function drain() {
  const ran = await runJobsUntilIdle({ tenantIds: [tenantId] });
  expect(ran.filter(({ outcome }) => !WELL.includes(outcome))).toEqual([]);
  return ran;
}
/** The same after saves of orders or receipts: purchasing's jobs ran, and are done. */
async function settle(): Promise<void> {
  const ran = await drain();
  const own = ran.filter(({ job }) => job.startsWith('purchasing.'));
  expect(own.length).toBeGreaterThan(0);
  expect(own.filter(({ outcome }) => outcome !== 'done')).toEqual([]);
}

/** Every row of the four types a person sees. */
type Seen = Record<Purchasing, Row[]>;
async function seenBy(who: Client): Promise<Seen> {
  const entries: [Purchasing, Row[]][] = [];
  for (const type of PURCHASING) entries.push([type, await who.list(type)]);
  return Object.fromEntries(entries) as Seen;
}

/** The rows without the values a viewer has no right to. */
const withoutMoney = (seen: Seen): Seen =>
  Object.fromEntries(
    PURCHASING.map((type) => {
      const hidden = new Set(MONEY[type].map((key) => fieldId(type, key)));
      const rows = seen[type].map(({ values, ...row }) => ({
        ...row,
        values: Object.fromEntries(Object.entries(values).filter(([id]) => !hidden.has(id))),
      }));
      return [type, rows];
    }),
  ) as Seen;

/**
 * The sum of a number or of amounts in kronor over rows, as `records.totals` gives it: where no row
 * has a value, 0 for a number and no amount for money (docs/contracts/records.md §6.7).
 */
function sumOf(type: Purchasing, rows: Row[], key: string): unknown {
  const found = rows.map((row) => cell(type, row, key)).filter((value) => value !== null);
  if (SUMS[type].plain.includes(key)) return (found as number[]).reduce((sum, n) => sum + n, 0);
  if (found.length === 0) return [];
  return [SEK((found as { amount: number }[]).reduce((sum, { amount }) => sum + amount, 0))];
}

/** What the totals of a type are asked for, by the kind of its values. */
const SUMS: Record<Purchasing, { plain: string[]; money: string[] }> = {
  order: { plain: [], money: ['net_total'] },
  orderLine: { plain: ['received_quantity', 'cancelled_quantity'], money: ['net_amount'] },
  receipt: { plain: [], money: [] },
  receiptLine: { plain: ['quantity'], money: [] },
};
async function expectTotals(who: Client, seen: Seen, seesMoney: boolean): Promise<void> {
  const ask = (type: Purchasing, keys: string[]) => ({
    typeId: TYPES[type],
    measures: [{ fn: 'count' }, ...keys.map((key) => ({ fn: 'sum', field: fieldId(type, key) }))],
    fresh: true,
  });
  for (const type of PURCHASING) {
    const { plain, money } = SUMS[type];
    const keys = seesMoney ? [...plain, ...money] : plain;
    const { groups } = await who.ok<{ groups: { values: unknown[] }[] }>(
      'records.totals',
      ask(type, keys),
    );
    expect(groups[0]?.values, type).toEqual([
      seen[type].length,
      ...keys.map((key) => sumOf(type, seen[type], key)),
    ]);
    if (seesMoney) continue;
    for (const key of money) {
      expect((await who.no('records.totals', ask(type, [key]))).slice(0, 2), key).toEqual([
        422,
        'VALIDATION',
      ]);
    }
  }
}

/** The history of a record, the oldest first. */
async function historyOf(who: Client, type: Purchasing, id: string): Promise<Entry[]> {
  const { entries, nextCursor } = await who.ok<{ entries: Entry[]; nextCursor?: string }>(
    'records.history',
    { typeId: TYPES[type], id, limit: 100 },
  );
  expect(nextCursor).toBeUndefined();
  return entries.sort((a, b) => a.version - b.version);
}

describe('purchasing, from a supplier to a closed and a cancelled order', () => {
  it('walks through every stage with what a client can call', async () => {
    // ---------- 1. The set-up: two companies, two products, three roles ----------
    const admin = clientOf(ws, ws.members.admin);
    const { entities } = await admin.ok<{ entities: { id: string; version: number }[] }>(
      'money.entities.list',
    );
    await admin.ok('money.entities.update', {
      id: first,
      expectedVersion: entities.find(({ id }) => id === first)?.version,
      patch: { country: 'SE', baseCurrency: 'SEK' },
    });
    const { id: july } = await admin.ok<{ id: string }>('money.entities.create', {
      code: 'SE2',
      name: 'Sommar AB',
      baseCurrency: 'SEK',
      country: 'SE',
      fiscalYearStartMonth: 7,
    });
    const roleOf = (member: Member, roleId: string) =>
      admin.ok('members.setRoles', { userId: member.userId, roleIds: [roleId] });
    await roleOf(ws.members.limited, objectOf('role', 'purchasing').id);
    await roleOf(ws.mover, objectOf('role', 'finance').id);
    const buyerId = ws.members.limited.userId;
    const buyer = clientOf(ws, ws.members.limited);
    const finance = clientOf(ws, ws.mover);
    const viewer = clientOf(ws, ws.members.viewer);

    // Who buys keeps the suppliers and no other company: one that is a customer becomes a supplier
    // by who keeps the customers.
    const known = await admin.make('company', { name: 'Hamnhandel AB', country: 'SE' });
    const marking = { is_supplier: true, supplier_currency: 'SEK' };
    expect(await buyer.no('records.update', await buyer.saving('company', known, marking))).toEqual(
      FORBIDDEN,
    );
    await admin.change('company', known, marking);
    await buyer.change('company', known, { phone: '+468123456' });
    const supplier = await buyer.make('company', { name: 'Timmer AB', country: 'SE', ...marking });
    const goods = { name: 'Boards', kind: 'goods', unit: 'C62', purchase_price: SEK(6000) };
    expect(
      await buyer.no('records.create', {
        typeId: TYPES.product,
        values: valuesOf('product', goods),
      }),
    ).toEqual(FORBIDDEN);
    const boards = await admin.make('product', { ...goods, default_supplier: supplier });
    const work = await admin.make('product', {
      name: 'Planing',
      kind: 'service',
      unit: 'HUR',
      purchase_price: SEK(33_333),
      default_supplier: supplier,
    });
    await drain();

    // ---------- What everybody sees, asked after every stage ----------
    /** The names of the records of the walk, in the order they were made. */
    const names = new Map<string, string>();
    const versionsSeen = new Map<string, number>();
    /**
     * The stage as `<name>: …` for each record, equal for who buys and for who keeps the books, and
     * for a viewer all but the money; the totals and the history say the same as the rows.
     */
    async function stage(expected: Record<string, string>): Promise<void> {
      await settle();
      const seen = await seenBy(buyer);
      expect(await seenBy(finance)).toEqual(seen);
      const plain = withoutMoney(seen);
      expect(await seenBy(viewer)).toEqual(plain);
      await expectTotals(buyer, seen, true);
      await expectTotals(finance, seen, true);
      await expectTotals(viewer, plain, false);

      const said: Record<string, string> = {};
      for (const type of PURCHASING) {
        for (const row of seen[type]) {
          const of = (key: string) => cell(type, row, key);
          const name = names.get(row.id) ?? `unnamed ${type} ${row.id}`;
          if (type === 'order') {
            const total = (of('net_total') as { amount: number } | null)?.amount;
            const states = of('status') === 'draft' ? '' : ` ${of('receipt_state')}`;
            const closed = of('closed_at') === null ? '' : ' ended';
            said[name] = `${of('number') ?? '-'} ${of('status')} ${total}${states}${closed}`;
          } else if (type === 'orderLine') {
            const net = (of('net_amount') as { amount: number } | null)?.amount;
            const counters = ['received_quantity', 'cancelled_quantity', 'open_quantity'];
            said[name] = [net, ...counters.map((key) => of(key) ?? '-')].join(' ');
          } else if (type === 'receipt') {
            said[name] = `${of('number') ?? '-'} ${of('status')}`;
          } else {
            said[name] = String(of('quantity'));
          }

          // Every version once, from the first; what is there stays; nobody reads a hidden amount.
          const past = await historyOf(buyer, type, row.id);
          const versions = Array.from({ length: row.version }, (_, i) => i + 1);
          expect(
            past.map(({ version }) => version),
            name,
          ).toEqual(versions);
          expect(
            past.map(({ action }) => action),
            name,
          ).toEqual(versions.map((version) => (version === 1 ? 'create' : 'update')));
          expect(row.version, name).toBeGreaterThanOrEqual(versionsSeen.get(row.id) ?? 1);
          versionsSeen.set(row.id, row.version);
          expect(await historyOf(finance, type, row.id), name).toEqual(past);
          const hidden = MONEY[type].map((key) => fieldId(type, key));
          // A version that changed nothing they may see is left out for them.
          const kept = past.flatMap(({ changes, ...entry }) => {
            const left = Object.entries(changes).filter(([id]) => !hidden.includes(id));
            const told = entry.action === 'create' || left.length > 0;
            return told ? [{ ...entry, changes: Object.fromEntries(left) }] : [];
          });
          expect(await historyOf(viewer, type, row.id), name).toEqual(kept);
        }
      }
      expect(said).toEqual(expected);
      await expectConsistentOrders(tenantId);
      for (const { id } of seen.order) await expectEventPerVersion(tenantId, id);
    }

    // ---------- 2. A draft of three lines, priced by the job ----------
    const order = await buyer.make('order', {
      legal_entity: first,
      supplier,
      order_date: DAY,
      currency: 'SEK',
      note: 'Before noon',
    });
    names.set(order, 'order');
    const lineOf = async (name: string, values: Values): Promise<string> => {
      const id = await buyer.make('orderLine', values);
      names.set(id, name);
      return id;
    };
    const paper = { order, position: 1, product: boards, description: 'Boards', unit: 'C62' };
    const lines = [
      await lineOf('goods', { ...paper, quantity: 10, unit_price: SEK(6000) }),
      await lineOf('service', {
        ...{ order, position: 2, product: work, description: 'Planing', unit: 'HUR' },
        ...{ quantity: 2.5, unit_price: SEK(33_333) },
      }),
      await lineOf('free', {
        ...{ order, position: 3, description: 'Straps', unit: 'C62' },
        ...{ quantity: 3, unit_price: SEK(1999), discount_percent: 10 },
      }),
    ] as const;
    const [goodsLine] = lines;
    const draft = {
      order: '- draft 148730',
      goods: '60000 0 0 -',
      service: '83333 0 0 -',
      free: '5397 0 0 -',
    };
    await stage(draft);
    const figures = {
      lines: [
        { id: lines[0], net: SEK(60_000), issue: null },
        { id: lines[1], net: SEK(83_333), issue: null },
        { id: lines[2], net: SEK(5397), issue: null },
      ],
      netTotal: SEK(148_730),
      issues: [],
    };
    for (const who of [buyer, finance]) {
      expect(await who.ok('purchasing.orders.calculate', { id: order })).toEqual(figures);
    }

    // ---------- 3. A closed month, and the placing ----------
    const lock = await admin.ok<{ version: number }>('finance.periods.lock', {
      legalEntityId: first,
      area: 'all',
      through: '2026-06-30',
    });
    const placing = async () => ({
      ...(await buyer.naming('order', order)),
      expectedTotal: SEK(148_730),
    });
    expect(await buyer.no('purchasing.orders.place', await placing())).toEqual(
      invalid('order_date', 'period_locked'),
    );
    const reopen = {
      legalEntityId: first,
      area: 'all',
      through: '2026-05-31',
      reason: 'A forgotten order',
      expectedVersion: lock.version,
    };
    // Who buys opens no month again.
    expect(await buyer.no('finance.periods.reopen', reopen)).toEqual(FORBIDDEN);
    await admin.ok('finance.periods.reopen', reopen);
    // Who keeps the books reads all of it and places nothing.
    expect(await finance.no('purchasing.orders.place', await placing())).toEqual(FORBIDDEN);
    const command = await placing();
    const placed = await buyer.ok<Row>('purchasing.orders.place', command);
    expect(placed.id).toBe(order);
    // The same request again is the same placing: no second number, event or version.
    expect(await buyer.ok('purchasing.orders.place', command)).toEqual(placed);
    const none = {
      order: 'PO-2026-000001 posted 148730 none',
      goods: '60000 0 0 10',
      service: '83333 0 0 2.5',
      free: '5397 0 0 3',
    };
    await stage(none);

    // A placed order is fixed: its header is not the buyer's to change, its lines are nobody's.
    expect(
      await buyer.no('records.update', await buyer.saving('order', order, { note: 'Later' })),
    ).toEqual(FORBIDDEN);
    expect(
      await admin.no('records.update', await admin.saving('order', order, { note: 'Later' })),
    ).toEqual(invalid(fieldId('order', 'note'), 'document_posted'));
    expect(
      await buyer.no('records.update', await buyer.saving('orderLine', goodsLine, { quantity: 9 })),
    ).toEqual(invalid(fieldId('orderLine', 'quantity'), 'document_posted'));

    // ---------- 4. Another company's series, of a fiscal year that starts in July ----------
    const drafted = async (name: string, header: Values): Promise<string> => {
      const id = await buyer.make('order', {
        legal_entity: first,
        supplier: known,
        order_date: DAY,
        currency: 'SEK',
        ...header,
      });
      names.set(id, name);
      const values = { order: id, position: 1, description: 'Paper', quantity: 1, unit: 'C62' };
      await lineOf(`${name} line`, { ...values, unit_price: SEK(100) });
      return id;
    };
    const summer = await drafted('summer', { legal_entity: july, order_date: '2026-07-01' });
    // Each comes to its total by the job first: a line's net is the system's.
    await settle();
    const unwanted = await drafted('unwanted', {});
    await settle();
    await buyer.place(summer);
    await drain();
    await buyer.place(unwanted);
    const beside = {
      summer: 'PO-2027-000001 posted 100 none',
      'summer line': '100 0 0 1',
      unwanted: 'PO-2026-000002 posted 100 none',
      'unwanted line': '100 0 0 1',
    };
    await stage({ ...none, ...beside });

    // ---------- 5. A first receipt, less than what is open ----------
    const receipt = await buyer.receive(order);
    names.set(receipt, 'first receipt');
    const nameLines = async (id: string, name: string): Promise<Map<unknown, string>> => {
      const made = await buyer.shownLines(id);
      for (const line of made) {
        names.set(line.id, `${name} ${names.get(String(line.orderLineId))}`);
      }
      return new Map(made.map((line) => [line.orderLineId, line.id]));
    };
    const firstLines = await nameLines(receipt, 'first');
    expect([...firstLines.keys()].sort()).toEqual([...lines].sort());
    await stage({
      ...none,
      ...beside,
      'first receipt': '- draft',
      'first goods': '10',
      'first service': '2.5',
      'first free': '3',
    });
    await buyer.change('receipt', receipt, { receipt_date: DAY, delivery_note: 'DN 17' });
    await buyer.change('receiptLine', firstLines.get(goodsLine) ?? '', { quantity: 6 });
    await drain();
    expect(await finance.no('purchasing.receipts.post', await finance.posting(receipt))).toEqual(
      FORBIDDEN,
    );
    await buyer.ok('purchasing.receipts.post', await buyer.posting(receipt));
    const firstPosted = {
      'first receipt': 'GR-2026-000001 posted',
      'first goods': '6',
      'first service': '2.5',
      'first free': '3',
    };
    await stage({
      ...beside,
      ...firstPosted,
      order: 'PO-2026-000001 posted 148730 partial',
      goods: '60000 6 0 4',
      service: '83333 2.5 0 0',
      free: '5397 3 0 0',
    });

    // ---------- 6. A second one, first beyond what is open ----------
    const second = await buyer.receive(order);
    names.set(second, 'second receipt');
    const secondLines = await nameLines(second, 'second');
    // Only what is still open.
    expect([...secondLines.keys()]).toEqual([goodsLine]);
    const more = secondLines.get(goodsLine) ?? '';
    await drain();
    await buyer.change('receipt', second, { receipt_date: DAY });
    await buyer.change('receiptLine', more, { quantity: 5 });
    expect(await buyer.no('purchasing.receipts.post', await buyer.posting(second))).toEqual([
      422,
      'VALIDATION',
      [{ path: `lines.${more}.quantity`, code: 'over_receipt', available: '4' }],
    ]);
    await buyer.change('receiptLine', more, { quantity: 4 });
    await drain();
    await buyer.ok('purchasing.receipts.post', await buyer.posting(second));
    // The number after the first receipt's: the refused posting never asked for one.
    const secondPosted = { 'second receipt': 'GR-2026-000002 posted', 'second goods': '4' };
    await stage({
      ...beside,
      ...firstPosted,
      ...secondPosted,
      order: 'PO-2026-000001 posted 148730 full',
      goods: '60000 10 0 0',
      service: '83333 2.5 0 0',
      free: '5397 3 0 0',
    });

    // ---------- 7. The first receipt was wrong ----------
    const reversal = { id: receipt, commandId: newId() };
    expect(
      await finance.no('purchasing.receipts.reverse', { id: receipt, commandId: newId() }),
    ).toEqual(FORBIDDEN);
    await buyer.ok('purchasing.receipts.reverse', reversal);
    await buyer.ok('purchasing.receipts.reverse', reversal);
    expect(
      await buyer.no('purchasing.receipts.reverse', { id: receipt, commandId: newId() }),
    ).toEqual(invalid('id', 'already_reversed'));
    const firstReversed = { ...firstPosted, 'first receipt': 'GR-2026-000001 reversed' };
    await stage({
      ...beside,
      ...firstReversed,
      ...secondPosted,
      order: 'PO-2026-000001 posted 148730 partial',
      goods: '60000 4 0 6',
      service: '83333 0 0 2.5',
      free: '5397 0 0 3',
    });

    // The other company's goods, in its own series and by its own year.
    const elsewhere = await buyer.receive(summer);
    names.set(elsewhere, 'summer receipt');
    await nameLines(elsewhere, 'received');
    await buyer.change('receipt', elsewhere, { receipt_date: '2026-07-02' });
    await drain();
    await buyer.ok('purchasing.receipts.post', await buyer.posting(elsewhere));
    await drain();

    // ---------- 8. No more is expected; and an order nobody wants ----------
    for (const [path, id] of [
      ['purchasing.orders.close', order],
      ['purchasing.orders.cancel', unwanted],
      ['purchasing.receipts.fromOrder', order],
    ] as const) {
      const input = path.endsWith('fromOrder') ? { orderId: id } : { id };
      expect(await finance.no(path, { ...input, commandId: newId() }), path).toEqual(FORBIDDEN);
    }
    expect(await buyer.no('purchasing.orders.cancel', { id: order, commandId: newId() })).toEqual(
      invalid('id', 'has_receipts'),
    );
    await buyer.ok('purchasing.orders.close', { id: order, commandId: newId() });
    await drain();
    await buyer.ok('purchasing.orders.cancel', { id: unwanted, commandId: newId() });
    expect(
      await buyer.no('purchasing.receipts.fromOrder', { orderId: order, commandId: newId() }),
    ).toEqual(invalid('orderId', 'order_not_open'));
    await stage({
      ...firstReversed,
      ...secondPosted,
      order: 'PO-2026-000001 posted 148730 full ended',
      goods: '60000 4 6 0',
      service: '83333 0 2.5 0',
      free: '5397 0 3 0',
      summer: 'PO-2027-000001 posted 100 full',
      'summer line': '100 1 0 0',
      'summer receipt': 'GR-2027-000001 posted',
      'received summer line': '1',
      unwanted: 'PO-2026-000002 reversed 100 none ended',
      'unwanted line': '100 0 1 0',
    });

    // ---------- 9. Who did it, and what was told ----------
    const items: { actorUserId: string | null; action: string; objectId: string }[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: typeof items; nextCursor: string | null } = await admin.ok(
        'audit.list',
        { limit: 100, ...(cursor === null ? {} : { cursor }) },
      );
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== null);
    const log = items
      .reverse()
      .filter(({ action }) => /^purchasing\.(order|receipt)\./.test(action));
    expect(
      log.map(({ action, objectId }) => `${action} ${names.get(objectId) ?? objectId}`),
    ).toEqual([
      'purchasing.order.place order',
      'purchasing.order.place summer',
      'purchasing.order.place unwanted',
      'purchasing.receipt.create order',
      'purchasing.receipt.post first receipt',
      'purchasing.receipt.create order',
      'purchasing.receipt.post second receipt',
      'purchasing.receipt.reverse first receipt',
      'purchasing.receipt.create summer',
      'purchasing.receipt.post summer receipt',
      'purchasing.order.close order',
      'purchasing.order.cancel unwanted',
    ]);
    expect(new Set(log.map(({ actorUserId }) => actorUserId))).toEqual(new Set([buyerId]));
    // The figures of a draft are the job's, one change for each of the three orders.
    const priced = items.filter(({ action }) => action === 'purchasing.recalc');
    expect(priced.map(({ actorUserId }) => actorUserId)).toEqual(priced.map(() => null));
    expect(priced.map(({ objectId }) => names.get(objectId)).sort()).toEqual([
      'order',
      'summer',
      'unwanted',
    ]);

    const told = async (id: string, kind: 'order' | 'receipt') =>
      (await orderEvents(tenantId, id, kind)).map(({ topic }) => topic);
    expect(await told(order, 'order')).toEqual([
      'purchasing.order.placed',
      'purchasing.order.closed',
    ]);
    expect(await told(summer, 'order')).toEqual(['purchasing.order.placed']);
    expect(await told(unwanted, 'order')).toEqual([
      'purchasing.order.placed',
      'purchasing.order.cancelled',
    ]);
    expect(await told(receipt, 'receipt')).toEqual([
      'purchasing.receipt.posted',
      'purchasing.receipt.reversed',
    ]);
    expect(await told(second, 'receipt')).toEqual(['purchasing.receipt.posted']);
    expect(await told(elsewhere, 'receipt')).toEqual(['purchasing.receipt.posted']);

    // The changes of the status, each by the person who asked for it and by nobody twice.
    const steps = async (type: 'order' | 'receipt', id: string) => {
      const status = fieldId(type, 'status');
      return (await historyOf(finance, type, id)).flatMap(({ changes, actor }) => {
        const to = changes[status]?.[1];
        return to === 'posted' || to === 'reversed' ? [`${to} ${actor.userId === buyerId}`] : [];
      });
    };
    expect(await steps('order', order)).toEqual(['posted true']);
    expect(await steps('order', unwanted)).toEqual(['posted true', 'reversed true']);
    expect(await steps('receipt', receipt)).toEqual(['posted true', 'reversed true']);
    expect(await steps('receipt', second)).toEqual(['posted true']);
  }, 120_000);
});
