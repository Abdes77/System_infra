// What the cases of the shared suite have in common: short forms of the calls, days counted from today, and
// the comparisons. A case that fails throws an error that says what was compared.
import type { UnitsApi, UnitsHandles } from '../../api.ts';
import type {
  Money,
  UnitHolderAsked,
  UnitHolding,
  UnitSalePeriod,
  UnitState,
} from '../../types.ts';
import type { UnitsBench, UnitsRegistrations } from '../harness.ts';
import type { UnitEvent } from '../options.ts';

export type Needs = 'unit' | 'money' | 'checks';
export type Add<H extends UnitsHandles> = (
  needs: Needs,
  name: string,
  work: (t: Desk<H>) => Promise<void>,
  registrations?: UnitsRegistrations<H>,
) => void;

type Input<H extends UnitsHandles, F extends keyof UnitsApi<H>> = UnitsApi<H>[F] extends (
  c: never,
  i: infer I,
) => unknown
  ? I
  : never;

/** The fields every case on leaving and coming back compares; what is not named is empty. */
export type Place = {
  received?: string;
  stock?: string;
  acquired?: string;
  disposed?: string;
  days?: number;
  /** `cost_total`, compared in a case with money only; nothing named is nothing spent. */
  cost?: number;
};

/** The members the design gives each event (10.2). None is an amount. */
const EVENTS: Record<string, readonly string[]> = {
  'unit.received': ['unitId', 'classKey', 'orgUnitId', 'how'],
  'unit.state.changed': ['unitId', 'from', 'to'],
  'unit.holder.changed': ['unitId', 'holdingId'],
  'unit.branch.changed': ['unitId', 'from', 'to'],
  'unit.reading.added': ['unitId', 'lower'],
  'unit.cost.added': ['unitId', 'costId'],
  'unit.price.changed': ['unitId'],
  'unit.sale.changed': ['unitId', 'periodId'],
  'unit.hold.opened': ['unitId', 'holdId'],
  'unit.hold.decided': ['unitId', 'holdId'],
};

/**
 * A text of a value in which the order of the keys does not count. What is absent, and a number that is none,
 * are told apart from `null`, which `JSON.stringify` alone does not do in a list.
 */
function textOf(value: unknown): string {
  const text = JSON.stringify(value, function (this: unknown, _key, part: unknown) {
    if (part === undefined && Array.isArray(this)) return '(absent)';
    if (typeof part === 'number' && !Number.isFinite(part)) return `(${part})`;
    return part !== null && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : part;
  });
  return text ?? 'undefined';
}

export function same(actual: unknown, expected: unknown, what: string): void {
  const [is, should] = [textOf(actual), textOf(expected)];
  if (is !== should) throw new Error(`${what}: is ${is}, should be ${should}`);
}

export function holds(condition: boolean, what: string): void {
  if (!condition) throw new Error(`does not hold: ${what}`);
}

/** The one at `index`; a case that finds nothing there fails. */
export function at<T>(list: readonly T[], index: number, what = 'entry'): T {
  const found = list.at(index);
  if (found === undefined) throw new Error(`there is no ${what} ${index} of ${list.length}`);
  return found;
}

export type Desk<H extends UnitsHandles> = ReturnType<typeof desk<H>>;

export function desk<H extends UnitsHandles>(b: UnitsBench<H>, needs: Needs) {
  const { api } = b;
  // TIP7's `checks` need no function of TIP3.
  const withMoney = needs === 'money';
  const all = b.ctx();
  const source = b.party(1);

  /** The day `n` days from today, e.g. `day(-3)`. */
  const day = (n: number) =>
    new Date(Date.parse(`${b.today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const noon = (n: number) => new Date(`${day(n)}T12:00:00Z`);
  const money = (amount: number, currency = b.currency): Money => ({ amount, currency });
  const party = (n: 1 | 2, kind: 'customer' | 'stored' | 'consigned' = 'customer') => ({
    kind,
    party: b.party(n),
  });

  const fields = async (unitId: string) => {
    const found = await b.fields(unitId);
    if (!found) throw new Error(`there is no unit ${unitId}`);
    return found;
  };
  const events = async (name: string, unitId?: string): Promise<UnitEvent[]> =>
    (await b.events()).filter(
      (e) => e.name === name && (unitId === undefined || e.payload.unitId === unitId),
    );
  const holdings = (unitId: string) => api.unitHoldings(all, [unitId]);
  const sales = (unitId: string) => api.unitSales(all, [unitId]);
  /** A text of letters and digits that no other case has, in capitals; two texts of it are one identifier. */
  const code = () =>
    b
      .newId()
      .replace(/[^a-z0-9]/gi, '')
      .toUpperCase();
  /** The kind of identifier a plain unit has. */
  const identifierKind = async () =>
    at((await api.unitClass(all, b.classes.plain))?.identifiers ?? [], 0, 'kind of identifier');
  const entries = (unitId: string) => api.unitCostEntries(all, [unitId]);
  const margin = (unitId: string) => api.unitMargin(all, unitId);

  /** All that is known of a unit, to see that a call changed nothing. */
  const everything = async (unitId: string) => ({
    fields: await b.fields(unitId),
    holdings: await holdings(unitId),
    events: (await b.events()).filter((e) => e.name in EVENTS),
    ...(withMoney && {
      entries: await entries(unitId),
      sales: await sales(unitId),
      margin: await margin(unitId),
    }),
  });

  type More<F extends keyof UnitsApi<H>> = Partial<Input<H, F>>;
  const incoming = (unitId: string, more: More<'receiveUnit'> = {}): Input<H, 'receiveUnit'> => ({
    unitId,
    profile: { classKey: b.classes.plain, title: 'A unit' },
    identifiers: [],
    branchId: b.branches[0],
    legalEntityId: b.legalEntities[0],
    holder: 'own',
    onDate: day(-20),
    source,
    key: b.newId(),
    ...more,
  });
  const ordering = (unitId: string, more: More<'orderUnit'> = {}): Input<H, 'orderUnit'> => {
    const { holder: _holder, ...rest } = incoming(unitId);
    return { ...rest, holder: 'own', onDate: day(-10), ...more };
  };
  const costing = (
    unitId: string,
    amount: number,
    more: More<'addUnitCost'> = {},
  ): Input<H, 'addUnitCost'> => ({
    unitId,
    kind: 'work',
    amount: money(amount),
    legalEntityId: b.legalEntities[0],
    date: day(-10),
    source,
    key: b.newId(),
    ...more,
  });

  const t = {
    ...b,
    all,
    source,
    withMoney,
    day,
    noon,
    money,
    party,
    events,
    /** The events of every kind, to compare how many there are. */
    allEvents: () => b.events(),
    fields,
    exists: async (unitId: string) => (await b.fields(unitId)) !== null,
    holdings,
    sales,
    code,
    identifierKind,
    entries,
    margin,
    everything,
    incoming,
    ordering,
    costing,

    take: (unitId: string, more?: More<'receiveUnit'>) =>
      b.change((c) => api.receiveUnit(c, incoming(unitId, more))),
    order: (unitId: string, more?: More<'orderUnit'>) =>
      b.change((c) => api.orderUnit(c, ordering(unitId, more))),
    /** `entity`: the legal entity that has it now. */
    pass: (unitId: string, to: UnitHolderAsked | null, onDate: string, entity?: string) =>
      b.change((c) =>
        api.changeUnitHolder(c, {
          unitId,
          to,
          ...(entity !== undefined && { legalEntityId: entity }),
          onDate,
          source,
          key: b.newId(),
        }),
      ),
    ask: (unitId: string, to: UnitState | 'back', onlyFrom?: UnitState[]) =>
      b.change((c) =>
        api.moveUnitState(c, { unitId, to, source, ...(onlyFrom !== undefined && { onlyFrom }) }),
      ),
    /** Moves on through these states; each move must be made. */
    async go(unitId: string, ...states: (UnitState | 'back')[]) {
      for (const to of states) {
        const answer = await t.ask(unitId, to);
        same([answer.moved, answer.reason], [true, null], `the move to ${to}`);
      }
    },
    cost: (unitId: string, amount: number, more?: More<'addUnitCost'>) =>
      b.change((c) => api.addUnitCost(c, costing(unitId, amount, more))),
    /** A cost on this holding, in a case with money; nothing in a case without. */
    async spend(unitId: string, holdingId: string, amount: number) {
      if (withMoney) await t.cost(unitId, amount, { holdingId });
    },
    purchase: (
      unitId: string,
      holdingId: string,
      amount: number | Money | null,
      more: More<'setUnitPurchaseCost'> = {},
    ) =>
      b.change((c) =>
        api.setUnitPurchaseCost(c, {
          unitId,
          holdingId,
          amount: typeof amount === 'number' ? money(amount) : amount,
          legalEntityId: b.legalEntities[0],
          date: day(-10),
          by: 'module',
          source,
          key: b.newId(),
          ...more,
        }),
      ),
    reverse: (costId: string, key = b.newId()) =>
      b.change((c) => api.reverseUnitCost(c, { costId, key })),
    openSale: (unitId: string, onDate: string, key = b.newId()) =>
      b.change((c) => api.openSalePeriod(c, { unitId, onDate, source, key })),
    closeSale: (unitId: string, onDate: string, more: More<'closeSalePeriod'> = {}) =>
      b.change((c) =>
        api.closeSalePeriod(c, {
          unitId,
          onDate,
          reason: 'sold',
          source,
          key: b.newId(),
          ...more,
        }),
      ),
    credit: (periodId: string, was: Money, price: Money, key = b.newId()) =>
      b.change((c) => api.setSalePrice(c, { periodId, was, price, source, key })),

    /**
     * The call is refused with this code. The refusal is caught inside the change, which is then kept: what
     * was written before the refusal would stay and be seen.
     */
    async refused(
      code: string,
      unitId: string,
      call: (c: H['change'], tx: H['tx']) => Promise<unknown>,
    ) {
      const before = await everything(unitId);
      const answer = await b.change(async (c, tx) => {
        try {
          return `no refusal but ${textOf(await call(c, tx))}`;
        } catch (error) {
          const found = b.codeOf(error);
          if (found === null) throw error;
          return found;
        }
      });
      same(answer, code, 'the refusal');
      same(await everything(unitId), before, `all of the unit after ${code}`);
    },
    /** The call changes nothing of the unit and raises nothing. */
    async quiet<R>(unitId: string, call: () => Promise<R>): Promise<R> {
      const before = await everything(unitId);
      const answer = await call();
      same(await everything(unitId), before, 'all of the unit after a call that changes nothing');
      return answer;
    },

    /** The unit is in this state and in these hands, with these days. */
    async place(unitId: string, state: UnitState, holding: string, p: Place = {}) {
      const f = await fields(unitId);
      const is: Record<string, unknown> = {
        state: f.state,
        holding: f.holding,
        received_on: f.received_on,
        in_stock_since: f.in_stock_since,
        acquired_on: f.acquired_on,
        disposed_on: f.disposed_on,
        days_held: f.days_held === null ? null : Number(f.days_held),
      };
      const should: Record<string, unknown> = {
        state,
        holding,
        received_on: p.received ?? null,
        in_stock_since: p.stock ?? null,
        acquired_on: p.acquired ?? null,
        disposed_on: p.disposed ?? null,
        days_held: p.days ?? null,
      };
      if (withMoney) {
        is.cost_total = f.cost_total ?? money(0);
        should.cost_total = money(p.cost ?? 0);
      }
      same(is, should, 'the place of the unit');
    },
    /** How the unit came into the house, each time it did. */
    async came(unitId: string, ...hows: string[]) {
      const found = await events('unit.received', unitId);
      same(
        found.map((e) => e.payload.how),
        hows,
        'unit.received',
      );
    },
    /** The holdings, oldest first: kind, first day, last day, and whether it is undone. */
    async held(
      unitId: string,
      ...rows: [kind: string, from: string, to: string | null, undone?: 'undone'][]
    ): Promise<UnitHolding[]> {
      const found = await holdings(unitId);
      same(
        found.map((h) => [h.kind, h.from, h.to, h.undone]),
        rows.map(([kind, from, to, undone]) => [kind, from, to, undone === 'undone']),
        'the holdings',
      );
      return found;
    },
    /** The sale on the unit's own fields; `null`: there is none. */
    async sale(
      unitId: string,
      should: { price: Money | null; on: string; internal?: boolean } | null,
    ) {
      const f = await fields(unitId);
      same(
        [f.sale_price, f.sold_on, f.sold_internally ?? false],
        should ? [should.price, should.on, should.internal ?? false] : [null, null, false],
        'sale_price, sold_on and sold_internally',
      );
    },
    /** The sales that stand. */
    sold: async (unitId: string): Promise<UnitSalePeriod[]> =>
      (await sales(unitId)).filter((p) => p.endReason === 'sold' && !p.undone),
    openPeriods: async (unitId: string): Promise<UnitSalePeriod[]> =>
      (await sales(unitId)).filter((p) => p.to === null),

    /**
     * Ours since `day(-20)`, on sale since `day(-15)`, sold on `day(-5)` for 12000 with 1000 spent on it;
     * still here and still ours.
     */
    async soldUnit(
      more: More<'receiveUnit'> = {},
      closing: More<'closeSalePeriod'> = {},
      beforeSale?: (unitId: string, holdingId: string) => Promise<unknown>,
    ) {
      const unitId = b.newId();
      const { holdingId } = await t.take(unitId, more);
      await t.cost(unitId, 1000, { holdingId });
      await beforeSale?.(unitId, holdingId);
      await t.openSale(unitId, day(-15));
      await t.go(unitId, 'for_sale', 'sold');
      await t.closeSale(unitId, day(-5), { price: money(12_000), ...closing });
      const period = at(await t.sold(unitId), -1, 'sale');
      return { unitId, holdingId, periodId: period.id };
    },
  };
  return t;
}

/** Every event of a unit has the members the design gives it and no amount. */
export async function eventsFit<H extends UnitsHandles>(b: UnitsBench<H>): Promise<void> {
  for (const { name, payload } of await b.events()) {
    const members = EVENTS[name];
    if (!members) continue;
    same(Object.keys(payload).sort(), [...members].sort(), `the members of ${name}`);
    for (const value of Object.values(payload)) {
      holds(
        typeof value !== 'number' && (value === null || typeof value !== 'object'),
        `${name} holds no amount`,
      );
    }
  }
}
