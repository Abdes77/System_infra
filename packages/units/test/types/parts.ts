// Compiled only (`pnpm typecheck`), never run: the calls parts 49, 50, 53, 54, 55 and 57 write against
// `UnitsApi`, with a pretend server's handles. A name or a type that no longer fits them is an error here.
import type {
  Money,
  SaleNetReader,
  Subject,
  UnitCostEntry,
  UnitHolding,
  UnitProfile,
  UnitSalePeriod,
  UnitState,
  UnitsApi,
} from '../../src/index.ts';
import { createPretendedUnits } from '../../src/testing/index.ts';

type Ctx = { tenantId: string; userId: string | null };
type Tx = { query: (text: string) => Promise<unknown[]> };
type Change = { ctx: Ctx; tx: Tx; audit: (action: string) => void };
type Db = { transaction: <T>(run: (tx: Tx) => Promise<T>) => Promise<T> };
type SchemaView = { types: ReadonlyMap<string, RecordTypeDef> };
type RecordTypeDef = { id: string; key: string };

/** What the server binds the handles to (TIP2). */
export type ServerLike = {
  ctx: Ctx;
  change: Change;
  tx: Tx;
  db: Db;
  schema: SchemaView;
  type: RecordTypeDef;
};
type Units = UnitsApi<ServerLike>;

/** The stand-in is the server's `UnitsApi` for whoever names the server's handles. */
export const pretended: Units = createPretendedUnits<ServerLike>();

const eur = (amount: number): Money => ({ amount, currency: 'EUR' });
const day = '2026-12-24';

/** Part 49: buys a unit, orders one, sets its purchase cost, and lets one go. */
export async function part49(units: Units, c: Change, source: Subject, seller: Subject) {
  const profile: UnitProfile = {
    classKey: 'general',
    title: 'Unit 1',
    modelYear: 2024,
    usage: { value: '120.5', at: '2026-12-24T09:00:00.000Z' },
    fields: { f1: 'text', f2: 3, f3: true, f4: eur(100), f5: ['a', 'b'] },
  };
  await units.lockIdentifiers(c.tx, ['A 1']);
  await units.lockUnits(c.tx, ['u1']);
  const taken = await units.receiveUnit(c, {
    unitId: 'u1',
    profile,
    identifiers: [{ kind: 'serial', value: 'A 1', main: true }],
    branchId: null,
    legalEntityId: 'l1',
    holder: { kind: 'consigned', party: seller },
    onDate: day,
    undoesSale: 's1',
    source,
    key: 'k1',
  });
  const how: 'intake' | 'arrival' | 'return' = taken.how;
  const ordered = await units.orderUnit(c, {
    unitId: 'u2',
    profile,
    identifiers: [],
    branchId: 'b1',
    legalEntityId: 'l1',
    holder: 'own',
    expectedOn: '2027-01-15',
    source,
    key: 'k2',
  });
  const cost = await units.setUnitPurchaseCost(c, {
    unitId: ordered.unitId,
    holdingId: ordered.holdingId,
    amount: eur(1_000_000),
    legalEntityId: 'l1',
    date: day,
    by: 'module',
    source: { ...source, line: '1' },
    key: 'k3',
  });
  const costId: string | null = cost.costId;
  const gone = await units.changeUnitHolder(c, {
    unitId: 'u1',
    to: null,
    onDate: day,
    source,
    key: 'k4',
  });
  const holdingId: string | null = gone.holdingId;
  units.registerPurchaseOwner({ module: 'buying', isOn: (ctx) => ctx.tenantId !== '' });
  units.registerSaleOwner({ module: 'sales', isOn: async (ctx) => ctx.userId !== null });
  return { how, costId, holdingId };
}

/** Part 50: moves a unit on as its preparation goes, and books what bringing it cost. */
export async function part50(units: Units, c: Change, source: Subject): Promise<UnitState> {
  const moved = await units.moveUnitState(c, {
    unitId: 'u1',
    to: 'ready',
    onlyFrom: ['received', 'in_preparation'],
    source,
  });
  if (moved.reason === 'fields_missing') return moved.missing.length > 0 ? moved.from : 'received';
  await units.addUnitCost(c, {
    unitId: 'u1',
    kind: 'transport',
    amount: eur(25_000),
    legalEntityId: 'l1',
    date: day,
    source,
    key: 'k1',
    note: 'brought from the seller',
  });
  return moved.from;
}

/** Part 53: the price without tax, the margin of a sale, and a cover that is expected. */
export async function part53(units: Units, ctx: Ctx, c: Change, source: Subject) {
  const reader: SaleNetReader<Ctx> = async (own, { unitId, gross, onDate }) =>
    own.tenantId === unitId || onDate < day
      ? null
      : { net: gross, scheme: 'margin', from: 'posted_invoice' };
  units.registerSaleNet('margin', reader);
  await units.addUnitCost(c, {
    unitId: 'u1',
    kind: 'cover',
    expected: true,
    amount: eur(5_000),
    legalEntityId: 'l1',
    date: day,
    source,
    key: 'k1',
  });
  const sales: UnitSalePeriod[] = await units.unitSales(ctx, ['u1']);
  const margin = await units.unitMargin(ctx, 'u1');
  // Absent is hidden, `null` is none.
  const hidden = sales.some(({ salePrice }) => salePrice === undefined);
  return margin?.state === 'complete' && !hidden ? margin.margin : null;
}

/** Part 54: whose a unit is when it is lent, and what it was used, from a job without a person. */
export async function part54(units: Units, ctx: Ctx, tx: Tx, db: Db, source: Subject) {
  const at = new Date('2026-12-24T09:00:00.000Z');
  const holder = await units.unitHolder(ctx, 'u1', at);
  const owner: string | null = holder.kind === 'other' ? holder.ownerId : null;
  const holders = await units.unitHolders(units.unitsJobCtx(tx, 'reminders'), ['u1', 'u2'], at);
  const readings = await units.unitReadings(ctx, 'u1', { from: at });
  const newest: { measure: string; amount: string; at: Date } | undefined = readings[0];
  const c = units.unitsJobChange(tx, db, { why: 'reminders', requestId: 'r1' });
  const added = await units.addUnitReading(c, { unitId: 'u1', value: '130', at, source });
  return { owner, known: holders.size, newest, lower: added.lowerThanLast };
}

/** Part 55: value moved from one unit to another by two entries with one source, told apart by the line. */
export async function part55(units: Units, c: Change, source: Subject): Promise<string[]> {
  const entry = { kind: 'goods', legalEntityId: 'l1', date: day } as const;
  const off = await units.addUnitCost(c, {
    ...entry,
    unitId: 'u1',
    amount: eur(-8_000),
    source: { ...source, line: '1' },
    key: 'k1:1',
  });
  const on = await units.addUnitCost(c, {
    ...entry,
    unitId: 'u2',
    holdingId: 'h2',
    amount: eur(8_000),
    source: { ...source, line: '2' },
    key: 'k1:2',
  });
  return [off.id, on.id];
}

/** Part 57: the entries that have no rate yet, by the holding of the legal entity they belong to. */
export async function part57(units: Units, ctx: Ctx): Promise<UnitCostEntry[]> {
  const holdings: UnitHolding[] = await units.unitHoldings(ctx, ['u1']);
  const ours = new Set(holdings.filter((h) => h.kind === 'own' && !h.undone).map((h) => h.id));
  const entries = await units.unitCostEntries(ctx, ['u1']);
  const withoutRate: UnitCostEntry = {
    id: 'c1',
    unitId: 'u1',
    holdingId: 'h1',
    kind: 'work',
    expected: false,
    amount: { amount: 100, currency: 'SEK' },
    base: null,
    date: day,
    legalEntityId: 'l1',
    source: { typeId: 'bill', id: 'b1', line: '1' },
    reverses: null,
    reversed: false,
    note: null,
    at: '2026-12-24T09:00:00.000Z',
  };
  return [...entries, withoutRate].filter((e) => e.base === null && ours.has(e.holdingId));
}

/** What must not compile. */
export async function refused(units: Units, ctx: Ctx, c: Change, source: Subject) {
  // @ts-expect-error a change is no context
  await units.unitHoldings(c, ['u1']);
  // @ts-expect-error a context is no change
  await units.placeUnitHold(ctx, { unitId: 'u1', reasonKey: 'other' });
  // @ts-expect-error a transaction is no database
  units.unitsJobChange(c.tx, c.tx, { why: 'x', requestId: 'r1' });
  // @ts-expect-error a function of the server with another change is no member of this server's units
  const other: Units['placeUnitHold'] = async (_c: { other: true }) => ({ id: 'x' });
  // @ts-expect-error the answer does not say where the scheme was read from
  units.registerSaleNet('ordinary', async (_ctx, { gross }) => ({
    net: gross,
    scheme: 'ordinary',
  }));
  // @ts-expect-error no scheme of the list
  units.registerSaleNet('unknown', async () => null);
  const order = {
    unitId: 'u1',
    profile: { classKey: 'general' },
    identifiers: [],
    branchId: null,
    legalEntityId: 'l1',
    source,
    key: 'k1',
  };
  // @ts-expect-error a customer's unit is not ordered
  await units.orderUnit(c, { ...order, holder: { kind: 'customer', party: source } });
  // @ts-expect-error an order undoes no sale
  await units.orderUnit(c, { ...order, holder: 'own', undoesSale: 's1' });
  // @ts-expect-error `unitId` is not the caller's to give
  await units.intakeUnit(ctx, { ...order, commandId: 'c1', holder: 'own', unitId: 'u1' });
  return other;
}

/** Every member of the interface: one that is missing or not named here is an error. */
export const MEMBERS: Record<keyof UnitsApi, 'read' | 'write' | 'commit' | 'job' | 'register'> = {
  unitType: 'read',
  findUnits: 'read',
  unitHolder: 'read',
  unitHolders: 'read',
  unitForSale: 'read',
  unitHoldings: 'read',
  unitCostEntries: 'read',
  unitSales: 'read',
  unitClass: 'read',
  unitMargin: 'read',
  canSeeUnitCosts: 'read',
  unitReadings: 'read',
  lockIdentifiers: 'write',
  lockUnits: 'write',
  receiveUnit: 'write',
  orderUnit: 'write',
  changeUnitHolder: 'write',
  moveUnitState: 'write',
  moveUnitToBranch: 'write',
  addUnitReading: 'write',
  addUnitCost: 'write',
  setUnitPurchaseCost: 'write',
  reverseUnitCost: 'write',
  openSalePeriod: 'write',
  setSalePrice: 'write',
  closeSalePeriod: 'write',
  placeUnitHold: 'write',
  bringInUnits: 'commit',
  intakeUnit: 'commit',
  unitsJobCtx: 'job',
  unitsJobChange: 'job',
  registerPurchaseOwner: 'register',
  registerSaleOwner: 'register',
  registerSaleNet: 'register',
};
