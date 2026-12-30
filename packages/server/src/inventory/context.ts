// What every file of the stock core starts from (design part 16, 4.4 and section 10): the context
// of a call, the stock types of a tenant found by their tables, the field each column is mapped by,
// and what of them the caller may see. A field is found by its column, never by the template's
// field id or key: a tenant may map a column with a field of its own. Only the two fields of the
// product type have no column and are found by key.
//
// Beside it stand the mappings from a stored row to what `@erp/stock` and `plan-input.ts` compute
// with, so that a preview and a posting read a line, a balance, a cost and a rate the same way.
import { type Actor, ForbiddenError, type TenantDb } from '@erp/db';
import { normalizeRate } from '@erp/money';
import type { AccessPolicy, RecordRow, RecordStore, SchemaView } from '@erp/records';
import { ExprError, type ExprNode, evaluator, type Operand, parseExpr } from '@erp/records/expr';
import {
  documentTypeOf,
  effectivePolicy,
  type FieldDef,
  fieldOfColumn,
  type Money,
  type RecordTypeDef,
  type Values,
} from '@erp/records/model';
import { parseQty, parseRate, rateFromUnit, type StockState } from '@erp/stock';
import type { MoveLineValues } from './plan-input.ts';

export interface InventoryCtx {
  db: TenantDb;
  /** The caller's own store: every record a person learns of comes through it. */
  store: RecordStore;
  schema: SchemaView;
  actor: Actor;
  requestId: string;
  /** False for jobs and system callers: no action is checked. */
  person: boolean;
  /** The policy `store` was made with. Required when `person` is true. */
  policy?: AccessPolicy;
}

/** What was asked for is not there for this caller, or the tenant has no stock types. */
export class InventoryNotFound extends Error {
  readonly code = 'NOT_FOUND';
  constructor(readonly reason?: 'inventory_not_installed') {
    super(reason === undefined ? 'inventory: not found' : `inventory: not found: ${reason}`);
    this.name = 'InventoryNotFound';
  }
}

// ---------- types and fields ----------

/** The columns of the stock tables, as `TYPED_TABLES` registers them (a test compares both). */
export const STOCK_COLUMNS = {
  move: [
    ...['kind', 'status', 'number', 'legal_entity_id', 'warehouse_id', 'to_warehouse_id'],
    ...['move_date', 'reason', 'reference', 'note', 'currency', 'exchange_rate', 'total_value'],
    ...['reverses_id', 'source_type_id', 'source_id', 'posted_at', 'posted_by'],
  ],
  line: [
    ...['move_id', 'position', 'product_id', 'quantity', 'counted_quantity', 'unit_cost', 'note'],
    ...['unit', 'expected_quantity', 'quantity_delta', 'value', 'source_line_id', 'given_value'],
  ],
  entry: [
    ...['move_id', 'line_id', 'legal_entity_id', 'warehouse_id', 'product_id', 'entry_date'],
    ...['kind', 'entry_type', 'reason', 'quantity', 'value', 'quantity_after', 'value_after'],
    ...['source_type_id', 'source_id'],
  ],
  balance: [
    ...['warehouse_id', 'legal_entity_id', 'product_id', 'on_hand', 'value', 'average_cost'],
    ...['cost_rate', 'min_quantity', 'below_minimum', 'last_entry_at'],
  ],
  reorder: ['warehouse_id', 'product_id', 'min_quantity', 'reorder_quantity', 'note'],
} as const;
export type StockTypeName = keyof typeof STOCK_COLUMNS;

/** The field id of each column of each stock type. */
export type StockFields = {
  [T in StockTypeName]: Record<(typeof STOCK_COLUMNS)[T][number], string>;
};

export const STOCK_TABLES: Readonly<Record<StockTypeName, string>> = {
  move: 'rt_stock_move',
  line: 'rt_stock_move_line',
  entry: 'rt_stock_entry',
  balance: 'rt_stock_balance',
  reorder: 'rt_stock_reorder',
};

export interface InventoryTypes extends Record<StockTypeName, RecordTypeDef> {
  /** The type the product of a line names. */
  product: RecordTypeDef;
  /** The product's field with the key `kind`, if any; its option `service` marks a service. */
  productKind: FieldDef | null;
  /** The product's money field with the key `standard_cost`, if any: the cost of last resort. */
  productCost: FieldDef | null;
}

/** The option of `productKind` that is never kept in stock. */
export const SERVICE = 'service';

/** The stock types of the tenant; null unless all five and the type of their products are there. */
export function inventoryTypes(schema: SchemaView): InventoryTypes | null {
  const move = documentTypeOf(schema, STOCK_TABLES.move);
  const line = documentTypeOf(schema, STOCK_TABLES.line);
  const entry = documentTypeOf(schema, STOCK_TABLES.entry);
  const balance = documentTypeOf(schema, STOCK_TABLES.balance);
  const reorder = documentTypeOf(schema, STOCK_TABLES.reorder);
  if (!move || !line || !entry || !balance || !reorder) return null;
  const target = fieldOfColumn(line, 'product_id')?.targetTypeId;
  const product = schema.types.find((t) => t.id === target);
  if (!product) return null;
  const own = (key: string, type: FieldDef['type']): FieldDef | null =>
    product.fields.find((f) => f.key === key && f.type === type) ?? null;
  return {
    ...{ move, line, entry, balance, reorder, product },
    productKind: own('kind', 'choice'),
    productCost: own('standard_cost', 'money'),
  };
}

/** `inventoryTypes`, or the refusal every procedure of moves answers without them. */
export function installedTypes(schema: SchemaView): InventoryTypes {
  const types = inventoryTypes(schema);
  if (types === null) throw new InventoryNotFound('inventory_not_installed');
  return types;
}

/** The field id of each column. A type on these tables maps them all (`mapAll` of the registry). */
export function fields(types: InventoryTypes): StockFields {
  const of = (name: StockTypeName): Record<string, string> =>
    Object.fromEntries(
      STOCK_COLUMNS[name].map((column) => {
        const field = fieldOfColumn(types[name], column);
        if (!field) throw new Error(`${types[name].key} maps no field to ${column}`);
        return [column, field.id];
      }),
    );
  return {
    move: of('move'),
    line: of('line'),
    entry: of('entry'),
    balance: of('balance'),
    reorder: of('reorder'),
  } as StockFields;
}

// ---------- what the caller may see ----------

export interface Sight {
  /** Whether the caller may read records of the type at all, and this field of them. */
  sees(type: RecordTypeDef, fieldId: string): boolean;
  /**
   * Whether a record of the type with these values would be one the caller may read. Only a rule
   * that names no other field can be answered; for every other one the answer is false. So when it
   * is true and the store shows no such record, there is none.
   */
  reads(type: RecordTypeDef, values: Values): boolean;
}

/** The field references of a condition. */
function namedFields(node: ExprNode): string[] {
  const of = (o: Operand): string[] => ('field' in o ? [o.field] : []);
  switch (node.op) {
    case 'and':
    case 'or':
      return node.args.flatMap(namedFields);
    case 'not':
      return namedFields(node.arg);
    case 'empty':
      return of(node.arg);
    case 'in':
    case 'hasAny':
    case 'hasAll':
      return [node.left, ...node.right].flatMap(of);
    default:
      return [node.left, node.right].flatMap(of);
  }
}

/** The sight of the caller of `ctx`, from the policy its store applies. */
export function sightOf(ctx: Pick<InventoryCtx, 'actor' | 'person' | 'policy' | 'schema'>): Sight {
  if (ctx.policy === undefined) {
    if (ctx.person) throw new Error('inventory: a person calls with the policy of their store');
    return { sees: () => true, reads: () => true };
  }
  const policy = effectivePolicy(ctx.policy, ctx.schema);
  const of = (type: RecordTypeDef) => {
    const own = policy.types[type.id] ?? policy.all;
    return own?.read?.allow === true ? own : null;
  };
  type Judge = (values: Values) => boolean;
  const judges = new Map<string, Judge>();
  const judgeOf = (type: RecordTypeDef): Judge => {
    const read = of(type)?.read;
    if (read === undefined) return () => false;
    if (read.when === undefined) return () => read.via === undefined;
    try {
      const when = parseExpr(read.when);
      const named = namedFields(when.root);
      const scope = { user: { id: ctx.actor.userId }, now: new Date().toISOString() };
      const holds = evaluator(when, type, scope);
      return (values) =>
        named.every((id) => Object.hasOwn(values, id)) && holds({ type, row: { values } });
    } catch (error) {
      if (error instanceof ExprError) return () => false;
      throw error;
    }
  };
  return {
    sees: (type, fieldId) => of(type)?.hidden.includes(fieldId) === false,
    reads: (type, values) => {
      const judge = judges.get(type.id) ?? judgeOf(type);
      judges.set(type.id, judge);
      return judge(values);
    },
  };
}

/** The move as the caller may see it; one they may not read is not there. */
export async function readMove(
  ctx: Pick<InventoryCtx, 'store'>,
  types: InventoryTypes,
  id: string,
): Promise<RecordRow> {
  try {
    const row = await ctx.store.get(types.move.id, id);
    if (row !== null) return row;
  } catch (error) {
    if (!(error instanceof ForbiddenError)) throw error;
  }
  throw new InventoryNotFound();
}

// ---------- from rows to what is computed with ----------

/**
 * A line's row as `toPlanLines` takes it. What the row does not show is null: an empty field and
 * one hidden from the caller alike. `productId` is '' without a product.
 */
export function moveLineOf(f: StockFields, row: RecordRow): MoveLineValues {
  const { values } = row;
  return {
    id: row.id,
    productId: (values[f.line.product_id] ?? '') as string,
    quantity: (values[f.line.quantity] ?? null) as number | null,
    countedQuantity: (values[f.line.counted_quantity] ?? null) as number | null,
    unitCost: (values[f.line.unit_cost] ?? null) as Money | null,
  };
}

/** The lines in the order posting plans them: by position, none last, then by id. */
export function inLineOrder(f: StockFields, rows: readonly RecordRow[]): RecordRow[] {
  const at = (row: RecordRow): number => {
    const position = row.values[f.line.position];
    return typeof position === 'number' ? position : Number.POSITIVE_INFINITY;
  };
  return [...rows].sort((a, b) => {
    const [x, y] = [at(a), at(b)];
    if (x !== y) return x - y;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** The state a balance's row holds; a value it does not show is 0, a rate null. */
export function stateOf(f: StockFields, row: RecordRow): StockState {
  const rate = row.values[f.balance.cost_rate];
  return {
    qty: parseQty((row.values[f.balance.on_hand] ?? 0) as number),
    value: BigInt((row.values[f.balance.value] as Money | undefined)?.amount ?? 0),
    rate: typeof rate === 'string' ? parseRate(rate) : null,
  };
}

/** The product's standard cost as a rate, when it is an amount of `base` (design D9); else null. */
export function fallbackRateOf(
  types: InventoryTypes,
  product: RecordRow,
  base: string,
): bigint | null {
  if (types.productCost === null) return null;
  const cost = product.values[types.productCost.id] as Money | undefined | null;
  if (!cost || cost.currency !== base) return null;
  return Number.isSafeInteger(cost.amount) && cost.amount >= 0
    ? rateFromUnit(BigInt(cost.amount))
    : null;
}

/**
 * The rate as the move's field `exchange_rate`, a `number`, gives it back once it is stored. A
 * value is converted with this one, so it can be computed again from what the move holds.
 */
export function rateAsStored(rate: string): string {
  const read = Number(rate);
  const text = String(read);
  return normalizeRate(text.includes('e') ? read.toFixed(12) : text);
}
