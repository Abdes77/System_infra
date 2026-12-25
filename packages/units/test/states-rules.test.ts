// @vitest-environment node
// What holds of every move, and a fixed case for each rule of the table, `back`, "for sale" and the sale
// period.
import { describe, expect, it } from 'vitest';
import {
  backState,
  canMove,
  forSaleOf,
  HOLDING_KINDS,
  type MoveAsked,
  type PackMoves,
  type SaleNow,
  saleOnMove,
  UNIT_MOVES,
  UNIT_STATES,
  type UnitState,
} from '../src/index.ts';
import { mulberry32 } from './random.ts';

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const part of Object.values(value)) deepFreeze(part);
    Object.freeze(value);
  }
  return value;
}

/** How many of the values in `value` are objects or lists that may still change. */
function unfrozen(value: unknown): number {
  if (typeof value !== 'object' || value === null) return 0;
  const own = Object.isFrozen(value) ? 0 : 1;
  return Object.values(value).reduce<number>((sum, part) => sum + unfrozen(part), own);
}

const base: MoveAsked = { by: 'person', holding: 'own', arrived: true, onHold: false };

const answer = (from: UnitState, to: UnitState | 'back', more: Partial<MoveAsked> = {}) => {
  const got = canMove(from, to, { ...base, ...more });
  return got.ok ? `ok ${got.to}` : got.reason;
};

describe('UNIT_MOVES', () => {
  it('is frozen to the last list and names every state', () => {
    expect(Object.keys(UNIT_MOVES)).toEqual([...UNIT_STATES]);
    expect(unfrozen(UNIT_MOVES)).toBe(0);
  });

  it('only delivered has a target for an order, and it is expected', () => {
    const ordered = UNIT_STATES.filter((state) => UNIT_MOVES[state].order.length > 0);
    expect(ordered).toEqual(['delivered']);
    expect(UNIT_MOVES.delivered.order).toEqual(['expected']);
  });
});

describe('a pack only takes away, and nothing that is given changes', () => {
  it('allows a subset of the moves without it', () => {
    const random = mulberry32(48902);
    const holdings = [...HOLDING_KINDS, 'none' as const];
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;
    let added = 0;
    let taken = 0;
    for (let round = 0; round < 60; round += 1) {
      // Frozen: a write into the pack, the question or a list of it would throw.
      const pack: PackMoves = deepFreeze({
        hidden: UNIT_STATES.filter(() => random() < 0.2),
        forbidden: Array.from(
          { length: 10 },
          () => [pick(UNIT_STATES), pick(UNIT_STATES)] as const,
        ),
      });
      const asked: MoveAsked = deepFreeze({
        by: pick(['person', 'module'] as const),
        holding: pick(holdings),
        arrived: random() < 0.5,
        onHold: random() < 0.2,
        onlyFrom: [...UNIT_STATES],
        missing: [],
        backTo: pick(UNIT_STATES),
      });
      for (const from of UNIT_STATES) {
        for (const to of [...UNIT_STATES, 'back' as const]) {
          const without = canMove(from, to, asked).ok;
          const under = canMove(from, to, { ...asked, pack }).ok;
          if (under && !without) added += 1;
          if (without && !under) taken += 1;
        }
      }
    }
    expect(added).toBe(0);
    expect(taken).toBeGreaterThan(0);
  });

  it('backState leaves the history as it was', () => {
    const history = deepFreeze([{ from: 'ready' as const, to: 'sold' as const }]);
    expect(backState(history, deepFreeze({ arrived: true, onHold: true }))).toBe('ready');
    expect(history).toEqual([{ from: 'ready', to: 'sold' }]);
  });
});

describe('canMove: a case for each rule and for their order', () => {
  it('other_state comes before same', () => {
    expect(answer('ready', 'ready', { onlyFrom: ['sold'] })).toBe('other_state');
    expect(answer('ready', 'ready', { onlyFrom: ['ready'] })).toBe('same');
    expect(answer('ready', 'sold', { onlyFrom: [] })).toBe('other_state');
  });

  it('a person meets the owner of sales, a module never', () => {
    const saleOwned = true;
    expect(answer('ready', 'reserved', { saleOwned })).toBe('sale_has_owner');
    expect(answer('sold', 'ready', { saleOwned })).toBe('sale_has_owner');
    expect(answer('received', 'delivered', { saleOwned })).toBe('sale_has_owner');
    expect(answer('reserved', 'back', { saleOwned, backTo: 'ready' })).toBe('sale_has_owner');
    expect(answer('ready', 'reserved', { saleOwned, by: 'module' })).toBe('ok reserved');
    expect(answer('ready', 'for_sale', { saleOwned })).toBe('ok for_sale');
  });

  it('a module that prepares a unit on sale is told it stays; a person takes it off', () => {
    for (const from of ['for_sale', 'reserved', 'sold'] as const) {
      expect(answer(from, 'ready', { by: 'module' })).toBe('stays');
      expect(answer(from, 'in_preparation', { by: 'module' })).toBe('stays');
    }
    expect(answer('for_sale', 'in_preparation')).toBe('ok in_preparation');
    expect(answer('reserved', 'ready')).toBe('not_allowed');
  });

  it('not_allowed: the table, the asker and the pack', () => {
    expect(answer('delivered', 'expected')).toBe('not_allowed');
    expect(answer('delivered', 'expected', { by: 'module' })).toBe('not_allowed');
    expect(answer('for_sale', 'received', { by: 'module' })).toBe('not_allowed');
    expect(answer('for_sale', 'expected')).toBe('not_allowed');
    expect(answer('for_sale', 'expected', { arrived: false })).toBe('ok expected');
    const hidden: PackMoves = { hidden: ['ready'], forbidden: [] };
    expect(answer('received', 'ready', { pack: hidden })).toBe('not_allowed');
    const forbidden: PackMoves = { hidden: [], forbidden: [['received', 'sold']] };
    expect(answer('received', 'sold', { pack: forbidden })).toBe('not_allowed');
    expect(answer('ready', 'sold', { pack: forbidden })).toBe('ok sold');
  });

  it('not_ours', () => {
    expect(answer('ready', 'for_sale', { holding: 'customer' })).toBe('not_ours');
    expect(answer('ready', 'for_sale', { holding: 'consigned' })).toBe('ok for_sale');
    expect(answer('archived', 'expected', { holding: 'stored' })).toBe('not_ours');
    expect(answer('delivered', 'received', { holding: 'none' })).toBe('not_ours');
    expect(answer('archived', 'received', { holding: 'customer' })).toBe('ok received');
    expect(answer('expected', 'received', { holding: 'none' })).toBe('ok received');
  });

  it('not_arrived, then on_hold, then fields_missing', () => {
    const late = { arrived: false, onHold: true, missing: ['colour'] };
    expect(answer('sold', 'delivered', late)).toBe('not_arrived');
    expect(answer('for_sale', 'ready', late)).toBe('not_arrived');
    expect(answer('ready', 'for_sale', late)).toBe('on_hold');
    expect(answer('received', 'ready', late)).toBe('fields_missing');
    expect(answer('received', 'ready', { missing: [] })).toBe('ok ready');
    expect(answer('received', 'archived', late)).toBe('ok archived');
  });

  it('back', () => {
    expect(answer('reserved', 'back')).toBe('not_allowed');
    expect(answer('reserved', 'back', { backTo: null })).toBe('not_allowed');
    expect(answer('ready', 'back', { backTo: 'received' })).toBe('not_allowed');
    expect(answer('sold', 'back', { backTo: 'ready', by: 'module' })).toBe('ok ready');
    expect(answer('sold', 'back', { backTo: 'ready', holderChanged: true })).toBe('not_ours');
    expect(answer('sold', 'back', { backTo: 'ready', holding: 'customer' })).toBe('not_ours');
    expect(answer('reserved', 'back', { backTo: 'for_sale', onHold: true })).toBe('on_hold');
    // Back to "for sale" asks whose it is, as the named move does.
    for (const holding of ['customer', 'stored', 'none'] as const) {
      expect(answer('reserved', 'back', { backTo: 'for_sale', holding, onHold: true })).toBe(
        'not_ours',
      );
      expect(answer('reserved', 'for_sale', { holding })).toBe('not_ours');
    }
    expect(answer('reserved', 'back', { backTo: 'for_sale', holding: 'consigned' })).toBe(
      'ok for_sale',
    );
    const pack: PackMoves = { hidden: ['ready'], forbidden: [['sold', 'ready']] };
    const undo = { backTo: 'ready' as const, pack, onHold: true, missing: ['colour'] };
    expect(answer('sold', 'back', undo)).toBe('ok ready');
  });
});

describe('backState', () => {
  const path = (...states: UnitState[]) =>
    states.map((to, i) => ({ from: states[i - 1] ?? null, to }));
  const here = { arrived: true, onHold: false };
  const away = { arrived: false, onHold: false };

  it('is the last state that is neither reserved nor sold', () => {
    expect(backState(path('received', 'ready', 'reserved'), here)).toBe('ready');
    expect(backState(path('received', 'for_sale', 'reserved', 'sold'), here)).toBe('for_sale');
    expect(backState([{ from: 'ready', to: 'sold' }], here)).toBe('ready');
  });

  it('turns expected into received once the unit has come', () => {
    expect(backState(path('expected', 'reserved'), away)).toBe('expected');
    expect(backState(path('expected', 'reserved'), here)).toBe('received');
  });

  it('passes over for_sale while a hold is open', () => {
    const held = path('received', 'ready', 'for_sale', 'reserved', 'sold');
    expect(backState(held, { ...here, onHold: true })).toBe('ready');
    expect(backState(path('expected', 'for_sale', 'sold'), { ...here, onHold: true })).toBe(
      'received',
    );
  });

  it('without such a state: null, and under a hold where the unit stands', () => {
    expect(backState([], here)).toBeNull();
    expect(backState(path('reserved', 'sold'), away)).toBeNull();
    expect(backState(path('for_sale', 'sold'), { ...here, onHold: true })).toBe('received');
    expect(backState(path('for_sale', 'sold'), { ...away, onHold: true })).toBe('expected');
  });
});

describe('forSaleOf', () => {
  const unit = {
    state: 'for_sale' as UnitState,
    holding: 'own' as const,
    onHold: false,
    receivedOn: '2026-01-02' as string | null,
  };

  it('is for sale in the state for_sale alone, arrived or not', () => {
    expect(forSaleOf(unit)).toEqual({ forSale: true, arrived: true, reason: null });
    expect(forSaleOf({ ...unit, receivedOn: null })).toEqual({
      forSale: true,
      arrived: false,
      reason: null,
    });
    const others = UNIT_STATES.filter((state) => forSaleOf({ ...unit, state }).forSale);
    expect(others).toEqual(['for_sale']);
  });

  it('gives the first reason: not_found, not_ours, state, on_hold', () => {
    expect(forSaleOf(null)).toEqual({ forSale: false, arrived: false, reason: 'not_found' });
    const bad = { ...unit, state: 'sold' as const, onHold: true };
    expect(forSaleOf({ ...bad, holding: 'customer' }).reason).toBe('not_ours');
    expect(forSaleOf(bad).reason).toBe('state');
    expect(forSaleOf({ ...unit, onHold: true })).toEqual({
      forSale: false,
      arrived: true,
      reason: 'on_hold',
    });
  });
});

describe('saleOnMove', () => {
  const periods: SaleNow[] = ['open', 'sold_waiting', 'none'];

  it.each<[UnitState, string]>([
    ['expected', 'withdraw none none'],
    ['received', 'withdraw none none'],
    ['in_preparation', 'keep none none'],
    ['ready', 'withdraw none none'],
    ['for_sale', 'keep open open'],
    ['reserved', 'keep none none'],
    ['sold', 'sell keep sell'],
    ['delivered', 'withdraw none none'],
    ['archived', 'withdraw none none'],
  ])('to %s, with a period open, sold and waiting, or none', (to, words) => {
    expect(periods.map((period) => saleOnMove(to, period)).join(' ')).toBe(words);
  });
});
