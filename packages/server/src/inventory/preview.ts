// `inventory.moves.preview` (design part 16, 4.3 and 4.4): what each line of a move the caller may
// read would do to stock and value, and what stands in the way of posting it. It writes nothing and
// locks nothing, so a posting later judges again.
//
// Everything about records comes through the caller's store, and what is computed is computed from
// what that store shows. What the caller may not see is never guessed at and never judged:
//
// - A balance they may not read, or whose quantity is hidden: no quantity on hand, none after, no
//   stock check, and a count, whose effect is the difference to it, has the delta '0'. Whether such
//   a balance exists is not told either: a pair without a readable balance counts as empty only
//   when the caller's rule would show them one (`Sight.reads`).
// - A cost they may not see, or cannot be told: no value, and neither `no_cost` nor `cost_required`
//   for a line whose cost it is. The quantities are planned all the same, with costs of 0
//   (`isBlind`).
//
// Only the warehouse settings, the base currency and the rate are read beside the store: every
// member may list them. A field that is empty is an issue; one that is hidden is not.
import {
  type FieldValue,
  GET_MANY_IDS_MAX,
  LIST_LIMIT_MAX,
  type Money,
  type RecordRow,
  type Values,
} from '@erp/records';
import { getEntity } from '@erp/records/entities';
import {
  formatQty,
  type MoveKind,
  type PlanInput,
  type PlanLine,
  type PlanResult,
  parseQty,
  planMove,
  type StockState,
  stockKey,
} from '@erp/stock';
import { rateSourceFor } from '../money/rates.ts';
import {
  fallbackRateOf,
  fields,
  type InventoryCtx,
  type InventoryTypes,
  inLineOrder,
  installedTypes,
  moveLineOf,
  rateAsStored,
  readMove,
  SERVICE,
  type Sight,
  type StockFields,
  sightOf,
  stateOf,
} from './context.ts';
import {
  type LineIssue,
  type MoveLineValues,
  type MoveTerms,
  planIssuePath,
  toPlanLines,
} from './plan-input.ts';
import { type WarehouseSettings, warehouseSettings } from './warehouses.ts';

export interface PreviewLine {
  id: string;
  /** The signed effect on the move's warehouse; '0' when the line does nothing or it is not told. */
  delta: string;
  /** On hand when the line applies, after the lines before it; null when it is not told. */
  onHand: string | null;
  /** On hand after the line; null when it is not told and for a line that cannot be posted. */
  after: string | null;
  /** The signed value of the effect, in the base currency. */
  value: Money | null;
  /** The code of the line's first issue. */
  issue: string | null;
}
export interface MovePreview {
  lines: PreviewLine[];
  totalValue: Money | null;
  issues: LineIssue[];
}

/** The most lines a move may have (`readChildren` reads no more in a posting). */
export const MOVE_LINES_MAX = 1_000;
/** The products of one balance query: with two warehouses its rows fit one page. */
const BALANCE_PRODUCTS = LIST_LIMIT_MAX / 2;
/** Stands for a warehouse that is not told, where the arithmetic wants a name. */
const NOWHERE = 'nowhere';

/** What every step below works with. */
interface Call {
  ctx: InventoryCtx;
  types: InventoryTypes;
  f: StockFields;
  sight: Sight;
}

export async function previewMove(ctx: InventoryCtx, id: string): Promise<MovePreview> {
  const types = installedTypes(ctx.schema);
  const call: Call = { ctx, types, f: fields(types), sight: sightOf(ctx) };
  const move = await readMove(ctx, types, id);
  const rows = await linesOf(call, move.id);
  if (rows === 'too_many') {
    return { lines: [], totalValue: null, issues: [{ path: 'lines', code: 'too_many' }] };
  }
  // A status that is hidden is not told apart from a draft's.
  if ((move.values[call.f.move.status] ?? 'draft') !== 'draft') {
    return storedPreview(call, move, rows ?? []);
  }
  const header = await headerOf(call, move);
  if (rows === null) return { lines: [], totalValue: null, issues: header.issues };
  if (rows.length === 0) {
    const issues = [...header.issues, { path: 'lines', code: 'no_lines' }];
    return { lines: [], totalValue: null, issues };
  }
  return draftPreview(call, header, rows);
}

/**
 * A move that was posted: what the posting stored, as far as the caller may see it: without the
 * value of the lines no total either, as in a draft. Only a count stores what was on hand.
 */
function storedPreview(
  { types, f, sight }: Call,
  move: RecordRow,
  rows: readonly RecordRow[],
): MovePreview {
  const total = sight.sees(types.line, f.line.value) ? move.values[f.move.total_value] : null;
  const quantity = (value: FieldValue | undefined): bigint | null =>
    typeof value === 'number' ? parseQty(value) : null;
  return {
    lines: rows.map(({ id, values }) => {
      const delta = quantity(values[f.line.quantity_delta]);
      const onHand = quantity(values[f.line.expected_quantity]);
      return {
        id,
        delta: formatQty(delta ?? 0n),
        onHand: onHand === null ? null : formatQty(onHand),
        after: onHand === null || delta === null ? null : formatQty(onHand + delta),
        value: (values[f.line.value] ?? null) as Money | null,
        issue: null,
      };
    }),
    totalValue: (total ?? null) as Money | null,
    issues: [],
  };
}

// ---------- reads ----------

const one = <T>(value: T) => ({ value });

/** The lines the caller may read, in the order of posting; null when they may read none at all. */
async function linesOf(
  { ctx, types, f, sight }: Call,
  moveId: string,
): Promise<RecordRow[] | 'too_many' | null> {
  if (!sight.sees(types.line, f.line.move_id)) return null;
  const rows: RecordRow[] = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.store.list({
      typeId: types.line.id,
      filter: { v: 1, root: { op: 'eq', left: { field: f.line.move_id }, right: one(moveId) } },
      limit: LIST_LIMIT_MAX,
      ...(cursor === undefined ? {} : { cursor }),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor ?? undefined;
    if (rows.length > MOVE_LINES_MAX || (rows.length === MOVE_LINES_MAX && cursor !== undefined)) {
      return 'too_many';
    }
  } while (cursor !== undefined);
  return inLineOrder(f, rows);
}

/** The products among `ids` that the caller may read, by id. */
async function productsOf(
  { ctx, types }: Call,
  ids: readonly string[],
): Promise<Map<string, RecordRow>> {
  const out = new Map<string, RecordRow>();
  for (let from = 0; from < ids.length; from += GET_MANY_IDS_MAX) {
    const page = ids.slice(from, from + GET_MANY_IDS_MAX);
    for (const row of await ctx.store.getMany(types.product.id, page)) out.set(row.id, row);
  }
  return out;
}

/** What is on hand of a product in a warehouse, by `stockKey`; a pair that is not told is absent. */
type States = Map<string, StockState>;

async function statesOf(
  { ctx, types, f, sight }: Call,
  header: Header,
  products: readonly string[],
): Promise<States> {
  const states: States = new Map();
  const warehouses = [header.source, header.destination].filter((id) => id !== null);
  const { warehouse_id, product_id, on_hand, legal_entity_id } = f.balance;
  const seen = [warehouse_id, product_id, on_hand].every((id) => sight.sees(types.balance, id));
  if (!seen || warehouses.length === 0) return states;
  for (const warehouse of warehouses) {
    for (const product of products) {
      const values: Values = { [warehouse_id]: warehouse, [product_id]: product };
      if (header.entity !== null) values[legal_entity_id] = header.entity;
      if (sight.reads(types.balance, values)) {
        states.set(stockKey(warehouse, product), { qty: 0n, value: 0n, rate: null });
      }
    }
  }
  for (let from = 0; from < products.length; from += BALANCE_PRODUCTS) {
    const page = products.slice(from, from + BALANCE_PRODUCTS);
    const { rows } = await ctx.store.list({
      typeId: types.balance.id,
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            { op: 'in', left: { field: warehouse_id }, right: warehouses.map(one) },
            { op: 'in', left: { field: product_id }, right: page.map(one) },
          ],
        },
      },
      limit: LIST_LIMIT_MAX,
    });
    for (const row of rows) {
      const pair = [row.values[warehouse_id], row.values[product_id]] as [string, string];
      states.set(stockKey(...pair), stateOf(f, row));
    }
  }
  return states;
}

// ---------- the header ----------

interface Header {
  /** Null when it is hidden: then nothing of a line can be told. */
  kind: MoveKind | null;
  source: string | null;
  /** A transfer's other warehouse; null unless the goods could go there. */
  destination: string | null;
  allowNegative: boolean;
  /** The legal entity of `source` and its base currency; null while the warehouse has none. */
  entity: string | null;
  base: string | null;
  /** What unit costs are read with; null when their currency cannot be judged. */
  terms: MoveTerms | null;
  /** Whether a receipt's unit cost can be turned into a value in `base`. */
  converts: boolean;
  issues: LineIssue[];
}

async function headerOf({ ctx, types, f, sight }: Call, move: RecordRow): Promise<Header> {
  const issues: LineIssue[] = [];
  const refuse = (path: string, code: string) => issues.push({ path, code });
  const text = (column: keyof StockFields['move']): string | null =>
    (move.values[f.move[column]] ?? null) as string | null;
  const seen = (column: keyof StockFields['move']): boolean =>
    sight.sees(types.move, f.move[column]);

  const kind = text('kind') as MoveKind | null;
  const source = text('warehouse_id');
  const to = kind === 'transfer' ? text('to_warehouse_id') : null;
  const settings = await warehouseSettings(
    ctx.db,
    [source, to].filter((id) => id !== null),
  );
  const own = settings.get(source ?? '');
  if (seen('warehouse_id') && usable(own) === null) refuse('warehouse', 'not_warehouse');
  const entity = own ? await getEntity(ctx.db, own.legalEntityId) : null;
  if (entity !== null && entity.archivedAt !== null) refuse('warehouse', 'archived_entity');

  let destination: string | null = null;
  if (kind === 'transfer' && seen('to_warehouse_id')) {
    const other = settings.get(to ?? '');
    if (to === null) refuse('to_warehouse', 'to_warehouse_required');
    else if (to === source) refuse('to_warehouse', 'same_warehouse');
    else if (usable(other) === null) refuse('to_warehouse', 'not_warehouse');
    else if (own && other?.legalEntityId !== own.legalEntityId) {
      refuse('to_warehouse', 'entity_mismatch');
    } else if (own) destination = to;
  }

  const day = text('move_date');
  if (seen('move_date') && day === null) refuse('move_date', 'move_date_required');

  const base = entity?.baseCurrency ?? null;
  let terms: MoveTerms | null = null;
  let converts = false;
  if (kind !== null && entity !== null && base !== null && seen('currency')) {
    const currency = text('currency') ?? base;
    // Posting asks for the rate of every move in another currency; only a receipt's costs are in it.
    let rate: string | null = null;
    if (currency !== base && day !== null) {
      const rates = rateSourceFor(ctx.db.tenantId, { db: ctx.db });
      const { rateType } = entity;
      const found = await rates.rateOn({ from: currency, to: base, day, rateType });
      if (found === null) refuse('currency', 'no_rate');
      else rate = rateAsStored(found.rate);
    }
    converts = currency === base || rate !== null;
    if (kind !== 'receipt') terms = { kind, currency: base, base, rate: null };
    // Without a rate the unit costs are still checked, in the move's own currency.
    else terms = { kind, currency, base: converts ? base : currency, rate };
  }
  return {
    ...{ kind, source, destination, base, terms, converts, issues },
    entity: own?.legalEntityId ?? null,
    // A warehouse that is not set up is the issue, not the stock it cannot have.
    allowNegative: own?.allowNegative ?? true,
  };
}

/** The settings of a warehouse goods can be booked in; null while it is not set up or archived. */
const usable = (settings: WarehouseSettings | undefined): WarehouseSettings | null =>
  settings && !settings.archived ? settings : null;

// ---------- the lines of a draft ----------

interface Effect {
  delta: bigint;
  /** Null when it is not told. */
  value: bigint | null;
}

async function draftPreview(call: Call, header: Header, rows: RecordRow[]): Promise<MovePreview> {
  const { types, f, sight } = call;
  const lines = rows.map((row) => moveLineOf(f, row));
  const issues = new Map<string, LineIssue[]>(lines.map((line) => [line.id, []]));
  const refuse = (line: string, issue: LineIssue) => issues.get(line)?.push(issue);

  // A hidden product is no missing one: the line is planned alone, as of a balance not told.
  const productSeen = sight.sees(types.line, f.line.product_id);
  const ids = [...new Set(lines.map((line) => line.productId))].filter((id) => id !== '');
  const products = await productsOf(call, ids);
  for (const line of productSeen ? lines : []) {
    const code = productIssue(types, products.get(line.productId));
    if (code !== null) refuse(line.id, { path: `lines.${line.id}.product`, code });
  }
  const states = await statesOf(call, header, ids);

  const planned = planOf(
    call,
    header,
    lines.filter((line) => issues.get(line.id)?.length === 0),
    { products, states },
  );
  for (const issue of planned.issues) refuse(issue.path.split('.')[1] ?? '', issue);

  const valueSeen = sight.sees(types.line, f.line.value);
  const { base } = header;
  const money = (value: bigint | null): Money | null =>
    value === null || base === null || !valueSeen
      ? null
      : { amount: Number(value), currency: base };
  // The state each line meets: what is on hand, changed by the lines before it.
  const running = new Map([...states].map(([key, state]) => [key, state.qty]));
  const out = lines.map((line): PreviewLine => {
    const key = stockKey(header.source ?? NOWHERE, line.productId);
    const before = planned.told ? running.get(key) : undefined;
    const effect = planned.effects.get(line.id);
    const delta = effect?.delta ?? 0n;
    if (before !== undefined) running.set(key, before + delta);
    return {
      id: line.id,
      delta: formatQty(delta),
      onHand: before === undefined ? null : formatQty(before),
      after: before === undefined || effect === undefined ? null : formatQty(before + delta),
      value: money(effect?.value ?? null),
      issue: issues.get(line.id)?.[0]?.code ?? null,
    };
  });
  return {
    lines: out,
    totalValue: sight.sees(types.move, f.move.total_value) ? money(planned.total) : null,
    issues: [...header.issues, ...lines.flatMap((line) => issues.get(line.id) ?? [])],
  };
}

function productIssue(types: InventoryTypes, product: RecordRow | undefined): string | null {
  if (product === undefined) return 'unknown_product';
  const { productKind } = types;
  return productKind !== null && product.values[productKind.id] === SERVICE
    ? 'not_stock_item'
    : null;
}

interface Planned {
  /** By line id; a line that cannot be posted has none. */
  effects: Map<string, Effect>;
  issues: LineIssue[];
  /** The value of the whole move; null when some part of it is not told. */
  total: bigint | null;
  /** False when the lines' quantities are hidden: then no line says what is on hand. */
  told: boolean;
}

/**
 * Plans the lines as posting does, with `planMove`. Lines whose balance is told are planned
 * together, each on what the ones before it left. Any other line is planned alone, from nothing and
 * with negative stock allowed, so only its own figures are judged.
 */
function planOf(
  { types, f, sight }: Call,
  header: Header,
  lines: readonly MoveLineValues[],
  known: { products: ReadonlyMap<string, RecordRow>; states: States },
): Planned {
  const { kind, base, terms, destination } = header;
  const effects = new Map<string, Effect>();
  const ofLine = (column: keyof StockFields['line']) => sight.sees(types.line, f.line[column]);
  const counts = kind === 'count';
  if (kind === null || !ofLine(counts ? 'counted_quantity' : 'quantity')) {
    return { effects, issues: [], total: null, told: false };
  }

  // Which costs are told. An issue and a transfer ignore the unit cost, a receipt the average.
  const unitCosts = ofLine('unit_cost');
  const averages = (['value', 'average_cost', 'cost_rate'] as const).every((column) =>
    sight.sees(types.balance, f.balance[column]),
  );
  const costsTold =
    kind === 'receipt'
      ? unitCosts && header.converts
      : terms !== null && averages && (unitCosts || kind === 'issue' || kind === 'transfer');
  const costHidden = types.productCost !== null && !sight.sees(types.product, types.productCost.id);

  const judged = terms !== null && unitCosts;
  const read = toPlanLines(
    judged ? lines : lines.map((line) => ({ ...line, unitCost: null })),
    terms ?? { kind, currency: '', base: '', rate: null },
  );
  const issues = [...read.issues];
  // An empty unit cost the caller sees is a missing one, also where the rate or the entity is.
  const without = new Set(unitCosts ? lines.filter((l) => l.unitCost === null).map(idOf) : []);
  /** The line with a cost of 0 in place of one that is not told; a negative one stays refused. */
  const blind = (line: PlanLine): PlanLine => {
    if (kind !== 'receipt') return { ...line, unitCost: (line.unitCost ?? 0n) < 0n ? -1n : 0n };
    return without.has(line.key) ? line : { ...line, value: 0n };
  };

  const source = header.source ?? NOWHERE;
  const stateAt = (warehouse: string | null, product: string): StockState | undefined =>
    warehouse === null || product === ''
      ? undefined
      : known.states.get(stockKey(warehouse, product));
  // Without a place to go to, a transfer takes out what an issue does.
  const planKind = kind === 'transfer' && destination === null ? 'issue' : kind;
  const together = read.lines.filter((line) => stateAt(source, line.product) !== undefined);
  const alone = read.lines.filter((line) => stateAt(source, line.product) === undefined);

  const plan = (unpriced: ReadonlySet<string>): PlanResult => {
    const isBlind = (product: string) => !costsTold || unpriced.has(product);
    const balances: Record<string, StockState> = {};
    const fallbackRate: Record<string, bigint | null> = {};
    for (const product of new Set(together.map((line) => line.product))) {
      for (const warehouse of [source, destination]) {
        const state = stateAt(warehouse, product);
        if (warehouse === null || state === undefined) continue;
        const priced = averages && !isBlind(product);
        balances[stockKey(warehouse, product)] = priced
          ? state
          : { qty: state.qty, value: 0n, rate: 0n };
      }
      const row = known.products.get(product);
      const cost = row && base !== null ? fallbackRateOf(types, row, base) : null;
      fallbackRate[product] = isBlind(product) ? 0n : cost;
    }
    return planMove({
      kind: planKind,
      warehouse: source,
      ...(planKind === 'transfer' && destination !== null ? { toWarehouse: destination } : {}),
      lines: together.map((line) => (isBlind(line.product) ? blind(line) : line)),
      balances,
      allowNegative: { [source]: header.allowNegative },
      fallbackRate,
    });
  };
  let unpriced: ReadonlySet<string> = new Set();
  let result = plan(unpriced);
  if (costHidden && costsTold) {
    // These lines need the product's standard cost, which is hidden: whether it has one is not told.
    const needing = new Set(result.issues.filter((i) => i.code === 'no_cost').map((i) => i.line));
    unpriced = new Set(together.filter((l) => needing.has(l.key)).map((l) => l.product));
    if (unpriced.size > 0) result = plan(unpriced);
  }
  const refused = (found: PlanResult) =>
    issues.push(...found.issues.map((i) => ({ path: planIssuePath(kind, i), code: i.code })));
  refused(result);
  for (const { key, product } of together) {
    const effect = result.lines[key];
    if (effect === undefined) continue;
    const value = costsTold && !unpriced.has(product) ? effect.value : null;
    effects.set(key, { delta: effect.delta, value });
  }

  for (const line of alone) {
    const priced = kind === 'receipt' && costsTold;
    // A line without a product to name stands for one of its own.
    const product = line.product === '' ? line.key : line.product;
    const input: PlanInput = {
      kind: kind === 'transfer' ? 'issue' : kind,
      warehouse: source,
      lines: [{ ...(priced ? line : blind(line)), product }],
      balances: {},
      allowNegative: { [source]: true },
      fallbackRate: { [product]: 0n },
    };
    const found = planMove(input);
    refused(found);
    const effect = found.lines[line.key];
    if (effect === undefined) continue;
    // What a count changes is the difference to a quantity that is not told.
    const delta = counts ? 0n : effect.delta;
    effects.set(line.key, { delta, value: priced ? effect.value : null });
  }

  const arrives =
    kind !== 'transfer' ||
    (destination !== null &&
      together.every((line) => stateAt(destination, line.product) !== undefined));
  const totalTold = costsTold && averages && unpriced.size === 0 && alone.length === 0 && arrives;
  return { effects, issues, total: totalTold ? result.total : null, told: true };
}

const idOf = (line: MoveLineValues): string => line.id;
