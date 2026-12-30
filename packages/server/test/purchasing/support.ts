// Helpers of the purchasing tests (docs/design/part-17.md 3.1 and section 9, KP3): the check of the
// order counters and a posted receipt made in SQL, both as the owner of the tables (the guards let
// the owner pass) and on the columns of the four tables, not on field ids, so any schema serves; and
// a CRM workspace with a supplier, two products and a legal entity, one per calling file.
// No hook is registered here: a file that writes orders or receipts calls `expectConsistentOrders`
// in its own `afterEach`.
import { type ConfigObject, effectiveConfig } from '@erp/config';
import { commitVersion, loadConfigInput, toSchemaView } from '@erp/config/server';
import { commitChange, getTenantDb, type SqlRunner, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { buildAccessPolicy, type RoleDef } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import {
  createRecordStore,
  type FieldValue,
  type RecordRow,
  type RecordTypeDef,
  type ValuesPatch,
} from '@erp/records';
import type { LegalEntity } from '@erp/records/entities';
import {
  lockDocument,
  readChildren,
  type SystemCtx,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import { parseQty } from '@erp/stock';
import { expect } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { columns } from '../../src/invoicing/context.ts';
import { cellsOf } from '../../src/invoicing/load.ts';
import { valuesByField } from '../../src/invoicing/rows.ts';
import { createEntity, type EntityInput } from '../../src/money/entities.ts';
import {
  type PurchasingContext,
  type PurchasingTypes,
  purchasingContext,
  requirePurchasingTypes,
} from '../../src/purchasing/context.ts';
import { type PlaceInput, placeOrder } from '../../src/purchasing/orders.ts';
import { PURCHASING_RECALC_JOB, recalcOrders } from '../../src/purchasing/recalc.ts';
import {
  type PostReceiptInput,
  postReceipt,
  receiptFromOrder,
  reverseReceipt,
} from '../../src/purchasing/receipts.ts';
import {
  afterReceipt,
  type OrderLine,
  orderStates,
  type ReceiptLine,
  receiptIssues,
} from '../../src/purchasing/rules.ts';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, objectOf, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

/** The database of each tenant asked for so far. No test here moves a tenant to another one. */
const databases = new Map<string, string>();
async function databaseOf(tenantId: string): Promise<string> {
  const known = databases.get(tenantId);
  if (known !== undefined) return known;
  const [found] = await withConn('migrator', 'platform', (c) =>
    c.query<{ database_id: string }>(
      'select database_id from platform.tenants where id = $1::uuid',
      [tenantId],
    ),
  );
  if (found === undefined) throw new Error(`no tenant ${tenantId}`);
  databases.set(tenantId, found.database_id);
  return found.database_id;
}

/** Runs `fn` as the owner of the tenant's tables, in one transaction of the tenant. */
export async function asOwner<T>(
  tenantId: string,
  fn: (c: SqlRunner) => Promise<T>,
  commit = false,
): Promise<T> {
  const id = await databaseOf(tenantId);
  const target = id === 'main' ? 'tenant' : (`tenant:${id}` as const);
  return inTenant('migrator', target, tenantId, fn, commit);
}

export interface Difference {
  table: 'rt_purchase_order' | 'rt_purchase_order_line';
  id: string;
  column: string;
  /** What stands there and what should; quantities as exact decimals, without trailing zeros. */
  found: string | null;
  /** `a quantity` where any would do and none stands there. */
  expected: string | null;
}

const COUNTERS = [
  'received_quantity',
  'invoiced_quantity',
  'cancelled_quantity',
  'open_quantity',
] as const;
type Counter = (typeof COUNTERS)[number];

/**
 * Every line that is not deleted, with its counters as they stand and, as `want_…`, as they should.
 * What is received is summed here from the lines of the posted receipts. A reversed receipt is not
 * `posted`. PostgreSQL does the arithmetic on `numeric`, and the answers are text.
 */
const LINES = `
  with received as (
    select rl.order_line_id, sum(rl.quantity) as quantity
      from tenant.rt_purchase_receipt_line rl
      join tenant.rt_purchase_receipt r on r.tenant_id = rl.tenant_id and r.id = rl.receipt_id
     where rl.tenant_id = $1::uuid and rl.deleted_at is null
       and r.deleted_at is null and r.status = 'posted'
     group by rl.order_line_id
  )
  select l.id, l.order_id, o.status,
         trim_scale(l.quantity)::text as quantity,
         trim_scale(l.received_quantity)::text as received_quantity,
         trim_scale(l.invoiced_quantity)::text as invoiced_quantity,
         trim_scale(l.cancelled_quantity)::text as cancelled_quantity,
         trim_scale(l.open_quantity)::text as open_quantity,
         trim_scale(coalesce(s.quantity, 0))::text as want_received_quantity,
         case when o.status <> 'draft' then
           trim_scale(greatest(0, coalesce(l.quantity, 0) - l.cancelled_quantity
                                  - coalesce(s.quantity, 0)))::text
         end as want_open_quantity
    from tenant.rt_purchase_order_line l
    join tenant.rt_purchase_order o on o.tenant_id = l.tenant_id and o.id = l.order_id
    left join received s on s.order_line_id = l.id
   where l.tenant_id = $1::uuid and l.deleted_at is null
   order by l.order_id, l.position, l.id`;

type StoredLine = Record<Counter, string | null> & {
  id: string;
  order_id: string;
  status: string;
  quantity: string | null;
  want_received_quantity: string;
  want_open_quantity: string | null;
};

/** A stored line as the rules take it, but for what is received: that is the sum of the receipts. */
const ruleLine = (row: StoredLine): OrderLine => ({
  id: row.id,
  description: null,
  quantity: Number(row.quantity ?? 0),
  unitPrice: null,
  discountPercent: null,
  received: Number(row.want_received_quantity),
  invoiced: Number(row.invoiced_quantity),
  cancelled: Number(row.cancelled_quantity),
});

/** Whether the rules can count with a stored value; `NaN`, which the columns take, is none. */
const counts = (value: string | null): boolean => {
  try {
    parseQty(Number(value ?? 0));
    return true;
  } catch {
    return false;
  }
};

/**
 * What the counters of the tenant's orders and order lines have other than they should (KP3). A value
 * that is no quantity is named at its line, and the states of its order are not asked: they are
 * worked out from it.
 */
export function orderDifferences(tenantId: string): Promise<Difference[]> {
  return asOwner(tenantId, async (c) => {
    const differences: Difference[] = [];
    const lines = await c.query<StoredLine>(LINES, [tenantId]);
    /** The orders with a value the rules would throw at. */
    const broken = new Set<string>();
    for (const row of lines) {
      if (!counts(row.want_received_quantity)) broken.add(row.order_id);
      for (const column of ['quantity', 'invoiced_quantity', 'cancelled_quantity'] as const) {
        if (row.status === 'draft' || counts(row[column])) continue;
        broken.add(row.order_id);
        differences.push({
          table: 'rt_purchase_order_line',
          id: row.id,
          column,
          found: row[column],
          expected: 'a quantity',
        });
      }
      // A draft has moved nothing, so its counters are 0; a posted receipt on it shows as a received
      // quantity that is 0 and not the sum. Of a placed order's four, receipts and the line give two.
      const want: Partial<Record<Counter, string | null>> =
        row.status === 'draft'
          ? {
              received_quantity: row.received_quantity === '0' ? row.want_received_quantity : '0',
              invoiced_quantity: '0',
              cancelled_quantity: '0',
              open_quantity: null,
            }
          : {
              received_quantity: row.want_received_quantity,
              open_quantity: row.want_open_quantity,
            };
      for (const column of COUNTERS) {
        const expected = want[column];
        if (expected === undefined || expected === row[column]) continue;
        // Nothing can be asked of an open quantity that a cancelled one of `NaN` leaves.
        if (column === 'open_quantity' && expected === 'NaN') continue;
        differences.push({
          table: 'rt_purchase_order_line',
          id: row.id,
          column,
          found: row[column],
          expected,
        });
      }
    }
    const orders = await c.query<{
      id: string;
      receipt_state: string | null;
      invoice_state: string | null;
    }>(
      `select id, receipt_state, invoice_state from tenant.rt_purchase_order
        where tenant_id = $1::uuid and status = 'posted' and deleted_at is null order by id`,
      [tenantId],
    );
    for (const order of orders) {
      if (broken.has(order.id)) continue;
      const states = orderStates(lines.filter((l) => l.order_id === order.id).map(ruleLine));
      for (const [column, expected] of [
        ['receipt_state', states.receiptState],
        ['invoice_state', states.invoiceState],
      ] as const) {
        if (order[column] === expected) continue;
        differences.push({
          table: 'rt_purchase_order',
          id: order.id,
          column,
          found: order[column],
          expected,
        });
      }
    }
    return differences;
  });
}

/** Fails with the differences of `orderDifferences`. */
export async function expectConsistentOrders(tenantId: string): Promise<void> {
  expect(await orderDifferences(tenantId)).toEqual([]);
}

/** The types of the rows, their owner and who posted: given, or those of a workspace, its admin. */
type ReceiptMaker =
  | { receiptTypeId: string; receiptLineTypeId: string; userId: string }
  | { workspace: PurchasingWorkspace };
export type ReceiptFacts = ReceiptMaker & {
  /** Default: the order's date. */
  date?: string;
  /** Default: one of its own that no series gives. */
  number?: string;
};
const makerOf = (facts: ReceiptFacts) => {
  if (!('workspace' in facts)) return facts;
  const { types, ws } = facts.workspace;
  return {
    receiptTypeId: types.receipt.id,
    receiptLineTypeId: types.receiptLine.id,
    userId: ws.members.admin.userId,
  };
};

/**
 * A posted receipt of an order, with the counters and header states it causes, in one transaction;
 * what the product would refuse (`receiptIssues`, an order that is not placed or is closed) is
 * thrown and nothing is written. It writes no history, link or audit row and does not ask for a
 * closed period.
 */
export function insertPostedReceipt(
  tenantId: string,
  orderId: string,
  lines: { orderLineId: string; quantity: number }[],
  more: ReceiptFacts,
): Promise<{ id: string; lineIds: string[] }> {
  const maker = makerOf(more);
  return asOwner(
    tenantId,
    async (c) => {
      const [order] = await c.query<{ order_date: string | null }>(
        `select order_date::text as order_date from tenant.rt_purchase_order
          where tenant_id = $1::uuid and id = $2::uuid and status = 'posted'
            and closed_at is null and deleted_at is null
            for update`,
        [tenantId, orderId],
      );
      if (order === undefined) {
        throw new Error(`insertPostedReceipt: ${orderId} is no placed, open order`);
      }
      const stored = await c.query<Record<Counter, string | null> & Record<string, string | null>>(
        `select id, description, quantity::text as quantity,
                received_quantity::text as received_quantity,
                invoiced_quantity::text as invoiced_quantity,
                cancelled_quantity::text as cancelled_quantity
           from tenant.rt_purchase_order_line
          where tenant_id = $1::uuid and order_id = $2::uuid and deleted_at is null
            for update`,
        [tenantId, orderId],
      );
      const orderLines = stored.map(
        (row): OrderLine => ({
          id: String(row.id),
          description: row.description ?? null,
          quantity: Number(row.quantity),
          unitPrice: null,
          discountPercent: null,
          received: Number(row.received_quantity),
          invoiced: Number(row.invoiced_quantity),
          cancelled: Number(row.cancelled_quantity),
        }),
      );
      const receiptLines = lines.map((line): ReceiptLine & { quantity: number } => ({
        id: newId(),
        ...line,
      }));
      const date = more.date ?? order.order_date;
      const issues = receiptIssues(date, receiptLines, orderLines);
      if (issues.length > 0) {
        const said = issues.map((i) => `${i.path}: ${i.code}`).join(', ');
        throw new Error(`insertPostedReceipt: ${said}`);
      }
      const changed = afterReceipt(orderLines, receiptLines);
      const states = orderStates(orderLines, changed);

      const id = newId();
      await c.query(
        `insert into tenant.rt_purchase_receipt
           (tenant_id, id, type_id, owner_id, created_by, updated_by, status, number,
            legal_entity_id, order_id, supplier_id, receipt_date, warehouse_id, posted_at, posted_by)
         select tenant_id, $3::uuid, $4::uuid, $5::uuid, $5::uuid, $5::uuid, 'posted', $6,
            legal_entity_id, id, supplier_id, $7::date, warehouse_id, now(), $5::uuid
           from tenant.rt_purchase_order where tenant_id = $1::uuid and id = $2::uuid`,
        [
          tenantId,
          orderId,
          id,
          maker.receiptTypeId,
          maker.userId,
          more.number ?? `SQL-${newId()}`,
          date,
        ],
      );
      for (const [index, line] of receiptLines.entries()) {
        await c.query(
          `insert into tenant.rt_purchase_receipt_line
             (tenant_id, id, type_id, owner_id, created_by, updated_by, receipt_id, position,
              order_line_id, quantity, product_id, description, unit)
           select tenant_id, $3::uuid, $4::uuid, $5::uuid, $5::uuid, $5::uuid, $6::uuid,
              $7::numeric, id, $8::numeric, product_id, description, unit
             from tenant.rt_purchase_order_line where tenant_id = $1::uuid and id = $2::uuid`,
          [
            tenantId,
            line.orderLineId,
            line.id,
            maker.receiptLineTypeId,
            maker.userId,
            id,
            String(index + 1),
            String(line.quantity),
          ],
        );
      }
      for (const [lineId, counters] of changed) {
        await c.query(
          `update tenant.rt_purchase_order_line
              set received_quantity = $3::numeric, open_quantity = $4::numeric,
                  version = version + 1, updated_at = now(), updated_by = $5::uuid
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tenantId, lineId, String(counters.received), String(counters.open), maker.userId],
        );
      }
      await c.query(
        `update tenant.rt_purchase_order
            set receipt_state = $3, invoice_state = $4,
                version = version + 1, updated_at = now(), updated_by = $5::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tenantId, orderId, states.receiptState, states.invoiceState, maker.userId],
      );
      return { id, lineIds: receiptLines.map((line) => line.id) };
    },
    true,
  );
}

// ---------- a workspace ----------

/** A role of the template, by its key. */
export function templateRole(
  key: 'admin' | 'purchasing' | 'finance' | 'viewer' | 'sales',
): RoleDef {
  const { id, body } = objectOf('role', key);
  const { grants, rules } = body as Pick<RoleDef, 'grants' | 'rules'>;
  return { id, grants, rules };
}

/** The id of a field of a type by its key. */
export function fieldId(type: RecordTypeDef, key: string): string {
  const found = type.fields.find((f) => f.key === key);
  if (found === undefined) throw new Error(`${type.key} has no field ${key}`);
  return found.id;
}
/** Values by field key as the store takes them, by field id. */
export const valuesOf = (type: RecordTypeDef, values: ValuesPatch): ValuesPatch =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [fieldId(type, key), value]));

/**
 * The template's role `admin` as a role of its own that hides fields (by type and key) and, with
 * `rules`, has another rule on a type; null takes the rule away.
 */
export function adminWithout(
  types: PurchasingTypes,
  hidden: Partial<Record<DocumentKind, string[]>>,
  rules: Partial<Record<DocumentKind, RoleDef['rules'][string] | null>> = {},
): RoleDef {
  const role = structuredClone(templateRole('admin'));
  for (const [kind, rule] of Object.entries(rules) as [
    DocumentKind,
    RoleDef['rules'][string] | null,
  ][]) {
    if (rule === null) delete role.rules[types[kind].id];
    // A copy: what is hidden below is not written into the caller's rule.
    else role.rules[types[kind].id] = structuredClone(rule);
  }
  for (const [kind, keys] of Object.entries(hidden) as [DocumentKind, string[]][]) {
    const rule = role.rules[types[kind].id];
    if (!rule) throw new Error(`the role has no rule on ${kind}`);
    const fields = keys.map((key) => [fieldId(types[kind], key), 'hidden' as const]);
    rule.fields = { ...rule.fields, ...Object.fromEntries(fields) };
  }
  return { ...role, id: newId() };
}

/** The features `purchasingWorkspace` grants. */
const GRANTED = ['purchasing.orders', 'money.entities'] as const;

export interface PurchasingWorkspace {
  ws: Workspace;
  /** What the functions of `src/purchasing` are called with; the member `admin` acts. */
  admin: PurchasingContext;
  /** The purchasing types of the published template. */
  types: PurchasingTypes;
  /** The first entity, the default one: it can never be archived. */
  entity: LegalEntity;
  /** One more entity, Swedish unless `over` says otherwise. */
  addEntity: (over?: Partial<EntityInput>) => Promise<LegalEntity>;
  /** A company marked as a supplier, ordered from in SEK. */
  supplier: string;
  /** Two products of 60.00 and 95.00 SEK that name the supplier. */
  products: [string, string];
}

/**
 * What a member who holds `role` calls the functions of `src/purchasing` with, on the configuration
 * as it is published now.
 */
export async function memberOf(ws: Workspace, role: RoleDef, db: TenantDb = ws.db) {
  const schema = toSchemaView(effectiveConfig(await loadConfigInput(ws.tenantId)));
  const actor = {
    userId: ws.members.admin.userId,
    staffId: null,
    requestId: 'test.purchasing',
  };
  const policy = buildAccessPolicy([role], { id: actor.userId });
  return purchasingContext({
    db,
    actor,
    tenant: { id: ws.tenantId, name: 'Workspace AB' },
    limits: {},
    schema,
    policy,
    store: createRecordStore({ db, schema, policy, actor }),
    features: GRANTED,
  });
}

/**
 * A tenant on the published CRM template with `purchasing.orders` and `money.entities` on, one legal
 * entity, a supplier and two products; `extra` objects of the tenant's own are published with it.
 */
export async function purchasingWorkspace(
  extra: ConfigObject[] = [],
): Promise<PurchasingWorkspace> {
  const ws = await crmWorkspace('standard', extra);
  await overrideFeatures(ws.tenantId, Object.fromEntries(GRANTED.map((key) => [key, true])));
  const admin = await memberOf(ws, templateRole('admin'));
  const types = requirePurchasingTypes(admin.schema);
  let made = 0;
  const addEntity: PurchasingWorkspace['addEntity'] = (over = {}) => {
    made += 1;
    return createEntity(admin, {
      code: `E${made}`,
      name: `Entity ${made}`,
      baseCurrency: 'SEK',
      country: 'SE',
      ...over,
    });
  };
  const entity = await addEntity();
  const make = async (type: RecordTypeDef, values: ValuesPatch) =>
    (await admin.store.create(type.id, { values: valuesOf(type, values) })).id;
  const supplier = await make(types.supplier, {
    name: 'Supplier AB',
    is_supplier: true,
    supplier_currency: 'SEK',
  });
  const product = (name: string, amount: number) =>
    make(types.product, {
      name,
      unit: 'C62',
      purchase_price: { amount, currency: 'SEK' },
      default_supplier: supplier,
    });
  const products: [string, string] = [await product('Paper', 6000), await product('Ink', 9500)];
  return { ws, admin, types, entity, addEntity, supplier, products };
}

/** The date of the orders and receipts of `documentMaker`. */
export const ORDERED = '2026-06-15';

export type DocumentKind = 'order' | 'orderLine' | 'receipt' | 'receiptLine';
export interface DocumentMaker {
  make: (kind: DocumentKind, values: ValuesPatch) => Promise<string>;
  /** A draft order with these lines, in this order: ten pieces of 60.00 SEK each unless told else. */
  order: (header?: ValuesPatch, lines?: ValuesPatch[]) => Promise<{ id: string; lines: string[] }>;
  /** A draft receipt of an order: a quantity by the order line. */
  receipt: (order: string, lines: [string, number][]) => Promise<{ id: string; lines: string[] }>;
  /** Changes values of a record as it stands. */
  change: (kind: DocumentKind, id: string, values: ValuesPatch) => Promise<void>;
  remove: (kind: DocumentKind, id: string) => Promise<void>;
}

/** Makes the drafts of a test through the store of `as`, the admin's unless told otherwise. */
export function documentMaker(w: PurchasingWorkspace, as = w.admin): DocumentMaker {
  const { store } = as;
  const { types } = w;
  const make: DocumentMaker['make'] = async (kind, values) =>
    (await store.create(types[kind].id, { values: valuesOf(types[kind], values) })).id;
  const versionOf = async (kind: DocumentKind, id: string) =>
    (await store.get(types[kind].id, id)).version;
  return {
    make,
    order: async (header = {}, lines = [{}]) => {
      const id = await make('order', {
        legal_entity: w.entity.id,
        supplier: w.supplier,
        order_date: ORDERED,
        currency: 'SEK',
        ...header,
      });
      const made: string[] = [];
      for (const [i, values] of lines.entries()) {
        const line = {
          order: id,
          position: i + 1,
          product: w.products[0],
          description: 'Paper',
          quantity: 10,
          unit: 'C62',
          unit_price: { amount: 6000, currency: 'SEK' },
          ...values,
        };
        made.push(await make('orderLine', line));
      }
      return { id, lines: made };
    },
    receipt: async (order, lines) => {
      const id = await make('receipt', { order, receipt_date: ORDERED });
      const made: string[] = [];
      for (const [i, [order_line, quantity]] of lines.entries()) {
        made.push(
          await make('receiptLine', { receipt: id, position: i + 1, order_line, quantity }),
        );
      }
      return { id, lines: made };
    },
    change: async (kind, id, values) => {
      const expectedVersion = await versionOf(kind, id);
      await store.update(types[kind].id, id, {
        expectedVersion,
        values: valuesOf(types[kind], values),
      });
    },
    remove: async (kind, id) => {
      await store.remove(types[kind].id, id, { expectedVersion: await versionOf(kind, id) });
    },
  };
}

// ---------- stored rows, and what only the system does ----------

/** The stored columns of a row. */
export type Stored = Record<string, unknown> & { id: string; version: number };
export const storedOrder = async (tenantId: string, id: string): Promise<Stored> => {
  const [found] = await asOwner(tenantId, (c) =>
    c.query<{ row: Stored }>(
      `select to_jsonb(r) as row from tenant.rt_purchase_order r
        where r.tenant_id = $1::uuid and r.id = $2::uuid`,
      [tenantId, id],
    ),
  );
  if (!found) throw new Error(`no order ${id}`);
  return found.row;
};
/** The live lines of an order, by position and then id. */
export const storedLines = async (tenantId: string, id: string): Promise<Stored[]> => {
  const rows = await asOwner(tenantId, (c) =>
    c.query<{ row: Stored }>(
      `select to_jsonb(r) as row from tenant.rt_purchase_order_line r
        where r.tenant_id = $1::uuid and r.order_id = $2::uuid and r.deleted_at is null
        order by r.position, r.id`,
      [tenantId, id],
    ),
  );
  return rows.map(({ row }) => row);
};
const RECEIPTS = `
  select to_jsonb(r) as header,
         coalesce((select jsonb_agg(to_jsonb(l) order by l.position, l.id)
                     from tenant.rt_purchase_receipt_line l
                    where l.tenant_id = r.tenant_id and l.receipt_id = r.id
                      and l.deleted_at is null), '[]') as lines
    from tenant.rt_purchase_receipt r
   where r.tenant_id = $1::uuid`;
export interface StoredReceipt {
  header: Stored;
  /** By position and then id. */
  lines: Stored[];
}
/** The receipts of an order that are not deleted, by id. */
export const storedReceipts = (tenantId: string, order: string): Promise<StoredReceipt[]> =>
  asOwner(tenantId, (c) =>
    c.query<StoredReceipt & Record<string, unknown>>(
      `${RECEIPTS} and r.order_id = $2::uuid and r.deleted_at is null order by r.id`,
      [tenantId, order],
    ),
  );
/** One receipt, a deleted one too. */
export async function storedReceipt(tenantId: string, id: string): Promise<StoredReceipt> {
  const [found] = await asOwner(tenantId, (c) =>
    c.query<StoredReceipt & Record<string, unknown>>(`${RECEIPTS} and r.id = $2::uuid`, [
      tenantId,
      id,
    ]),
  );
  if (!found) throw new Error(`no receipt ${id}`);
  return found;
}

/** `count` lines of 1.00 SEK on a draft, planted after the lines it has: the store takes one at a time. */
export async function plantLines(
  w: PurchasingWorkspace,
  orderId: string,
  count: number,
): Promise<void> {
  await asOwner(
    w.ws.tenantId,
    (c) =>
      c.query(
        `insert into tenant.rt_purchase_order_line
           (tenant_id, id, type_id, order_id, position, description, quantity, unit_price,
            unit_price_currency)
         select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, n, 'Line', 1, 100, 'SEK'
           from generate_series(100, 99 + $4::int) n`,
        [w.ws.tenantId, w.types.orderLine.id, orderId, count],
      ),
    true,
  );
}

/** mulberry32: a 32-bit seeded generator of numbers in [0, 1) (from @erp/tax's tests). */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A document planted by SQL, at version 1, and its lines in the order they were given. */
export interface Planted {
  id: string;
  lines: string[];
}
/** Plants documents and their lines, each kind in one statement; the rows carry their columns. */
async function plantDocuments(
  { ws, types }: PurchasingWorkspace,
  kind: 'order' | 'receipt',
  columnsOf: { document: string; line: string },
  documents: Record<string, unknown>[],
  lines: Record<string, unknown>[],
): Promise<void> {
  const insert = (table: string, given: string) => {
    const names = given
      .split(',')
      .map((column) => column.trim().split(' ')[0])
      .join(', ');
    return `insert into tenant.${table}
        (tenant_id, type_id, owner_id, created_by, updated_by, ${names})
      select $1::uuid, $2::uuid, $3::uuid, $3::uuid, $3::uuid, ${names}
        from jsonb_to_recordset($4::jsonb) as d(${given})`;
  };
  const owner = ws.members.admin.userId;
  const lineType = kind === 'order' ? types.orderLine : types.receiptLine;
  await asOwner(
    ws.tenantId,
    async (c) => {
      const table = `rt_purchase_${kind}`;
      const rows = (type: string, given: unknown) => [
        ws.tenantId,
        type,
        owner,
        JSON.stringify(given),
      ];
      await c.query(insert(table, columnsOf.document), rows(types[kind].id, documents));
      await c.query(insert(`${table}_line`, columnsOf.line), rows(lineType.id, lines));
    },
    true,
  );
}

/**
 * `count` draft orders in SEK, each with a line at 60.00 for each of `quantities`, planted in one
 * transaction where the store takes one record at a time. The lines take `products` in turn.
 */
export async function plantOrders(
  w: PurchasingWorkspace,
  count: number,
  quantities: readonly number[],
  { entity = w.entity.id, products = w.products }: { entity?: string; products?: string[] } = {},
): Promise<Planted[]> {
  const made = Array.from({ length: count }, () => ({
    id: newId(),
    lines: quantities.map(() => newId()),
  }));
  await plantDocuments(
    w,
    'order',
    {
      document: 'id uuid, legal_entity_id uuid, supplier_id uuid, order_date date, currency text',
      line:
        'id uuid, order_id uuid, position numeric, product_id uuid, description text, ' +
        'quantity numeric, unit text, unit_price bigint, unit_price_currency text',
    },
    made.map(({ id }) => ({
      id,
      legal_entity_id: entity,
      supplier_id: w.supplier,
      order_date: ORDERED,
      currency: 'SEK',
    })),
    made.flatMap(({ id, lines }) =>
      lines.map((line, i) => ({
        id: line,
        order_id: id,
        position: i + 1,
        product_id: products[i % products.length],
        description: `Line ${i + 1}`,
        quantity: quantities[i],
        unit: 'C62',
        unit_price: 6000,
        unit_price_currency: 'SEK',
      })),
    ),
  );
  return made;
}

/** Draft receipts planted in one transaction: each of an order, with a quantity by order line. */
export async function plantReceipts(
  w: PurchasingWorkspace,
  receipts: readonly { order: string; lines: readonly (readonly [string, number])[] }[],
): Promise<Planted[]> {
  const made = receipts.map(({ lines }) => ({ id: newId(), lines: lines.map(() => newId()) }));
  await plantDocuments(
    w,
    'receipt',
    {
      document: 'id uuid, order_id uuid, receipt_date date',
      line: 'id uuid, receipt_id uuid, position numeric, order_line_id uuid, quantity numeric',
    },
    receipts.map(({ order }, i) => ({
      id: made[i]?.id,
      order_id: order,
      receipt_date: ORDERED,
    })),
    receipts.flatMap(({ lines }, i) =>
      lines.map(([order_line_id, quantity], n) => ({
        id: made[i]?.lines[n],
        receipt_id: made[i]?.id,
        position: n + 1,
        order_line_id,
        quantity,
      })),
    ),
  );
  return made;
}

/**
 * A draft order placed as a placing leaves it, by the system's own writes under the order's lock;
 * `over` are further system columns of the header, by column.
 */
export async function placeBySystem(
  w: PurchasingWorkspace,
  id: string,
  over: Record<string, FieldValue | null> = {},
): Promise<void> {
  const { order, orderLine } = w.types;
  const { actor, schema } = w.admin;
  await commitChange(w.ws.db, {
    actor,
    action: 'test.place',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const c: SystemCtx = { tx, schema, actor };
      if ((await lockDocument(c, order.id, id)) === null) throw new Error(`no order ${id}`);
      const parent = columns(orderLine).order_id as string;
      const lines = await readChildren(c, orderLine.id, parent, id);
      await writeSystemRows(
        c,
        orderLine.id,
        lines.map((line) => {
          const open_quantity = cellsOf(orderLine, line).number('quantity');
          return { id: line.id, values: valuesByField(orderLine, { open_quantity }) };
        }),
      );
      const header = {
        status: 'posted',
        number: `PO-${id}`,
        receipt_state: 'none',
        invoice_state: 'none',
        posted_at: `${ORDERED}T10:00:00.000Z`,
        posted_by: actor.userId,
        ...over,
      };
      await writeSystemColumns(c, order.id, id, valuesByField(order, header));
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.place', payload: {} }],
  });
}

/**
 * Every version of the order, of its lines and of its receipts with theirs in the history has exactly
 * one `record.*` event, and no event tells of another version. Only for an order whose every write emitted one: not for
 * planted rows, nor after `placeBySystem`.
 */
export async function expectEventPerVersion(tenantId: string, id: string): Promise<void> {
  const rows = await asOwner(tenantId, (c) =>
    c.query<{ record: string; history: string[]; events: string[] }>(
      `with r as (
         select o.id from tenant.rt_purchase_order o
          where o.tenant_id = $1::uuid and o.id = $2::uuid
         union all
         select l.id from tenant.rt_purchase_order_line l
          where l.tenant_id = $1::uuid and l.order_id = $2::uuid
         union all
         select g.id from tenant.rt_purchase_receipt g
          where g.tenant_id = $1::uuid and g.order_id = $2::uuid
         union all
         select l.id from tenant.rt_purchase_receipt_line l
           join tenant.rt_purchase_receipt g on g.tenant_id = l.tenant_id and g.id = l.receipt_id
          where l.tenant_id = $1::uuid and g.order_id = $2::uuid
       ), o as (
         select topic, payload from tenant.outbox where tenant_id = $1::uuid
         union all
         select topic, payload from tenant.outbox_v2 where tenant_id = $1::uuid
       )
       select r.id::text as record,
              array(select v.action || 'd ' || v.version from tenant.record_versions v
                     where v.tenant_id = $1::uuid and v.record_id = r.id
                     order by v.version) as history,
              array(select substr(o.topic, 8) || ' ' || (o.payload ->> 'version')
                      from o where o.topic like 'record.%' and o.payload ->> 'id' = r.id::text
                     order by (o.payload ->> 'version')::int) as events
         from r order by r.id`,
      [tenantId, id],
    ),
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const { record, history, events } of rows) expect(events, record).toEqual(history);
}

/**
 * What a command could leave in the logs of a workspace: how many rows, and the numbers taken. Not
 * the pointers of `jobs.due`: only the dispatcher reads them, another file's cron may take them
 * meanwhile, and the write path writes one with each event, which is counted.
 */
export async function leftIn(tenantId: string): Promise<unknown> {
  const [left] = await asOwner(tenantId, (c) =>
    c.query(
      `select (select count(*) from tenant.command_log where tenant_id = $1::uuid)::int as commands,
              (select count(*) from tenant.audit_log where tenant_id = $1::uuid)::int
                + (select count(*) from tenant.audit_log_v2 where tenant_id = $1::uuid)::int as audit,
              (select count(*) from tenant.outbox where tenant_id = $1::uuid)::int
                + (select count(*) from tenant.outbox_v2 where tenant_id = $1::uuid)::int as events,
              (select count(*) from tenant.change_log where tenant_id = $1::uuid)::int as changes,
              (select count(*) from tenant.record_versions
                where tenant_id = $1::uuid)::int as versions,
              (select coalesce(sum(next_value), 0) from tenant.record_counter_scopes
                where tenant_id = $1::uuid)::text as numbers`,
      [tenantId],
    ),
  );
  return left;
}

/**
 * Everything a refused or repeated command could leave of the order `id`, of its receipts and of its
 * workspace.
 */
export async function traces(tenantId: string, id: string): Promise<unknown> {
  return {
    left: await leftIn(tenantId),
    header: await storedOrder(tenantId, id),
    lines: await storedLines(tenantId, id),
    receipts: await storedReceipts(tenantId, id),
  };
}

/** The audit rows of the kind `purchasing.*` about the record `id`, the oldest first. */
export const purchasingAudit = (tenantId: string, id: string) =>
  asOwner(tenantId, (c) =>
    c.query<{ action: string; actor: string | null; detail: Record<string, unknown> }>(
      `select action, actor_user_id::text as actor, detail
         from (select tenant_id, at, id, action, actor_user_id, object_id, detail
                 from tenant.audit_log
               union all
               select tenant_id, at, id, action, actor_user_id, object_id, detail
                 from tenant.audit_log_v2) a
        where tenant_id = $1::uuid and object_id = $2 
          and (action like 'purchasing.order.%' or action like 'purchasing.receipt.%')
        order by at, id`,
      [tenantId, id],
    ),
  );

/** The events `purchasing.order.*` (or of receipts) about the document `id`, with their payloads. */
export const orderEvents = (tenantId: string, id: string, kind: 'order' | 'receipt' = 'order') =>
  asOwner(tenantId, (c) =>
    c.query<{ topic: string; payload: Record<string, unknown> }>(
      `select topic, payload
         from (select tenant_id, created_at, id, topic, payload from tenant.outbox
               union all
               select tenant_id, created_at, id, topic, payload from tenant.outbox_v2) o
        where tenant_id = $1::uuid and topic like $3 and payload ->> 'id' = $2
        order by created_at, id`,
      [tenantId, id, `purchasing.${kind}.%`],
    ),
  );

/** Places the draft `id` through `placeOrder`, at the version it has now unless told otherwise. */
export async function place(
  ctx: PurchasingContext,
  id: string,
  over: Partial<PlaceInput> = {},
): Promise<RecordRow> {
  const expectedVersion = over.expectedVersion ?? (await storedOrder(ctx.tenant.id, id)).version;
  return placeOrder(ctx, { id, commandId: newId(), ...over, expectedVersion });
}

// ---------- receipts ----------

/** Makes the draft of a receipt of everything open on the order, on the day `ORDERED`. */
export const fromOrder = async (
  ctx: PurchasingContext,
  orderId: string,
  commandId: string = newId(),
): Promise<string> =>
  (await receiptFromOrder(ctx, { orderId, commandId }, new Date(`${ORDERED}T10:00:00Z`))).id;

/** Posts the draft receipt `id`, at the version it has now unless told otherwise. */
export async function postDraft(
  ctx: PurchasingContext,
  id: string,
  over: Partial<PostReceiptInput> = {},
): Promise<RecordRow> {
  const expectedVersion =
    over.expectedVersion ?? (await storedReceipt(ctx.tenant.id, id)).header.version;
  return postReceipt(ctx, { id, commandId: newId(), ...over, expectedVersion });
}

export const reversed = (
  ctx: PurchasingContext,
  id: string,
  commandId: string = newId(),
): Promise<RecordRow> => reverseReceipt(ctx, { id, commandId });

type Columns = Parameters<typeof valuesByField>[1];
/** Writes system columns of one line and of its order, as the system does it for another document. */
export async function bySystem(
  w: PurchasingWorkspace,
  id: string,
  line: string,
  ofLine: Columns,
  ofOrder: Columns,
): Promise<void> {
  const { order, orderLine } = w.types;
  const { actor, schema } = w.admin;
  await commitChange(w.ws.db, {
    actor,
    action: 'test.system',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const c: SystemCtx = { tx, schema, actor };
      await lockDocument(c, order.id, id);
      await writeSystemRows(c, orderLine.id, [
        { id: line, values: valuesByField(orderLine, ofLine) },
      ]);
      await writeSystemColumns(c, order.id, id, valuesByField(order, ofOrder));
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.system', payload: {} }],
  });
}
/** What an invoice will write (track T17I): the quantity of the line and the state of the order. */
export const invoiceBySystem = (
  w: PurchasingWorkspace,
  id: string,
  line: string,
  quantity: number,
  state: 'partial' | 'full',
): Promise<void> =>
  bySystem(w, id, line, { invoiced_quantity: quantity }, { invoice_state: state });

/** The admin, who reads only the lines `Paper` of an order. */
export const paperOnly = ({ types }: PurchasingWorkspace): RoleDef => {
  const root = {
    op: 'eq',
    left: { field: fieldId(types.orderLine, 'description') },
    right: { value: 'Paper' },
  };
  const shown = { read: { allow: true, when: { v: 1, root } } };
  return adminWithout(types, {}, { orderLine: shown as RoleDef['rules'][string] });
};

/** A unit of a workspace; archived on demand. */
export async function unitIn(tenant: string, archived = false): Promise<string> {
  const id = newId();
  await asOwner(
    tenant,
    (c) =>
      c.query(
        `insert into tenant.org_units (tenant_id, id, kind, name, archived_at)
         values ($1::uuid, $2::uuid, 'warehouse', '{"en":"Store"}',
                 case when $3::boolean then now() end)`,
        [tenant, id, archived],
      ),
    true,
  );
  return id;
}

/**
 * A tenant without a template, so without the purchasing types, whose one member may do everything
 * and has the feature `purchasing.orders`.
 */
export async function plainWorkspace(): Promise<{
  tenantId: string;
  host: string;
  session: TestSession;
}> {
  const email = `${unique('plain')}@example.test`;
  const { tenantId, host, users } = await seedTenant({
    subdomain: unique('plain'),
    plan: 'standard',
    users: [email],
  });
  const role = newId();
  const actor = { userId: null, staffId: null, requestId: 'test.purchasing' };
  const db = getTenantDb(tenantId);
  const body = { name: { en: 'All' }, grants: { customize: true }, rules: {} };
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [{ id: role, kind: 'role', key: 'x_all', rev: 1, body } as ConfigObject],
    },
  });
  await setUserRoles(db, actor, users[email] as string, [role]);
  await overrideFeatures(tenantId, { 'purchasing.orders': true });
  return { tenantId, host, session: await signInAs(email, host) };
}

/** Runs `purchasing.recalc` for the order `id` as the runner does for an event that names it. */
export async function recalcAsJob(w: PurchasingWorkspace, id: string): Promise<void> {
  const event = {
    id: newId(),
    topic: `job.${PURCHASING_RECALC_JOB}`,
    payload: { typeId: w.types.order.id, id },
    createdAt: new Date(),
  };
  await recalcOrders({
    job: PURCHASING_RECALC_JOB,
    tenantId: w.ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: w.ws.db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    event,
    idempotencyKey: `${PURCHASING_RECALC_JOB}:${event.id}`,
    commit: (change) => commitChange(w.ws.db, change),
  });
}
