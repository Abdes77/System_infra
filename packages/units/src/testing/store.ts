// The memory of the stand-in and what every part of it does with it: ids, days, events, all or nothing, the
// keys of calls, and the fields that follow the holdings (design part 48, D19 and D21).
import type { UnitsHandles } from '../api.ts';
import { totalsOf } from '../costs.ts';
import { daysHeld, inStockSince, lastOwnHolding } from '../holdings.ts';
import { UnitRefusal } from '../refusal.ts';
import type { SaleNow } from '../states.ts';
import type {
  HoldingValue,
  Money,
  UnitClass,
  UnitCostEntry,
  UnitHolding,
  UnitSalePeriod,
  UnitState,
} from '../types.ts';
import { countingIds, DEFAULT_CLASSES, DEFAULT_NOW } from './defaults.ts';
import type { PretendedOptions, UnitEvent } from './options.ts';

/** The keys of design 3.2. */
const FIELD_KEYS = [
  'title',
  'class',
  'identifier',
  'branch',
  'legal_entity',
  'maker',
  'model',
  'variant',
  'model_year',
  'first_use_on',
  'expected_on',
  'colour',
  'pictures',
  'asked_price',
  'asked_price_changed_on',
  'state',
  'state_since',
  'holding',
  'holder_person',
  'holder_company',
  'holding_id',
  'acquired_on',
  'disposed_on',
  'days_held',
  'in_stock_since',
  'for_sale_since',
  'sale_price',
  'sold_on',
  'sold_internally',
  'received_on',
  'equipment_count',
  'usage_amount',
  'usage_at',
  'usage_measure',
  'on_hold',
  'cost_total',
  'cost_expected',
  'cost_over',
  'cost_incomplete',
] as const;

export type Fields = Record<string, unknown> & {
  state: UnitState;
  holding: HoldingValue;
  received_on: string | null;
  legal_entity: string | null;
};

export type Identifier = { kind: string; value: string; norm: string; released: boolean };
/** `closedSeq`: when the period was closed, in the order of all that happens here. */
export type Period = UnitSalePeriod & { closedSeq: number };
export type Reading = { measure: string; amount: string; at: string };

export type Unit = {
  id: string;
  f: Fields;
  identifiers: Identifier[];
  holdings: UnitHolding[];
  sales: Period[];
  costs: UnitCostEntry[];
  readings: Reading[];
  history: { from: UnitState | null; to: UnitState }[];
  /** When the unit last left `sold`; 0: never. */
  leftSoldSeq: number;
};

export type Data = {
  units: Map<string, Unit>;
  holds: Map<string, { unitId: string; open: boolean }>;
  keys: Map<string, unknown>;
  events: UnitEvent[];
  seq: number;
  /** When each cost entry and sale period was written, by its id. */
  written: Map<string, number>;
};

export const isOurs = (kind: string | null | undefined): boolean =>
  kind === 'own' || kind === 'consigned';

export const openHolding = (u: Unit): UnitHolding | null =>
  u.holdings.find((h) => !h.undone && h.to === null) ?? null;

export const openPeriod = (u: Unit): Period | null =>
  u.sales.find((s) => !s.undone && s.to === null) ?? null;

/** The last sale of a holding that stands. */
export const lastSaleOf = (u: Unit, holdingId: string | undefined): Period | null =>
  u.sales.findLast((s) => s.holdingId === holdingId && s.endReason === 'sold' && !s.undone) ?? null;

/** What `src/states.ts` calls `SaleNow`. */
export function saleNow(u: Unit): SaleNow {
  if (openPeriod(u)) return 'open';
  const holding = openHolding(u);
  const last = holding && u.sales.findLast((s) => s.holdingId === holding.id);
  const waiting = last?.endReason === 'sold' && !last.undone && last.closedSeq > u.leftSoldSeq;
  return waiting ? 'sold_waiting' : 'none';
}

export class Store<H extends UnitsHandles = UnitsHandles> {
  data: Data = {
    units: new Map(),
    holds: new Map(),
    keys: new Map(),
    events: [],
    seq: 0,
    written: new Map(),
  };
  readonly classes: readonly UnitClass[];
  readonly type: H['type'] | null;
  readonly currencyOf: (legalEntityId: string) => string;
  readonly convert: (amount: Money, to: string, day: string) => Money | null;
  readonly now: () => Date;
  readonly dayOf: (at: Date, legalEntityId: string) => string;
  readonly newId: () => string;
  private readonly callers = new WeakMap<object, ReadonlySet<string>>();
  private readonly listeners = new Set<(e: UnitEvent) => void>();
  private told = 0;
  private telling = false;

  constructor(options: PretendedOptions<H>) {
    this.classes = structuredClone(options.classes ?? [...DEFAULT_CLASSES]);
    this.type = options.type === undefined ? ({ key: 'unit' } as H['type']) : options.type;
    this.currencyOf = options.currencyOf ?? (() => 'EUR');
    this.convert = options.convert ?? (() => null);
    this.now = options.now ?? (() => new Date(DEFAULT_NOW));
    this.dayOf = options.dayOf ?? ((at) => at.toISOString().slice(0, 10));
    this.newId = options.newId ?? countingIds();
  }

  // Callers

  caller(hidden: readonly string[] = []): H['ctx'] {
    const ctx = {};
    this.callers.set(ctx, new Set(hidden));
    return ctx as H['ctx'];
  }

  /** The keys of the fields a caller sees. */
  visible(ctx: unknown): ReadonlySet<string> {
    const hidden = this.callers.get(ctx as object);
    return new Set(FIELD_KEYS.filter((key) => !hidden?.has(key)));
  }

  // Events and changes

  emit(name: string, payload: Record<string, unknown>): void {
    this.data.events.push({ name, payload });
  }

  onEvent(listener: (e: UnitEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Listeners hear of a change when it stands, each event once and in order. */
  private tell(): void {
    if (this.telling) return;
    this.telling = true;
    try {
      while (this.told < this.data.events.length) {
        const event = this.data.events[this.told] as UnitEvent;
        this.told += 1;
        for (const listener of this.listeners) listener(structuredClone(event));
      }
    } finally {
      this.telling = false;
    }
  }

  /** All of `run` or nothing of it. It does not wait, so no other call comes between. */
  write<T>(run: () => T): T {
    const before = structuredClone(this.data);
    let result: T;
    try {
      result = run();
    } catch (error) {
      this.data = before;
      throw error;
    }
    this.tell();
    return result;
  }

  /** The first answer of a function for a key, as `repeat` words it; `null` for a key not used yet. */
  replay<T>(fn: string, key: string, repeat: (first: T) => T): T | null {
    const found = this.data.keys.get(JSON.stringify([fn, key]));
    return found === undefined ? null : repeat(structuredClone(found as T));
  }

  /** A change under a key: the key comes first, before anything is judged. */
  keyed<T>(fn: string, key: string | undefined, repeat: (first: T) => T, run: () => T): T {
    if (key !== undefined) {
      const again = this.replay(fn, key, repeat);
      if (again !== null) return again;
    }
    return this.write(() => {
      const first = run();
      if (key !== undefined) this.data.keys.set(JSON.stringify([fn, key]), structuredClone(first));
      return first;
    });
  }

  snapshot(): Data {
    return structuredClone(this.data);
  }

  restore(snapshot: unknown): void {
    this.data = structuredClone(snapshot as Data);
    this.told = this.data.events.length;
  }

  // Units

  find(unitId: string): Unit | undefined {
    return this.data.units.get(unitId);
  }

  /** `UnitRefusal`: `not_found`. */
  unit(unitId: string): Unit {
    const found = this.find(unitId);
    if (!found) throw new UnitRefusal('not_found');
    return found;
  }

  create(unitId: string): Unit {
    const f = Object.fromEntries(FIELD_KEYS.map((key) => [key, null])) as Fields;
    f.state = 'expected';
    f.holding = 'none';
    f.on_hold = false;
    f.state_since = this.now().toISOString();
    const unit: Unit = {
      id: unitId,
      f,
      identifiers: [],
      holdings: [],
      sales: [],
      costs: [],
      readings: [],
      history: [],
      leftSoldSeq: 0,
    };
    this.data.units.set(unitId, unit);
    return unit;
  }

  classOf(key: unknown): UnitClass | null {
    return this.classes.find((c) => c.key === key) ?? null;
  }

  today(legalEntityId: string | null): string {
    return this.dayOf(this.now(), legalEntityId ?? '');
  }

  next(): number {
    this.data.seq += 1;
    return this.data.seq;
  }

  /** Notes that the row with this id is written now. */
  wrote(id: string): void {
    this.data.written.set(id, this.next());
  }

  setState(u: Unit, to: UnitState): void {
    const from = u.history.length === 0 ? null : u.f.state;
    if (from === to) return;
    u.history.push({ from, to });
    if (from === 'sold') u.leftSoldSeq = this.next();
    u.f.state = to;
    u.f.state_since = this.now().toISOString();
    if (from !== null) this.emit('unit.state.changed', { unitId: u.id, from, to });
  }

  /** The day the unit came; an open holding that has none takes it over. */
  arrive(u: Unit, day: string): void {
    u.f.received_on ??= day;
    const open = openHolding(u);
    if (open && open.receivedOn === null) open.receivedOn = u.f.received_on;
  }

  /** The fields that mirror the holdings, the costs and the sale periods, worked out again. */
  settle(u: Unit): void {
    const open = openHolding(u);
    const before = u.f.holding_id;
    u.f.holding = open?.kind ?? 'none';
    u.f.holding_id = open?.id ?? null;
    const party = open && open.kind !== 'own' ? (open.party ?? null) : null;
    // A type id is all there is to tell the two kinds of party apart.
    const organisation = party !== null && /compan/i.test(party.typeId);
    u.f.holder_person = party && !organisation ? party.id : null;
    u.f.holder_company = party && organisation ? party.id : null;
    if (open) u.f.legal_entity = open.legalEntityId;

    const ours = lastOwnHolding(u.holdings);
    u.f.acquired_on = ours?.from ?? null;
    u.f.disposed_on = ours?.to ?? null;
    u.f.days_held = ours && ours.to !== null ? daysHeld(ours) : null;
    const totals = ours
      ? totalsOf(u.costs, this.currencyOf(ours.legalEntityId), ours.id)
      : undefined;
    u.f.cost_total = totals?.total ?? null;
    u.f.cost_expected = totals?.expected ?? null;
    u.f.cost_over = totals?.over ?? null;
    u.f.cost_incomplete = totals?.incomplete ?? null;
    u.f.in_stock_since = inStockSince({
      holding: u.f.holding,
      acquiredOn: u.f.acquired_on as string | null,
      receivedOn: u.f.received_on,
    });
    u.f.for_sale_since = openPeriod(u)?.from ?? null;
    if (before !== u.f.holding_id) {
      this.emit('unit.holder.changed', { unitId: u.id, holdingId: u.f.holding_id });
    }
  }
}
