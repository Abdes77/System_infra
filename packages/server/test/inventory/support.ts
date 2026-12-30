// Helpers of the stock tests: a CRM workspace of the calling file with `inventory.core` granted,
// two warehouses of one legal entity (`north`, `south`), a third of another (`west`), goods and a
// service; and the rows a case starts from. Drafts and balances are written as raw rows, as they
// would stand after a user or a posting wrote them, so a case can hold what the product would
// refuse. Each file makes its own workspace; nothing here is shared between files.
import type { ConfigObject } from '@erp/config';
import type { Actor, JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { saveOrgUnit } from '@erp/permissions/server';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '@erp/records';
import type { LegalEntity } from '@erp/records/entities';
import { systemPolicy } from '@erp/records/system';
import { inTenant } from '../../../db/test/contract/support.ts';
import { postMoveOutcome } from '../../../db/test/documents/stock-support.ts';
import { DAY, documentWrite, must } from '../../../db/test/documents/support.ts';
import {
  fields,
  type InventoryCtx,
  type InventoryTypes,
  installedTypes,
  type StockFields,
  type StockTypeName,
} from '../../src/inventory/context.ts';
import { saveWarehouse } from '../../src/inventory/warehouses.ts';
import { createEntity, type EntityInput, type MoneyCallContext } from '../../src/money/entities.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

export { DAY };

export interface InventoryWorkspace {
  ws: Workspace;
  schema: SchemaView;
  types: InventoryTypes;
  f: StockFields;
  /** The admin of the workspace, as the functions of `src/inventory` and `src/money` take them. */
  actor: Actor;
  money: MoneyCallContext;
  /** The default entity, in EUR, which `north` and `south` belong to. */
  main: LegalEntity;
  /** Another entity, in SEK, which `west` belongs to. */
  other: LegalEntity;
  north: string;
  south: string;
  west: string;
  /** Goods without a standard cost, and a service. */
  goods: string;
  service: string;
}

export async function inventoryWorkspace(extra: ConfigObject[] = []): Promise<InventoryWorkspace> {
  const ws = await crmWorkspace('standard', extra);
  await overrideFeatures(ws.tenantId, {
    'inventory.core': true,
    'org.units': true,
    'money.entities': true,
  });
  const actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'test.inventory' };
  const money: MoneyCallContext = {
    db: ws.db,
    actor,
    tenant: { id: ws.tenantId, name: 'Stock Co' },
    limits: { 'money.entities': 100 },
  };
  const main = await addEntity({ money }, { baseCurrency: 'EUR' });
  const other = await addEntity({ money }, { baseCurrency: 'SEK' });
  const schema = await defaultSchemaOf(ws.tenantId);
  const types = installedTypes(schema);
  const made = { ws, schema, types, f: fields(types), actor, money, main, other };
  return {
    ...made,
    north: await addWarehouse(made, main.id),
    south: await addWarehouse(made, main.id),
    west: await addWarehouse(made, other.id),
    goods: await addProduct(made, { name: 'Goods' }),
    service: await addProduct(made, { name: 'Service', kind: 'service' }),
  };
}

type Made = Pick<InventoryWorkspace, 'ws' | 'schema' | 'types' | 'actor'>;

let codes = 0;
/** A code no other unit and no other entity of the calling file has. */
const code = (): string => {
  codes += 1;
  return `T${codes}`;
};

export const addEntity = (
  { money }: Pick<InventoryWorkspace, 'money'>,
  over: Partial<EntityInput> = {},
): Promise<LegalEntity> =>
  createEntity(money, { code: code(), name: 'Entity', baseCurrency: 'EUR', ...over });

/** A new warehouse; set up with `entityId`, or not set up when it is null. */
export async function addWarehouse(
  { ws, actor }: Pick<Made, 'ws' | 'actor'>,
  entityId: string | null,
  allowNegative = false,
): Promise<string> {
  const unit = await saveOrgUnit(ws.db, actor, {
    parentId: null,
    kind: 'warehouse',
    code: code(),
    name: { en: 'Warehouse' },
  });
  if (entityId !== null) {
    await saveWarehouse(
      { db: ws.db, actor },
      { orgUnitId: unit.id, legalEntityId: entityId, allowNegative },
    );
  }
  return unit.id;
}

/** A store of the workspace that hides and refuses nothing. */
const systemStore = ({ ws, schema, actor }: Pick<Made, 'ws' | 'schema' | 'actor'>) =>
  createRecordStore({ db: ws.db, schema, policy: systemPolicy(), actor });

/** A new product, goods unless `kind` says otherwise; `standardCost` in minor units of EUR. */
export async function addProduct(
  made: Made,
  over: { name?: string; kind?: 'goods' | 'service'; standardCost?: number } = {},
): Promise<string> {
  const { product, productCost, productKind } = made.types;
  const name = product.fields.find((x) => x.key === 'name')?.id;
  if (!name || !productCost || !productKind) throw new Error('the product misses a field');
  const values: Values = {
    [name]: over.name ?? 'Product',
    [productKind.id]: over.kind ?? 'goods',
  };
  if (over.standardCost !== undefined) {
    values[productCost.id] = { amount: over.standardCost, currency: 'EUR' };
  }
  return (await systemStore(made).create(product.id, { values })).id;
}

// ---------- raw rows ----------

/** Inserts rows of one stock table in one statement; a column one of them has not is null in it. */
async function putRows(
  { ws, types }: Pick<Made, 'ws' | 'types'>,
  name: StockTypeName,
  rows: readonly JsonObject[],
): Promise<void> {
  const { table, id } = types[name];
  const full = rows.map((row) => ({ tenant_id: ws.tenantId, type_id: id, ...row }));
  const columns = [...new Set(full.flatMap((row) => Object.keys(row)))].join(', ');
  await inTenant(
    'admin',
    'tenant',
    ws.tenantId,
    (c) =>
      c.query(
        `insert into tenant.${table} (${columns})
         select ${columns} from jsonb_populate_recordset(null::tenant.${table}, $1::jsonb)`,
        [JSON.stringify(full)],
      ),
    true,
  );
}

/** A committed balance; `value` and `rate` (minor units of one piece) are 0 unless given. */
export async function addBalance(
  w: Pick<InventoryWorkspace, 'ws' | 'types'>,
  of: { warehouse: string; product: string; entity: LegalEntity },
  has: { onHand: string; value?: number; rate?: number | null },
): Promise<void> {
  const currency = of.entity.baseCurrency;
  const rate = has.rate ?? null;
  await putRows(w, 'balance', [
    {
      id: newId(),
      warehouse_id: of.warehouse,
      legal_entity_id: of.entity.id,
      product_id: of.product,
      on_hand: has.onHand,
      value: has.value ?? 0,
      value_currency: currency,
      ...(rate === null
        ? {}
        : {
            average_cost: rate,
            average_cost_currency: currency,
            cost_rate: `${rate}.000000000000`,
          }),
    },
  ]);
}

export interface Draft {
  id: string;
  /** The ids of the lines, in the order they were given. */
  lines: string[];
}

/**
 * A committed draft with the lines, by their columns; the lines get the positions 1, 2, ... The
 * move is a receipt into `north` on `DAY` unless `header` says otherwise.
 */
export async function addDraft(
  w: Pick<InventoryWorkspace, 'ws' | 'types' | 'north'>,
  header: JsonObject,
  lines: readonly JsonObject[],
): Promise<Draft> {
  const id = newId();
  const rows = lines.map((line, i) => ({ id: newId(), move_id: id, position: i + 1, ...line }));
  await putRows(w, 'move', [
    { id, kind: 'receipt', status: 'draft', warehouse_id: w.north, move_date: DAY, ...header },
  ]);
  if (rows.length > 0) await putRows(w, 'line', rows);
  return { id, lines: rows.map((row) => String(row.id)) };
}

/**
 * Posts a draft the way the system does, as raw rows: the figures of each line, the total, then
 * the status. It books nothing.
 */
export async function plantPosted(
  { ws, main }: Pick<InventoryWorkspace, 'ws' | 'main'>,
  draft: Draft,
  stored: { lines: readonly { delta: string; value: number; expected?: string }[]; total: number },
): Promise<void> {
  const currency = main.baseCurrency;
  await inTenant(
    'admin',
    'tenant',
    ws.tenantId,
    async (c) => {
      await documentWrite(c, true);
      for (const [i, line] of stored.lines.entries()) {
        await must(
          c,
          `update tenant.rt_stock_move_line
              set quantity_delta = $2::numeric, value = $3::bigint, value_currency = $4,
                  expected_quantity = $5::numeric
            where id = $1::uuid`,
          [draft.lines[i], line.delta, line.value, currency, line.expected ?? null],
        );
      }
      await must(
        c,
        `update tenant.rt_stock_move set total_value = $2::bigint, total_value_currency = $3
          where id = $1::uuid`,
        [draft.id, stored.total, currency],
      );
      const got = await postMoveOutcome(c, draft.id, main.id);
      if (got !== 'ok') throw new Error(`the move was not posted: ${got}`);
    },
    true,
  );
}

// ---------- callers ----------

/** The context of a job or another system caller: it sees everything. */
export function systemCtx(w: InventoryWorkspace): InventoryCtx {
  const { ws, schema, actor } = w;
  return {
    ...{ db: ws.db, store: systemStore(w), schema, actor },
    requestId: actor.requestId,
    person: false,
  };
}

type ReaderType = StockTypeName | 'product';
/** What a reader may not: `read` false is no right to the type at all; `hidden` are field ids. */
export type ReaderLimits = Partial<
  Record<ReaderType, { read?: AccessRule | false; hidden?: string[] }>
>;

/** A policy that reads every stock type and the product, but for `limits`, and writes nothing. */
export function readerPolicy({ types }: InventoryWorkspace, limits: ReaderLimits): AccessPolicy {
  const no: AccessRule = { allow: false };
  const names: ReaderType[] = ['move', 'line', 'entry', 'balance', 'reorder', 'product'];
  const of = (name: ReaderType): TypePolicy => {
    const { read = { allow: true }, hidden = [] } = limits[name] ?? {};
    const rules = { read: read === false ? no : read, create: no, update: no, delete: no };
    return { ...rules, hidden, readonly: [] };
  };
  return { types: Object.fromEntries(names.map((name) => [types[name].id, of(name)])) };
}

/** The context of a person with `readerPolicy(w, limits)`. */
export function readerCtx(w: InventoryWorkspace, limits: ReaderLimits = {}): InventoryCtx {
  const { ws, schema, actor } = w;
  const policy = readerPolicy(w, limits);
  const store = createRecordStore({ db: ws.db, schema, policy, actor });
  return {
    ...{ db: ws.db, store, schema, actor, policy },
    requestId: actor.requestId,
    person: true,
  };
}
