// The moves between the states of a unit (design part 48, D20, D20a and 3.2): the one table of the product.
// The server and the stand-in both ask `canMove`.
import type { HoldingValue, UnitState } from './types.ts';

/** `both` is for a person and a module, `person` for a person only, `order` for `orderUnit` alone. */
export type MoveTargets = {
  both: readonly UnitState[];
  person: readonly UnitState[];
  order: readonly UnitState[];
  back: boolean;
};

function targets(
  both: UnitState[],
  more: { person?: UnitState[]; order?: UnitState[]; back?: boolean } = {},
): MoveTargets {
  return Object.freeze({
    both: Object.freeze(both),
    person: Object.freeze(more.person ?? []),
    order: Object.freeze(more.order ?? []),
    back: more.back ?? false,
  });
}

export const UNIT_MOVES: Readonly<Record<UnitState, MoveTargets>> = Object.freeze({
  expected: targets(['received', 'for_sale', 'reserved', 'sold', 'archived']),
  received: targets(['in_preparation', 'ready', 'for_sale', 'reserved', 'sold', 'archived']),
  in_preparation: targets(['ready', 'received', 'for_sale', 'reserved', 'sold', 'archived']),
  ready: targets(['for_sale', 'reserved', 'sold', 'in_preparation', 'archived']),
  for_sale: targets(['reserved', 'sold', 'archived'], {
    person: ['ready', 'in_preparation', 'received', 'expected'],
  }),
  reserved: targets(['sold', 'for_sale'], { back: true }),
  sold: targets(['delivered'], { back: true }),
  delivered: targets(['received', 'archived'], { order: ['expected'] }),
  archived: targets(['received', 'expected']),
});

/** What a pack takes away from the table; it never adds. */
export type PackMoves = {
  hidden: readonly UnitState[];
  forbidden: readonly (readonly [UnitState, UnitState])[];
};

export type MoveAsked = {
  by: 'person' | 'module';
  holding: HoldingValue;
  arrived: boolean;
  onHold: boolean;
  pack?: PackMoves | null;
  saleOwned?: boolean;
  onlyFrom?: readonly UnitState[];
  missing?: readonly string[];
  backTo?: UnitState | null;
  holderChanged?: boolean;
};

export type MoveRefusal =
  | 'other_state'
  | 'same'
  | 'sale_has_owner'
  | 'stays'
  | 'not_allowed'
  | 'not_ours'
  | 'not_arrived'
  | 'on_hold'
  | 'fields_missing';

export type MoveAnswer = { ok: true; to: UnitState } | { ok: false; reason: MoveRefusal };

/** A holding under which a unit is ours to sell: our own, or consigned to us. */
function ours(holding: HoldingValue): boolean {
  return holding === 'own' || holding === 'consigned';
}

/** A state of an agreed sale, whose moves belong to the owner of sales while there is one (D20a). */
function ofSale(state: UnitState | 'back'): boolean {
  return state === 'reserved' || state === 'sold';
}

/** A state no unit goes to while a hold is open (D23). */
function stoppedByHold(state: UnitState): boolean {
  return state === 'for_sale' || state === 'reserved' || state === 'sold' || state === 'delivered';
}

function refused(reason: MoveRefusal): MoveAnswer {
  return { ok: false, reason };
}

/** The reasons both a named target and `back` can meet before the table is asked (rules 1 to 4). */
function refusedAtOnce(
  from: UnitState,
  to: UnitState | 'back',
  asked: MoveAsked,
): MoveRefusal | null {
  if (asked.onlyFrom && !asked.onlyFrom.includes(from)) return 'other_state';
  if (to === from) return 'same';
  if (asked.by === 'person' && asked.saleOwned) {
    if (ofSale(from) || ofSale(to) || to === 'delivered') return 'sale_has_owner';
  }
  if (asked.by === 'module' && (to === 'in_preparation' || to === 'ready')) {
    if (from === 'for_sale' || ofSale(from)) return 'stays';
  }
  return null;
}

/** `back` undoes a reservation or a sale: no pack stops it, and a hold only by where it would land. */
function canMoveBack(from: UnitState, asked: MoveAsked): MoveAnswer {
  const to = asked.backTo;
  if (!UNIT_MOVES[from].back || !to) return refused('not_allowed');
  if (from === 'sold' && (asked.holderChanged || !ours(asked.holding))) return refused('not_ours');
  // As the named move to `for_sale` asks.
  if (to === 'for_sale' && !ours(asked.holding)) return refused('not_ours');
  if (asked.onHold && stoppedByHold(to)) return refused('on_hold');
  return { ok: true, to };
}

function inTable(from: UnitState, to: UnitState, asked: MoveAsked): boolean {
  const moves = UNIT_MOVES[from];
  if (!moves.both.includes(to) && !(asked.by === 'person' && moves.person.includes(to))) {
    return false;
  }
  if (asked.pack?.hidden.includes(to)) return false;
  if (asked.pack?.forbidden.some(([a, b]) => a === from && b === to)) return false;
  // Taken off sale, a unit that is here is not expected any more.
  return !(from === 'for_sale' && to === 'expected' && asked.arrived);
}

function isOursEnough(from: UnitState, to: UnitState, holding: HoldingValue): boolean {
  if (to === 'for_sale' || ofSale(to) || (from === 'archived' && to === 'expected')) {
    return ours(holding);
  }
  // Coming back needs a holding that is open; without one `receiveUnit` names the holder.
  const returns = to === 'received' && (from === 'delivered' || from === 'archived');
  return !(returns && holding === 'none');
}

function needsArrival(from: UnitState, to: UnitState): boolean {
  if (to === 'delivered') return true;
  return from === 'for_sale' && (to === 'ready' || to === 'in_preparation' || to === 'received');
}

/** Whether a unit may go from one state to another, and the first reason against it. */
export function canMove(from: UnitState, to: UnitState | 'back', asked: MoveAsked): MoveAnswer {
  const early = refusedAtOnce(from, to, asked);
  if (early) return refused(early);
  if (to === 'back') return canMoveBack(from, asked);
  if (!inTable(from, to, asked)) return refused('not_allowed');
  if (!isOursEnough(from, to, asked.holding)) return refused('not_ours');
  if (!asked.arrived && needsArrival(from, to)) return refused('not_arrived');
  if (asked.onHold && stoppedByHold(to)) return refused('on_hold');
  if ((to === 'ready' || to === 'for_sale') && asked.missing?.length) {
    return refused('fields_missing');
  }
  return { ok: true, to };
}

/** The state before the reservation or the sale. `history` is oldest first. */
export function backState(
  history: readonly { from: UnitState | null; to: UnitState }[],
  now: { arrived: boolean; onHold: boolean },
): UnitState | null {
  const passedOver = (state: UnitState) => ofSale(state) || (now.onHold && state === 'for_sale');
  const before = history
    .flatMap(({ from, to }) => [from, to])
    .findLast((state): state is UnitState => state !== null && !passedOver(state));
  // Under a hold there is always an answer: where a unit stands that was never anything but on sale.
  const found = before ?? (now.onHold ? 'expected' : null);
  return found === 'expected' && now.arrived ? 'received' : found;
}

/** Whether a unit is for sale, and the first reason why not. */
export function forSaleOf(
  unit: {
    state: UnitState;
    holding: HoldingValue;
    onHold: boolean;
    receivedOn: string | null;
  } | null,
): {
  forSale: boolean;
  arrived: boolean;
  reason: null | 'not_found' | 'not_ours' | 'state' | 'on_hold';
} {
  if (!unit) return { forSale: false, arrived: false, reason: 'not_found' };
  const reason = !ours(unit.holding)
    ? 'not_ours'
    : unit.state !== 'for_sale'
      ? 'state'
      : unit.onHold
        ? 'on_hold'
        : null;
  return { forSale: reason === null, arrived: unit.receivedOn !== null, reason };
}

/**
 * `sold_waiting`: no period is open, and the last one of the present holding is sold, not undone, and was
 * closed since the unit last left `sold` (or the unit never was `sold`). A finished sale of a unit that was
 * delivered and came back is therefore `none`.
 */
export type SaleNow = 'open' | 'sold_waiting' | 'none';

/** What a move does to the sale period. */
export function saleOnMove(
  to: UnitState,
  period: SaleNow,
): 'open' | 'keep' | 'withdraw' | 'sell' | 'none' {
  if (to === 'for_sale') return period === 'open' ? 'keep' : 'open';
  if (to === 'reserved' || to === 'in_preparation') return period === 'open' ? 'keep' : 'none';
  if (to === 'sold') return period === 'sold_waiting' ? 'keep' : 'sell';
  return period === 'open' ? 'withdraw' : 'none';
}
