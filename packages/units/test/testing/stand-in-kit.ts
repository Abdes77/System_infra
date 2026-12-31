// What the cases of the stand-in share: days of January 2026, parties and short forms of the calls.
import type {
  BringIn,
  Money,
  Subject,
  UnitHolderAsked,
  UnitRefusalCode,
  UnitState,
} from '../../src/index.ts';
import { UnitRefusal } from '../../src/index.ts';
import { createPretendedUnits, type PretendedOptions } from '../../src/testing/index.ts';

export const D = (day: number) => `2026-01-${String(day).padStart(2, '0')}`;
export const E1 = 'e1';
export const ANNA: Subject = { typeId: 'person', id: 'anna' };
export const BEN: Subject = { typeId: 'person', id: 'ben' };
export const source: Subject = { typeId: 'order', id: 'o1' };
export const eur = (amount: number): Money => ({ amount, currency: 'EUR' });
export const PROFILE = { classKey: 'general' };

export async function codeOf(call: Promise<unknown>): Promise<UnitRefusalCode | 'ok'> {
  try {
    await call;
    return 'ok';
  } catch (error) {
    if (error instanceof UnitRefusal) return error.code;
    throw error;
  }
}

type Units = ReturnType<typeof createPretendedUnits>;
type Incoming = Parameters<Units['receiveUnit']>[1];
type Cost = Parameters<Units['addUnitCost']>[1];
type Purchase = Parameters<Units['setUnitPurchaseCost']>[1];

export function setUp(options: PretendedOptions = {}) {
  const units = createPretendedUnits(options);
  const ctx = units.ctx();
  const c = units.unitsJobChange({}, {}, { why: 'test', requestId: 'r' });
  let keys = 0;
  const key = () => `key-${++keys}`;

  const incoming = (unitId: string, more: Partial<Incoming> = {}): Incoming => ({
    unitId,
    profile: { ...PROFILE, title: `Unit ${unitId}` },
    identifiers: [],
    branchId: null,
    legalEntityId: E1,
    holder: 'own',
    onDate: D(1),
    source,
    key: key(),
    ...more,
  });

  const take = (unitId: string, more: Partial<Incoming> = {}) =>
    units.receiveUnit(c, incoming(unitId, more));
  const order = (unitId: string, more: Partial<Parameters<Units['orderUnit']>[1]> = {}) => {
    const { holder: _, undoesSale: __, ...rest } = incoming(unitId);
    return units.orderUnit(c, { ...rest, holder: 'own', ...more });
  };
  const to = (
    unitId: string,
    holder: UnitHolderAsked | Subject | null,
    onDate: string,
    legalEntityId?: string,
  ) =>
    units.changeUnitHolder(c, {
      unitId,
      to:
        holder !== null && typeof holder === 'object' && 'typeId' in holder
          ? { kind: 'customer', party: holder }
          : holder,
      legalEntityId,
      onDate,
      source,
      key: key(),
    });
  const move = (unitId: string, state: UnitState | 'back') =>
    units.moveUnitState(c, { unitId, to: state, source });
  const cost = (unitId: string, amount: Money, more: Partial<Cost> = {}) =>
    units.addUnitCost(c, {
      unitId,
      kind: 'work',
      amount,
      legalEntityId: E1,
      date: D(2),
      source,
      key: key(),
      ...more,
    });
  const purchase = (unitId: string, amount: Money | null, more: Partial<Purchase> = {}) =>
    units.setUnitPurchaseCost(c, {
      unitId,
      holdingId: units.fields(unitId)?.holding_id as string,
      amount,
      legalEntityId: E1,
      date: D(2),
      by: 'module',
      source,
      key: key(),
      ...more,
    });
  const close = (unitId: string, onDate: string, price: Money) =>
    units.closeSalePeriod(c, { unitId, onDate, reason: 'sold', price, source, key: key() });
  /** For sale, sold at `price`; answers the id of the period. */
  const sell = async (unitId: string, price: Money, onDate = D(3)) => {
    await move(unitId, 'for_sale');
    await close(unitId, onDate, price);
    await move(unitId, 'sold');
    return (await units.unitSales(ctx, [unitId])).at(-1)?.id as string;
  };
  const view = (unitId: string) => {
    const f = units.fields(unitId) ?? {};
    return {
      state: f.state,
      holding: f.holding,
      received_on: f.received_on,
      in_stock_since: f.in_stock_since,
      acquired_on: f.acquired_on,
      disposed_on: f.disposed_on,
      days_held: f.days_held,
      cost_total: f.cost_total,
    };
  };
  const names = (name: string) =>
    units
      .events()
      .filter((e) => e.name === name)
      .map((e) => e.payload);
  const bring = (row: number, more: Partial<BringIn> = {}): BringIn => ({
    row,
    profile: PROFILE,
    identifiers: [],
    branchId: null,
    legalEntityId: E1,
    holder: 'own',
    state: 'received',
    acquiredOn: D(1),
    receivedOn: D(1),
    ...more,
  });
  return {
    units,
    ctx,
    c,
    key,
    incoming,
    take,
    order,
    to,
    move,
    cost,
    purchase,
    close,
    sell,
    view,
    names,
    bring,
  };
}
