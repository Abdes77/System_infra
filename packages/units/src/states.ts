// The moves between the states of a unit (design part 48, D20, D20a and 3.2). The signatures are final
// (TIP9S01); TIP9S02 writes the table and the rules.
import { pending } from './pending.ts';
import type { HoldingValue, UnitState } from './types.ts';

/** `both` is for a person and a module, `person` for a person only, `order` for `orderUnit` alone. */
export type MoveTargets = {
  both: readonly UnitState[];
  person: readonly UnitState[];
  order: readonly UnitState[];
  back: boolean;
};

// pending: TIP9S02
export const UNIT_MOVES = Object.freeze({}) as Readonly<Record<UnitState, MoveTargets>>;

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

/** Whether a unit may go from one state to another, and the first reason against it. */
export function canMove(from: UnitState, to: UnitState | 'back', asked: MoveAsked): MoveAnswer {
  return pending('TIP9S02', from, to, asked);
}

/** The state before the reservation or the sale. `history` is oldest first. */
export function backState(
  history: readonly { from: UnitState | null; to: UnitState }[],
  now: { arrived: boolean; onHold: boolean },
): UnitState | null {
  return pending('TIP9S02', history, now);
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
  return pending('TIP9S02', unit);
}

export type SaleNow = 'open' | 'sold_waiting' | 'none';

/** What a move does to the sale period. */
export function saleOnMove(
  to: UnitState,
  period: SaleNow,
): 'open' | 'keep' | 'withdraw' | 'sell' | 'none' {
  return pending('TIP9S02', to, period);
}
