// K1, part 17 (docs/design/part-17.md section 5; steps T17OS02 and T17OS14): purchase orders and
// goods receipts of another tenant. Case 1: the four tables have row factories and are in the catalog
// with row security, so isolation/tables.test.ts covers them. Case 4, the half of the database: as
// the client role in A, a line that names a document of B is refused like one that names nothing.
// Case 5: with the setting of the system's writes on, B's order lines are not there for A, and a line
// of A's own placed order keeps the rule of 1700. These run in two light tenants, whose rows are
// written as the client role by the steps of the system
// (packages/db/test/documents/purchasing-support.ts); no template and no record store.
//
// The rest runs in one world, built once for the file, and calls the API as A's owner, who holds
// every right there. Case 2: the seven procedures with ids of B. Case 3: a draft of A that names rows
// of B, written by the owner of the tables. Case 4: a receipt of A on an order, or an order line, of
// B. Case 6: the job `purchasing.recalc` with events of A that name rows of B; its run through the
// queue is the generated case (isolation-jobs/purchasing.ts). Case 7: the two series of numbers.
//
// Each case makes its own documents, so the cases pass in any order.
import './faults.ts';
import { commitChange, type SqlRunner, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  closedPurchase,
  draftPurchase,
  LINES,
  lineRow,
  PURCHASE_TABLES,
  type PurchaseDocument,
} from '../../../db/test/documents/purchasing-support.ts';
import {
  documentWrite,
  must,
  newEntity,
  OK,
  outcome,
  put,
  putOutcome,
} from '../../../db/test/documents/support.ts';
import { PURCHASING_RECALC_JOB, recalcOrders } from '../../src/purchasing/recalc.ts';
import { testApp } from '../../src/testing.ts';
import { objectOf } from '../procedures/support.ts';
import {
  type DocumentKind,
  leftIn,
  storedLines,
  storedOrder,
  storedReceipt,
  storedReceipts,
  templateRole,
} from '../purchasing/support.ts';
import { type Answer, callAs } from './api.ts';
import { tenantRows } from './registry.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

const PARENT = 'DOCUMENT_PARENT';
const DENIED = '42501';

describe('part 17: the purchasing tables', () => {
  it('part 17 case 1: the four tables have row factories and are in the catalog, so isolation/tables.test.ts covers them', async () => {
    const tenantId = newId();
    for (const table of PURCHASE_TABLES) {
      const made = tenantRows[table]?.(tenantId);
      expect(made?.row.tenant_id, `the row factory of ${table}`).toBe(tenantId);
      for (const parent of made?.parents ?? []) expect(parent.row.tenant_id).toBe(tenantId);
    }
    // The suite makes its cases of the tables the catalog lists: `tenant table <name>: …`.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
          order by c.relname`,
        [[...PURCHASE_TABLES]],
      ),
    );
    expect(catalog).toEqual(PURCHASE_TABLES.map((name) => ({ name, rls: true, forced: true })));
  });
});

describe('part 17: purchase orders and receipts of another tenant', () => {
  let a: TestTenant;
  let b: TestTenant;
  const made: string[] = [];
  beforeAll(async () => {
    [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
    made.push(a.tenantId, b.tenantId);
  }, 60_000);
  afterAll(async () => {
    for (const id of made.splice(0)) await purgeTenant(id);
  }, 60_000);

  /** As the client role in a tenant, committed on request. */
  const asClient = <T>(t: TestTenant, fn: (c: SqlRunner) => Promise<T>, commit = false) =>
    inTenant('client', t.target, t.tenantId, fn, commit);
  /** Everything B holds, as text per table. */
  const holdingsOfB = () =>
    fingerprint({ ids: { tenantId: b.tenantId, ownerId: newId() } } as Tenant);

  it.each([
    ['a receipt line', 'rt_purchase_receipt'],
    ['an order line', 'rt_purchase_order'],
  ] as [string, PurchaseDocument][])(
    'part 17 case 4: as the client role in A, %s naming a document of B is DOCUMENT_PARENT, as an unknown id is',
    async (_what, document) => {
      const { table, column } = LINES[document];
      const ofB = await asClient(
        b,
        async (c) => {
          const entity = await newEntity(c, b.tenantId);
          return [
            await draftPurchase(c, document, b.tenantId),
            (await closedPurchase(c, document, b.tenantId, entity)).document,
            (await closedPurchase(c, document, b.tenantId, entity, 'reversed')).document,
          ];
        },
        true,
      );
      const before = await holdingsOfB();
      // Kept, so that a change of B would be there to be seen.
      const got = await asClient(
        a,
        async (c) => {
          const mine = await draftPurchase(c, document, a.tenantId);
          const own = lineRow(document, a.tenantId, mine);
          const move = `update tenant.${table} set ${column} = $2::uuid where id = $1::uuid`;
          const out: Record<string, string[]> = {};
          for (const on of [false, true]) {
            await documentWrite(c, on);
            // The control: a line of A's own draft is taken and may be written.
            const line = { ...own, id: newId() };
            expect(await putOutcome(c, table, line)).toBe(OK);
            await must(c, move, [line.id, mine]);
            const inserts: string[] = [];
            const updates: string[] = [];
            for (const id of [...ofB, newId()]) {
              inserts.push(await putOutcome(c, table, lineRow(document, a.tenantId, id)));
              updates.push(await outcome(c, move, [line.id, id]));
            }
            out[`inserts ${on}`] = inserts;
            out[`moves ${on}`] = updates;
          }
          return out;
        },
        true,
      );
      const refused = [PARENT, PARENT, PARENT, PARENT];
      expect(got).toEqual({
        'inserts false': refused,
        'moves false': refused,
        'inserts true': refused,
        'moves true': refused,
      });
      expect(changed(before, await holdingsOfB()), 'what of tenant B changed').toEqual([]);
    },
  );

  it("part 17 case 5: with the setting on, B's order lines are not there for the client role in A, and a line of A's own placed order keeps its rule", async () => {
    const LINE = 'rt_purchase_order_line';
    const own = await asClient(
      a,
      async (c) =>
        closedPurchase(c, 'rt_purchase_order', a.tenantId, await newEntity(c, a.tenantId)),
      true,
    );
    // B has a line of a draft, one of a placed order, and one under the id of A's own line.
    const ofB = await asClient(
      b,
      async (c) => {
        const entity = await newEntity(c, b.tenantId);
        const draft = await draftPurchase(c, 'rt_purchase_order', b.tenantId);
        const line = lineRow('rt_purchase_order', b.tenantId, draft);
        await put(c, LINE, line);
        const twin = await closedPurchase(c, 'rt_purchase_order', b.tenantId, entity, 'posted', {
          document: { id: own.document },
          line: { id: own.line },
        });
        const placed = await closedPurchase(c, 'rt_purchase_order', b.tenantId, entity);
        return { ids: [String(line.id), placed.line], twin: twin.line };
      },
      true,
    );
    expect(ofB.twin).toBe(own.line);
    const before = await holdingsOfB();

    await asClient(
      a,
      async (c) => {
        await documentWrite(c, true);
        const count = async (text: string, params: unknown[]) =>
          (await c.query(`${text} returning id`, params)).length;
        for (const id of [...ofB.ids, newId()]) {
          expect(await c.query(`select id from tenant.${LINE} where id = $1::uuid`, [id])).toEqual(
            [],
          );
          const receive = `update tenant.${LINE} set received_quantity = 7 where id = $1::uuid`;
          expect(await count(receive, [id])).toBe(0);
          // No line is deleted at all, so nothing tells a line of B from an unknown id.
          const gone = `delete from tenant.${LINE} where id = $1::uuid`;
          expect(await outcome(c, gone, [id])).toBe(DENIED);
        }
        const rows = await c.query<{ t: string }>(
          `select tenant_id::text as t from tenant.${LINE}`,
        );
        expect(new Set(rows.map((r) => r.t))).toEqual(new Set([a.tenantId]));

        // A's own placed line, under an id that B has too.
        const set = (what: string) => `update tenant.${LINE} set ${what} where id = $1::uuid`;
        expect(await count(set('received_quantity = 3'), [own.line])).toBe(1);
        expect(await outcome(c, set(`description = 'x'`), [own.line])).toBe('DOCUMENT_POSTED');
        expect(await outcome(c, set('net_amount = 1'), [own.line])).toBe('DOCUMENT_POSTED');
        await documentWrite(c, false);
        expect(await outcome(c, set('received_quantity = 4'), [own.line])).toBe(
          'DOCUMENT_SYSTEM_COLUMN',
        );
      },
      true,
    );
    expect(changed(before, await holdingsOfB()), 'what of tenant B changed').toEqual([]);
  });
});

describe('part 17: the procedures and the job with ids of another tenant', () => {
  const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const actor = { userId: null, staffId: null, requestId: 'k1-part-17' };
  let w: World;

  /** A call as the owner of `t` on its own host. */
  const as = (t: Tenant, path: string, input: unknown): Promise<Answer> =>
    callAs(app, { host: t.ids.host, cookie: t.owner.cookie }, path, input);
  const answered = async <T>(t: Tenant, path: string, input: unknown): Promise<T> => {
    const res = await as(t, path, input);
    expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as T;
  };
  const refused = (path: string, code: string) => ({
    status: 422,
    data: { code: 'VALIDATION', data: { issues: [{ path, code }] } },
  });
  const issuesOf = ({ data }: Answer) =>
    (data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;
  const unchangedB = async (before: Awaited<ReturnType<typeof fingerprint>>) =>
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

  // ---------- documents, made through the API as the owner ----------

  const KEYS: Record<DocumentKind, string> = {
    order: 'purchase_order',
    orderLine: 'purchase_order_line',
    receipt: 'purchase_receipt',
    receiptLine: 'purchase_receipt_line',
  };
  const typeId = (kind: DocumentKind) => objectOf('record_type', KEYS[kind]).id;
  const field = (kind: DocumentKind, key: string) => objectOf('field', key, typeId(kind)).id;
  const SEK = (amount: number) => ({ amount, currency: 'SEK' });
  const DAY = '2026-06-15';

  const make = async (t: Tenant, kind: DocumentKind, values: Record<string, unknown>) =>
    (
      await answered<{ id: string }>(t, 'records.create', {
        typeId: typeId(kind),
        values: Object.fromEntries(
          Object.entries(values).map(([key, value]) => [field(kind, key), value]),
        ),
      })
    ).id;
  const company = async (t: Tenant, code: string): Promise<string> =>
    (
      await answered<{ id: string }>(t, 'money.entities.create', {
        code,
        name: `${t.sentinel} ${code}`,
        baseCurrency: 'SEK',
        country: 'SE',
      })
    ).id;
  /** The company the documents of a tenant are of, but for those of case 7. */
  const entities = new Map<Tenant, string>();

  interface Order {
    id: string;
    lines: string[];
  }
  interface Receipt extends Order {
    /** The order line each of its lines receives. */
    orderLines: string[];
    /** What is received on each of its lines. */
    quantity: number;
  }
  /** `expectedLines` of a receipt: the one place in this file that knows the form of its entries. */
  const linesShown = (
    { lines, orderLines = [] }: Order & Partial<Receipt>,
    quantity: number | undefined,
  ) => lines.map((id, i) => ({ id, orderLineId: orderLines[i], quantity: String(quantity) }));
  /** A draft with `count` lines of ten pieces at 60.00 each. */
  async function draft(t: Tenant, count = 1, entity = entities.get(t)): Promise<Order> {
    const id = await make(t, 'order', {
      legal_entity: entity,
      supplier: t.ids.purchaseSupplierId,
      order_date: DAY,
      currency: 'SEK',
    });
    const lines: string[] = [];
    for (let position = 1; position <= count; position += 1) {
      lines.push(
        await make(t, 'orderLine', {
          order: id,
          position,
          product: t.ids.purchaseProductId,
          description: `${t.sentinel} paper`,
          quantity: 10,
          unit_price: SEK(6_000),
        }),
      );
    }
    return { id, lines };
  }
  interface Row {
    id: string;
    version: number;
    values: Record<string, unknown>;
  }
  const placing = async (t: Tenant, id: string) => ({
    id,
    expectedVersion: (await storedOrder(t.ids.tenantId, id)).version,
    commandId: newId(),
  });
  const posting = async (t: Tenant, id: string) => ({
    id,
    expectedVersion: (await storedReceipt(t.ids.tenantId, id)).header.version,
    commandId: newId(),
  });
  const place = async (t: Tenant, id: string) =>
    answered<Row>(t, 'purchasing.orders.place', await placing(t, id));
  const post = async (t: Tenant, id: string) =>
    answered<Row>(t, 'purchasing.receipts.post', await posting(t, id));
  async function placed(t: Tenant, count = 1, entity = entities.get(t)): Promise<Order> {
    const order = await draft(t, count, entity);
    await place(t, order.id);
    return order;
  }
  /** A draft receipt of a placed order, with `quantity` of each of these lines. */
  async function receipt(t: Tenant, order: Order, quantity = 2): Promise<Receipt> {
    const id = await make(t, 'receipt', { order: order.id, receipt_date: DAY });
    const lines: string[] = [];
    for (const [i, order_line] of order.lines.entries()) {
      lines.push(
        await make(t, 'receiptLine', { receipt: id, position: i + 1, order_line, quantity }),
      );
    }
    return { id, lines, orderLines: order.lines, quantity };
  }

  /** B's documents in every state, by name, and the command B placed its order with. */
  const orders: Record<string, Order> = {};
  const receipts: Record<string, Receipt> = {};
  let commandOfB = '';
  beforeAll(async () => {
    w = await createWorld(app);
    for (const t of [w.a, w.b]) {
      // Everything an owner can hold: what A is refused is not for want of a right.
      const roles = [w.shared.roleId, templateRole('admin').id];
      await setUserRoles(t.db, actor, t.ids.ownerId, roles);
      entities.set(t, await company(t, 'K1PO'));
    }
    const { b } = w;
    orders.world = { id: b.ids.purchaseOrderId, lines: [b.ids.purchaseOrderLineId] };
    receipts.world = {
      id: b.ids.purchaseReceiptId,
      lines: [b.ids.purchaseReceiptLineId],
      orderLines: [b.ids.purchaseOrderLineId],
      quantity: 3,
    };
    orders.draft = await draft(b);
    orders.placed = await draft(b);
    const command = await placing(b, orders.placed.id);
    commandOfB = command.commandId;
    await answered(b, 'purchasing.orders.place', command);
    orders.closed = await placed(b);
    await answered(b, 'purchasing.orders.close', { id: orders.closed.id, commandId: newId() });
    orders.cancelled = await placed(b);
    await answered(b, 'purchasing.orders.cancel', {
      id: orders.cancelled.id,
      commandId: newId(),
    });
    receipts.draft = await receipt(b, orders.placed);
    receipts.posted = await receipt(b, orders.placed);
    await post(b, receipts.posted.id);
    receipts.reversed = await receipt(b, orders.placed);
    await post(b, receipts.reversed.id);
    await answered(b, 'purchasing.receipts.reverse', {
      id: receipts.reversed.id,
      commandId: newId(),
    });
  }, 180_000);

  // ---------- case 2 ----------

  interface Call {
    path: string;
    of: 'orders' | 'receipts';
    /** Every form of the call: with what is right for a row of B, and with what is not. */
    forms: ((seen: {
      version: number;
      doc: Order & Partial<Receipt>;
    }) => Record<string, unknown>)[];
  }
  const CALLS: Call[] = [
    { path: 'purchasing.orders.calculate', of: 'orders', forms: [() => ({})] },
    {
      path: 'purchasing.orders.place',
      of: 'orders',
      forms: [
        ({ version }) => ({ expectedVersion: version }),
        ({ version }) => ({ expectedVersion: version + 7 }),
        ({ version }) => ({ expectedVersion: version, expectedTotal: SEK(60_000) }),
        ({ version }) => ({ expectedVersion: version, expectedTotal: SEK(1) }),
      ],
    },
    {
      path: 'purchasing.orders.close',
      of: 'orders',
      forms: [
        () => ({}),
        ({ doc }) => ({ lineIds: doc.lines }),
        () => ({ lineIds: [newId()] }),
        // With the command B placed an order with: the row is asked for first, so this tells nothing
        // of the log of commands. That it is A's own is case 4, `fromOrder`.
        () => ({ commandId: commandOfB }),
      ],
    },
    { path: 'purchasing.orders.cancel', of: 'orders', forms: [() => ({})] },
    { path: 'purchasing.receipts.fromOrder', of: 'orders', forms: [() => ({})] },
    {
      path: 'purchasing.receipts.post',
      of: 'receipts',
      forms: [
        ({ version }) => ({ expectedVersion: version }),
        ({ version }) => ({ expectedVersion: version + 7 }),
        ({ version, doc }) => ({
          expectedVersion: version,
          expectedLines: linesShown(doc, doc.quantity),
        }),
        ({ version, doc }) => ({
          expectedVersion: version,
          expectedLines: linesShown(doc, 1),
        }),
        ({ version, doc }) => ({
          expectedVersion: version,
          expectedLines: linesShown({ ...doc, orderLines: doc.lines }, doc.quantity),
        }),
      ],
    },
    { path: 'purchasing.receipts.reverse', of: 'receipts', forms: [() => ({})] },
  ];

  it.each(CALLS.map((call): [string, Call] => [call.path, call]))(
    "part 17 case 2: %s in A with an id of B answers as for a random id, whatever the state of B's row and whatever A says of it",
    async (path, { of, forms }) => {
      const docs = Object.entries(of === 'orders' ? orders : receipts);
      expect(docs).toHaveLength(of === 'orders' ? 5 : 4);
      const before = await fingerprint(w.b);
      const left = await leftIn(w.a.ids.tenantId);
      for (const [state, doc] of docs) {
        const table = of === 'orders' ? 'rt_purchase_order' : 'rt_purchase_receipt';
        const [row] = await asTableOwner(
          w.b.ids.tenantId,
          `select version from tenant.${table} where id = $1::uuid`,
          [doc.id],
        );
        // A row that is not found would make right and wrong the same.
        expect(row, state).toBeDefined();
        const seen = { version: Number(row?.version), doc };
        for (const [n, form] of forms.entries()) {
          const send = (id: string) => {
            const named = path.endsWith('fromOrder') ? { orderId: id } : { id };
            const command = path.endsWith('calculate') ? {} : { commandId: newId() };
            return as(w.a, path, { ...named, ...command, ...form(seen) });
          };
          const shown = `${state}, form ${n}`;
          const random = await send(newId());
          expect(random, shown).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
          expect(await send(doc.id), shown).toEqual(random);
          expect(leaksOf(random.data, w.b), shown).toEqual([]);
        }
      }
      // No command was kept in A, and no number, row or event made.
      expect(await leftIn(w.a.ids.tenantId)).toEqual(left);
      await unchangedB(before);
    },
    30_000,
  );

  it('part 17 case 2: a line of B among the lines A closes is an unknown line, at its place alone, and nothing is closed', async () => {
    const mine = await placed(w.a, 2);
    const own = mine.lines[0] as string;
    const before = await fingerprint(w.b);
    const left = await leftIn(w.a.ids.tenantId);
    const stored = await storedLines(w.a.ids.tenantId, mine.id);
    const close = (lineIds: string[]) =>
      as(w.a, 'purchasing.orders.close', { id: mine.id, commandId: newId(), lineIds });
    const random = await close([own, newId()]);
    expect(random).toMatchObject(refused('lineIds.1', 'unknown_line'));
    expect(issuesOf(random)).toHaveLength(1);
    for (const theirs of Object.values(orders)) {
      const line = theirs.lines[0] as string;
      const got = await close([own, line]);
      expect(got).toEqual(random);
      expect(JSON.stringify(got.data)).not.toContain(line);
    }
    expect(await storedLines(w.a.ids.tenantId, mine.id)).toEqual(stored);
    expect(await leftIn(w.a.ids.tenantId)).toEqual(left);
    // The control: A's own line alone is closed.
    expect((await close([own])).status).toBe(200);
    const open = (await storedLines(w.a.ids.tenantId, mine.id)).map((l) => Number(l.open_quantity));
    expect(open).toEqual([0, 10]);
    await unchangedB(before);
  });

  // ---------- cases 3 and 4: rows of A that name rows of B ----------

  /** Sets a reference of a row of A past every check of the product, as the owner of the tables. */
  const plant = async (kind: DocumentKind, id: string, column: string, value: string | null) => {
    const rows = await asTableOwner(
      w.a.ids.tenantId,
      `update tenant.rt_${KEYS[kind]} set ${column} = $2::uuid where id = $1::uuid returning id`,
      [id, value],
    );
    expect(rows, `${kind}.${column}`).toHaveLength(1);
  };
  /**
   * Plants `ofB` and then a random id in a row, and runs `send` after each: the two answers are one,
   * they hold nothing of B, and neither leaves a number, a command, an event or an audit row.
   */
  async function sameAsUnknown(
    plantIt: (id: string) => Promise<void>,
    ofB: readonly string[],
    send: () => Promise<Answer>,
    want: { path: string; code: string },
  ): Promise<void> {
    const left = await leftIn(w.a.ids.tenantId);
    await plantIt(newId());
    const random = await send();
    expect(random).toMatchObject(refused(want.path, want.code));
    expect(issuesOf(random), JSON.stringify(random.data)).toHaveLength(1);
    for (const id of ofB) {
      await plantIt(id);
      const got = await send();
      expect(got).toEqual(random);
      expect(leaksOf(got.data, w.b)).toEqual([]);
      expect(JSON.stringify(got.data)).not.toContain(id);
    }
    expect(await leftIn(w.a.ids.tenantId)).toEqual(left);
  }

  it.each([
    ['supplier', 'order', 'supplier_id', 'purchaseSupplierId', 'unknown_supplier'],
    ['deliver_to', 'order', 'warehouse_id', 'orgUnitId', 'unknown_org_unit'],
    ['legal_entity', 'order', 'legal_entity_id', 'entityId', 'unknown_entity'],
    ['product', 'orderLine', 'product_id', 'purchaseProductId', 'unknown_product'],
  ] as const)(
    'part 17 case 3: an order of A whose %s is of B is not placed, and is refused as for a random id',
    async (path, kind, column, ofB, code) => {
      const before = await fingerprint(w.b);
      const { id, lines } = await draft(w.a);
      const [line] = lines as [string];
      const row = kind === 'order' ? id : line;
      const [was] = await asTableOwner(
        w.a.ids.tenantId,
        `select ${column}::text as value from tenant.rt_${KEYS[kind]} where id = $1::uuid`,
        [row],
      );
      await sameAsUnknown(
        (value) => plant(kind, row, column, value),
        [w.b.ids[ofB]],
        async () => as(w.a, 'purchasing.orders.place', await placing(w.a, id)),
        { path: kind === 'order' ? path : `lines.${line}.${path}`, code },
      );
      expect(await storedOrder(w.a.ids.tenantId, id)).toMatchObject({
        status: 'draft',
        number: null,
      });
      // The control: with what stood there the order is placed.
      await plant(kind, row, column, was?.value as string | null);
      await place(w.a, id);
      await unchangedB(before);
    },
  );

  it('part 17 case 3: a receipt of A whose warehouse is of B is not posted, and is refused as for a random id', async () => {
    const before = await fingerprint(w.b);
    const order = await placed(w.a);
    const { id } = await receipt(w.a, order);
    await sameAsUnknown(
      (value) => plant('receipt', id, 'warehouse_id', value),
      [w.b.ids.orgUnitId],
      async () => as(w.a, 'purchasing.receipts.post', await posting(w.a, id)),
      { path: 'warehouse', code: 'unknown_org_unit' },
    );
    expect((await storedReceipt(w.a.ids.tenantId, id)).header).toMatchObject({
      status: 'draft',
      number: null,
    });
    await plant('receipt', id, 'warehouse_id', null);
    await post(w.a, id);
    await unchangedB(before);
  });

  it("part 17 case 4: a receipt line naming B's order line beside a good one refuses the whole posting", async () => {
    const before = await fingerprint(w.b);
    const order = await placed(w.a, 2);
    const { id, lines } = await receipt(w.a, order);
    const bad = lines[1] as string;
    const stored = await storedLines(w.a.ids.tenantId, order.id);
    const ofB = ['draft', 'placed', 'closed'].map((state) => orders[state]?.lines[0] as string);
    await sameAsUnknown(
      (value) => plant('receiptLine', bad, 'order_line_id', value),
      ofB,
      async () => as(w.a, 'purchasing.receipts.post', await posting(w.a, id)),
      { path: `lines.${bad}.order_line`, code: 'order_line_mismatch' },
    );
    // The good line was not received either.
    expect(await storedLines(w.a.ids.tenantId, order.id)).toEqual(stored);
    expect((await storedReceipt(w.a.ids.tenantId, id)).header.status).toBe('draft');
    await plant('receiptLine', bad, 'order_line_id', order.lines[1] as string);
    await post(w.a, id);
    const received = await storedLines(w.a.ids.tenantId, order.id);
    expect(received.map((l) => Number(l.received_quantity))).toEqual([2, 2]);
    await unchangedB(before);
  });

  it("part 17 case 4: a receipt of A whose order is B's is not posted: the order is unknown", async () => {
    const before = await fingerprint(w.b);
    const order = await placed(w.a);
    const { id } = await receipt(w.a, order);
    await sameAsUnknown(
      (value) => plant('receipt', id, 'order_id', value),
      Object.values(orders).map((theirs) => theirs.id),
      async () => as(w.a, 'purchasing.receipts.post', await posting(w.a, id)),
      { path: 'order', code: 'unknown_order' },
    );
    await plant('receipt', id, 'order_id', order.id);
    await post(w.a, id);
    await unchangedB(before);
  });

  it("part 17 case 4: fromOrder in A with B's placed order is NOT_FOUND, neither tenant gets a receipt, and B's command is none of A's", async () => {
    // The command B made a receipt of this very order with.
    const commandId = newId();
    const theirs = orders.placed?.id as string;
    const ofB = { orderId: theirs, commandId };
    const receiptOfB = (await answered<{ id: string }>(w.b, 'purchasing.receipts.fromOrder', ofB))
      .id;
    const before = await fingerprint(w.b);
    const left = await leftIn(w.a.ids.tenantId);
    const from = (orderId: string) =>
      as(w.a, 'purchasing.receipts.fromOrder', { orderId, commandId });
    expect(await from(theirs)).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    expect(await storedReceipts(w.a.ids.tenantId, theirs)).toEqual([]);
    expect(await leftIn(w.a.ids.tenantId)).toEqual(left);
    await unchangedB(before);
    // For A's own order the same id is a new command: a log that knew B's would answer B's receipt,
    // or that the key was used for something else.
    const mine = await placed(w.a);
    const made = await from(mine.id);
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    expect(leaksOf(made.data, w.b)).toEqual([]);
    const { id } = made.data as { id: string };
    expect(id).not.toBe(receiptOfB);
    const stored = await storedReceipts(w.a.ids.tenantId, mine.id);
    expect(stored.map(({ header }) => header.id)).toEqual([id]);
    // B sends it again and gets its own.
    expect(await answered(w.b, 'purchasing.receipts.fromOrder', ofB)).toEqual({ id: receiptOfB });
    await unchangedB(before);
  });

  // ---------- case 6 ----------

  // The handler is called with the event, and not through the queue: every record this file makes
  // has an event of its own, and `runJobsUntilIdle` would run them all. The run through the queue is
  // the generated case of isolation/jobs.test.ts.
  it("part 17 case 6: the job purchasing.recalc with events of A that name B's order, B's line or B's type reads and writes nothing of B", async () => {
    const run = (t: Tenant, topic: string, payload: Record<string, string | number>) => {
      const event = { id: newId(), topic, payload, createdAt: new Date() };
      return recalcOrders({
        job: PURCHASING_RECALC_JOB,
        tenantId: t.ids.tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db: t.db,
        actor,
        event,
        idempotencyKey: `${PURCHASING_RECALC_JOB}:${event.id}`,
        commit: (change) => commitChange(t.db, change),
      });
    };
    const mine = await draft(w.a);
    const theirs = await draft(w.b);
    const totalOf = async (t: Tenant, { id }: Order) => {
      const { net_total: total } = await storedOrder(t.ids.tenantId, id);
      return total === null ? null : Number(total);
    };
    // No job has run: neither draft has its figures, so a run that reached B's would show.
    expect([await totalOf(w.a, mine), await totalOf(w.b, theirs)]).toEqual([null, null]);
    const before = await fingerprint(w.b);
    const left = await leftIn(w.a.ids.tenantId);
    const forged: [string, string][] = [
      [typeId('order'), theirs.id],
      [typeId('orderLine'), theirs.lines[0] as string],
      // B's own type, which A does not have, with rows that B has.
      [w.b.ids.typeId, theirs.id],
      [w.b.ids.typeId, theirs.lines[0] as string],
      // The id of the one kind under the type of the other.
      [typeId('order'), theirs.lines[0] as string],
      [typeId('orderLine'), theirs.id],
    ];
    for (const [type, id] of forged) {
      const payload = { typeId: type, id, tenantId: w.b.ids.tenantId };
      for (const topic of ['record.created', 'record.updated', 'record.deleted']) {
        await run(w.a, topic, { ...payload, version: 1 });
      }
      await run(w.a, `job.${PURCHASING_RECALC_JOB}`, payload);
    }
    expect(await leftIn(w.a.ids.tenantId)).toEqual(left);
    expect(await totalOf(w.a, mine)).toBeNull();
    await unchangedB(before);

    // The controls: the same events of a tenant's own rows give the figures, in A and in B.
    const line = { typeId: typeId('orderLine'), id: mine.lines[0] as string, version: 1 };
    await run(w.a, 'record.created', line);
    expect(await totalOf(w.a, mine)).toBe(60_000);
    await unchangedB(before);
    await run(w.b, `job.${PURCHASING_RECALC_JOB}`, { typeId: typeId('order'), id: theirs.id });
    expect(await totalOf(w.b, theirs)).toBe(60_000);
  });

  // ---------- case 7 ----------

  /** The counters of the numbers a tenant's documents of one company took, by field and scope. */
  const countersOf = (t: Tenant, entity: string) =>
    asTableOwner(
      t.ids.tenantId,
      `select field_id::text as field, scope, next_value::int as next
         from tenant.record_counter_scopes
        where tenant_id = $1::uuid and scope like '%' || $2 order by field_id, scope`,
      [t.ids.tenantId, entity],
    );

  it('part 17 case 7: after five placings and five postings in A the first number of B is 000001 in both series, also for a company of the same id', async () => {
    // A series is one field in one scope, and the scope names the company by its id. So B gets a
    // company under the id of A's: the tenant is all that tells the two series apart.
    const entity = await company(w.a, 'K1NO');
    const [row] = await asTableOwner(
      w.a.ids.tenantId,
      'select to_jsonb(e) as row from tenant.legal_entities e where id = $1::uuid',
      [entity],
    );
    const twin = {
      ...(row?.row as Record<string, unknown>),
      tenant_id: w.b.ids.tenantId,
      name: `${w.b.sentinel} K1NO`,
    };
    await asTableOwner(
      w.b.ids.tenantId,
      `insert into tenant.legal_entities
         select * from jsonb_populate_record(null::tenant.legal_entities, $1::jsonb)`,
      [JSON.stringify(twin)],
    );
    /** Places an order, receives it, and answers the two numbers. */
    const numbers = async (t: Tenant): Promise<[string, string]> => {
      const order = await draft(t, 1, entity);
      const ofOrder = (await place(t, order.id)).values[field('order', 'number')];
      const { id } = await receipt(t, order);
      const ofReceipt = (await post(t, id)).values[field('receipt', 'number')];
      return [String(ofOrder), String(ofReceipt)];
    };
    const beforeB = await fingerprint(w.b);
    const ofA: [string, string][] = [];
    for (let n = 0; n < 5; n += 1) ofA.push(await numbers(w.a));
    const [order, goods] = ofA[0] as [string, string];
    expect([order, goods]).toEqual([
      expect.stringMatching(/^PO-.+-000001$/),
      expect.stringMatching(/^GR-.+-000001$/),
    ]);
    const nth = (first: string, n: number) => first.replace(/1$/, String(n));
    expect(ofA).toEqual([1, 2, 3, 4, 5].map((n) => [nth(order, n), nth(goods, n)]));
    // A's ten commands moved no counter of B, nor anything else there.
    await unchangedB(beforeB);

    const beforeA = await fingerprint(w.a);
    expect(await numbers(w.b)).toEqual([order, goods]);
    // Nor did B's move those of A: the next one there is the sixth.
    expect(changed(beforeA, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(await numbers(w.a)).toEqual([nth(order, 6), nth(goods, 6)]);
    // The proof of the twin: both tenants count under the same fields and scopes.
    const [inA, inB] = [await countersOf(w.a, entity), await countersOf(w.b, entity)];
    const names = (rows: Record<string, unknown>[]) => rows.map((r) => [r.field, r.scope]);
    expect(inA).toHaveLength(2);
    expect(names(inB)).toEqual(names(inA));
  }, 30_000);
});
