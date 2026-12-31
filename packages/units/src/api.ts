// The functions the server offers for units (design part 48, 10.2 with the additions of section 18, which
// wins where the two differ). The modules that work with units are written and tested against this type; the
// server's `units/index.ts` has these members.
//
// `UnitsHandles` is how a package that imports nothing names the server's own types: the server binds them
// once (TIP2). A member is a property with a function type, not a method, so that a wrong handle is an error.
//
// A writing function runs in the caller's change and does not ask whether a person may do it. A refusal is
// thrown as `UnitRefusal` before the first write. The same `key` again changes nothing (`repeated`).
import type { SaleNetReader, SaleScheme } from './margin.ts';
import type {
  BringIn,
  Money,
  Subject,
  UnitClass,
  UnitCostEntry,
  UnitCostKind,
  UnitHolder,
  UnitHolderAsked,
  UnitHolding,
  UnitIssue,
  UnitMargin,
  UnitProfile,
  UnitSalePeriod,
  UnitState,
} from './types.ts';

/** `ctx`: who reads; `change`: the caller's change; `schema` and `type`: the view of the record types and one. */
export type UnitsHandles = {
  ctx: unknown;
  change: unknown;
  tx: unknown;
  db: unknown;
  schema: unknown;
  type: unknown;
};

/** The answer of `moveUnitState`. `from` is the state before the call, `missing` the keys of empty fields. */
export type UnitMoved =
  | { moved: true; reason: null; from: UnitState }
  | {
      moved: false;
      reason:
        | 'same'
        | 'stays'
        | 'not_allowed'
        | 'on_hold'
        | 'not_ours'
        | 'not_arrived'
        | 'other_state';
      from: UnitState;
    }
  | { moved: false; reason: 'fields_missing'; from: UnitState; missing: string[] };

/** What a unit that comes in or is ordered has in common. */
type Incoming = {
  unitId: string;
  profile: UnitProfile;
  identifiers: { kind: string; value: string; main?: boolean }[];
  branchId: string | null;
  legalEntityId: string;
  onDate?: string;
  source: Subject;
  key: string;
};
/** `undoesSale` is the id of the sale period that is undone. */
type Received = Incoming & { holder: UnitHolderAsked; undoesSale?: string };

export type UnitsApi<H extends UnitsHandles = UnitsHandles> = {
  // Reading

  /** `null`: this workspace has no units. */
  unitType: (schema: H['schema']) => H['type'] | null;
  /** `released`: the unit once had the identifier. */
  findUnits: (
    ctx: H['ctx'],
    i: { identifier: string },
  ) => Promise<
    { id: string; title: string; classKey: string | null; kind: string; released: boolean }[]
  >;
  unitHolder: (ctx: H['ctx'], unitId: string, at: Date) => Promise<UnitHolder>;
  /** At most 200 ids. */
  unitHolders: (ctx: H['ctx'], unitIds: string[], at: Date) => Promise<Map<string, UnitHolder>>;
  unitForSale: (
    ctx: H['ctx'],
    unitId: string,
  ) => Promise<{
    forSale: boolean;
    arrived: boolean;
    reason: null | 'state' | 'on_hold' | 'not_ours' | 'not_found';
  }>;
  /** At most 200 ids; oldest first. */
  unitHoldings: (ctx: H['ctx'], unitIds: string[]) => Promise<UnitHolding[]>;
  /** Empty for a caller to whom costs are hidden: ask `canSeeUnitCosts` to tell. */
  unitCostEntries: (ctx: H['ctx'], unitIds: string[]) => Promise<UnitCostEntry[]>;
  unitSales: (ctx: H['ctx'], unitIds: string[]) => Promise<UnitSalePeriod[]>;
  /** From the pack that brought the class, retired ones too; `null`: unknown. */
  unitClass: (ctx: H['ctx'], classKey: string) => Promise<UnitClass | null>;
  /** `null`: no price, or the costs or the price it needs are hidden. */
  unitMargin: (ctx: H['ctx'], unitId: string) => Promise<UnitMargin | null>;
  canSeeUnitCosts: (ctx: H['ctx']) => boolean;
  /** Newest first, at most 200; empty for a caller to whom the use of a unit is hidden. */
  unitReadings: (
    ctx: H['ctx'],
    unitId: string,
    i: { from?: Date },
  ) => Promise<{ measure: string; amount: string; at: Date }[]>;

  // Writing, in the caller's change

  /** All values of the change at once, before any row is locked. */
  lockIdentifiers: (tx: H['tx'], values: string[]) => Promise<void>;
  /** After the identifiers. */
  lockUnits: (tx: H['tx'], ids: string[]) => Promise<void>;
  receiveUnit: (
    c: H['change'],
    i: Received,
  ) => Promise<{
    unitId: string;
    holdingId: string;
    how: 'intake' | 'arrival' | 'return';
    repeated: boolean;
  }>;
  /** `onDate` is the day of the order. The unit is on its way, and no event is raised. */
  orderUnit: (
    c: H['change'],
    i: Incoming & {
      holder: 'own' | { kind: 'consigned'; party: Subject };
      expectedOn?: string;
    },
  ) => Promise<{ unitId: string; holdingId: string; repeated: boolean }>;
  /** `to: null`: the unit has left us and nobody is named. */
  changeUnitHolder: (
    c: H['change'],
    i: {
      unitId: string;
      to: UnitHolderAsked | null;
      legalEntityId?: string;
      onDate: string;
      source: Subject;
      key: string;
    },
  ) => Promise<{ holdingId: string | null; repeated: boolean }>;
  /** With `onlyFrom` nothing is written when the unit is in another state. */
  moveUnitState: (
    c: H['change'],
    i: {
      unitId: string;
      to: UnitState | 'back';
      onlyFrom?: readonly UnitState[];
      source: Subject;
      reason?: string;
    },
  ) => Promise<UnitMoved>;
  moveUnitToBranch: (
    c: H['change'],
    i: { unitId: string; orgUnitId: string; at: Date; source: Subject },
  ) => Promise<{ moved: boolean }>;
  addUnitReading: (
    c: H['change'],
    i: { unitId: string; value: string; at: Date; source: Subject; key?: string },
  ) => Promise<{ accepted: true; lowerThanLast: boolean }>;
  /** Without `holdingId` the day decides. `purchase` is refused unless it is `expected`. */
  addUnitCost: (
    c: H['change'],
    i: {
      unitId: string;
      kind: UnitCostKind;
      expected?: boolean;
      amount: Money;
      legalEntityId: string;
      date: string;
      holdingId?: string;
      source: Subject & { line?: string };
      key: string;
      note?: string;
    },
  ) => Promise<{ id: string; repeated: boolean }>;
  /** `amount: null` only takes back the one that counts. */
  setUnitPurchaseCost: (
    c: H['change'],
    i: {
      unitId: string;
      holdingId: string;
      amount: Money | null;
      legalEntityId: string;
      date: string;
      by: 'module' | 'person' | 'import';
      source: Subject & { line?: string };
      key: string;
    },
  ) => Promise<{ costId: string | null; repeated: boolean }>;
  reverseUnitCost: (
    c: H['change'],
    i: { costId: string; key: string; note?: string },
  ) => Promise<{ id: string; repeated: boolean }>;
  openSalePeriod: (
    c: H['change'],
    i: { unitId: string; onDate: string; source: Subject; key: string },
  ) => Promise<{ id: string; repeated: boolean }>;
  /** Only for a sold period. `was` is the price the caller worked the new one out from. */
  setSalePrice: (
    c: H['change'],
    i: {
      periodId: string;
      was: Money;
      price: Money;
      reason?: string;
      source: Subject;
      key: string;
    },
  ) => Promise<{ changed: boolean }>;
  closeSalePeriod: (
    c: H['change'],
    i: {
      unitId: string;
      onDate: string;
      reason: 'sold' | 'withdrawn' | 'other';
      price?: Money;
      internal?: boolean;
      source: Subject;
      key: string;
    },
  ) => Promise<{ closed: boolean }>;
  placeUnitHold: (
    c: H['change'],
    i: { unitId: string; reasonKey: string; text?: string; lookupId?: string },
  ) => Promise<{ id: string }>;

  // With a commit of its own

  /** At most 200 units; one answer per row. */
  bringInUnits: (
    ctx: H['ctx'],
    i: { commandId: string; units: BringIn[] },
  ) => Promise<{ row: number; unitId?: string; issues?: UnitIssue[] }[]>;
  intakeUnit: (
    ctx: H['ctx'],
    i: { commandId: string } & Omit<Received, 'unitId' | 'key'>,
  ) => Promise<{ unitId: string; repeated: boolean }>;

  // For a job without a person

  /** What is read with it is never an answer to a person. */
  unitsJobCtx: (tx: H['tx'], why: string) => H['ctx'];
  /** A change whose actor is neither a user nor staff; every writing function takes it. */
  unitsJobChange: (tx: H['tx'], db: H['db'], i: { why: string; requestId: string }) => H['change'];

  // Registrations in code, when a module loads

  /** One owner at most. While it is on, only its module sets the purchase cost (D21). */
  registerPurchaseOwner: (owner: {
    module: string;
    isOn: (ctx: H['ctx']) => boolean | Promise<boolean>;
  }) => void;
  /** One owner at most. While it is on, a person does not reserve, sell or deliver by hand (D20a). */
  registerSaleOwner: (owner: {
    module: string;
    isOn: (ctx: H['ctx']) => boolean | Promise<boolean>;
  }) => void;
  /** One reader for each scheme (D22). */
  registerSaleNet: (scheme: SaleScheme, reader: SaleNetReader<H['ctx']>) => void;
};
