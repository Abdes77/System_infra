// The whole `UnitsApi` in memory, with the refusals of the real one, for the tests of the parts that work with
// units before the server has them. It asks the rule files and copies none of their rules.
import type { UnitsApi, UnitsHandles } from '../api.ts';
import { SALE_NET_ORDER } from '../margin.ts';
import { UnitRefusal } from '../refusal.ts';
import { bringIn } from './bring-in.ts';
import {
  addCost,
  askedPrice,
  closeSale,
  openSale,
  reverseCost,
  setPrice,
  setPurchase,
} from './money.ts';
import type { PretendedOptions, PretendedUnits } from './options.ts';
import * as read from './read.ts';
import { Store } from './store.ts';
import {
  addReading,
  changeHolder,
  decide,
  move,
  moveToBranch,
  order,
  placeHold,
  receive,
} from './units.ts';

type Owner = Parameters<UnitsApi['registerPurchaseOwner']>[0];

/** A key has been used: the first answer again, marked as such. */
const repeated = <T extends { repeated: boolean }>(first: T): T => ({ ...first, repeated: true });
const same = <T>(first: T): T => first;

export function createPretendedUnits<H extends UnitsHandles = UnitsHandles>(
  options: PretendedOptions<H> = {},
): PretendedUnits<H> {
  const s = new Store(options);
  const readers: read.Readers = {};
  const owners: { purchase?: Owner; sale?: Owner } = {};

  function register(what: 'purchase' | 'sale', owner: Owner): void {
    if (owners[what]) throw new Error(`a ${what} owner is registered already`);
    owners[what] = owner;
  }

  const api: UnitsApi = {
    unitType: () => s.type,
    findUnits: async (ctx, { identifier }) => read.findUnits(s, ctx, identifier),
    unitHolder: async (ctx, unitId, at) => read.holder(s, ctx, unitId, at),
    unitHolders: async (ctx, unitIds, at) => read.holders(s, ctx, unitIds, at),
    unitForSale: async (_ctx, unitId) => read.forSale(s, unitId),
    unitHoldings: async (ctx, unitIds) => read.holdings(s, ctx, unitIds),
    unitCostEntries: async (ctx, unitIds) => read.costEntries(s, ctx, unitIds),
    unitSales: async (ctx, unitIds) => read.sales(s, ctx, unitIds),
    unitClass: async (_ctx, classKey) => structuredClone(s.classOf(classKey)),
    unitMargin: (ctx, unitId) => read.margin(s, readers, ctx, unitId),
    canSeeUnitCosts: (ctx) => s.visible(ctx).has('cost_total'),
    unitReadings: async (ctx, unitId, { from }) => read.readings(s, ctx, unitId, from),

    // Nothing to lock: one call at a time changes the memory.
    lockIdentifiers: async () => {},
    lockUnits: async () => {},
    receiveUnit: async (_c, i) => s.keyed('receiveUnit', i.key, repeated, () => receive(s, i)),
    orderUnit: async (_c, i) => s.keyed('orderUnit', i.key, repeated, () => order(s, i)),
    changeUnitHolder: async (_c, i) =>
      s.keyed('changeUnitHolder', i.key, repeated, () => changeHolder(s, i)),
    moveUnitState: async (_c, i) => s.write(() => move(s, i)),
    moveUnitToBranch: async (_c, i) => s.write(() => moveToBranch(s, i)),
    addUnitReading: async (_c, i) =>
      s.keyed('addUnitReading', i.key, same, () => {
        const u = s.unit(i.unitId);
        // An invalid date has no text; the empty one is refused as any other bad time.
        const at = Number.isNaN(i.at.getTime()) ? '' : i.at.toISOString();
        return addReading(s, u, i.value, at);
      }),
    addUnitCost: async (_c, i) => s.keyed('addUnitCost', i.key, repeated, () => addCost(s, i)),
    setUnitPurchaseCost: async (_c, i) => {
      const again = s.replay<{ costId: string | null; repeated: boolean }>(
        'setUnitPurchaseCost',
        i.key,
        repeated,
      );
      if (again) return again;
      // Asked before the change, which does not wait.
      const owned = i.by === 'person' && (await owners.purchase?.isOn(s.caller()));
      return s.keyed('setUnitPurchaseCost', i.key, repeated, () => {
        if (owned) throw new UnitRefusal('purchase_has_owner');
        return setPurchase(s, i);
      });
    },
    reverseUnitCost: async (_c, i) =>
      s.keyed('reverseUnitCost', i.key, repeated, () => reverseCost(s, i)),
    openSalePeriod: async (_c, i) =>
      s.keyed('openSalePeriod', i.key, repeated, () => openSale(s, i)),
    setSalePrice: async (_c, i) =>
      s.keyed(
        'setSalePrice',
        i.key,
        () => ({ changed: false }),
        () => setPrice(s, i),
      ),
    closeSalePeriod: async (_c, i) =>
      s.keyed('closeSalePeriod', i.key, same, () => closeSale(s, i)),
    placeUnitHold: async (_c, i) => s.write(() => placeHold(s, i)),

    bringInUnits: async (_ctx, i) => bringIn(s, i.commandId, i.units),
    intakeUnit: async (_ctx, { commandId, ...i }) =>
      s.keyed('intakeUnit', commandId, repeated, () => {
        const { unitId } = receive(s, { ...i, unitId: s.newId(), key: commandId });
        return { unitId, repeated: false };
      }),

    unitsJobCtx: () => s.caller(),
    unitsJobChange: () => ({}),

    registerPurchaseOwner: (owner) => register('purchase', owner),
    registerSaleOwner: (owner) => register('sale', owner),
    registerSaleNet: (scheme, reader) => {
      if (!SALE_NET_ORDER.includes(scheme)) throw new RangeError(`no sale scheme "${scheme}"`);
      if (readers[scheme]) throw new Error(`a reader of "${scheme}" is registered already`);
      readers[scheme] = reader;
    },
  };

  const pretended: PretendedUnits = {
    ...api,
    ctx: (o) => s.caller(o?.hidden),
    fields: (unitId) => structuredClone(s.find(unitId)?.f ?? null),
    setAskedPrice: (unitId, price) => s.write(() => askedPrice(s, unitId, price)),
    decideHold: (holdId) => s.write(() => decide(s, holdId)),
    events: () => structuredClone(s.data.events),
    onEvent: (listener) => s.onEvent(listener),
    snapshot: () => s.snapshot(),
    restore: (snapshot) => s.restore(snapshot),
  };
  // The handles are opaque here; the caller names its own.
  return pretended as unknown as PretendedUnits<H>;
}
