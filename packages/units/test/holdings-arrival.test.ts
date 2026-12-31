// @vitest-environment node
// What a unit coming in means, over every combination, against short tables written by hand. A cell is `*`
// (any value) or the values it stands for, separated by spaces.
import { describe, expect, it } from 'vitest';
import {
  arrivalOf,
  comingIn,
  HOLDING_KINDS,
  type Holder,
  type HoldingKind,
  type HoldingValue,
  orderRefusal,
  stateAfterArrival,
  stateAfterHolder,
  UNIT_STATES,
  type UnitPlace,
  type UnitState,
} from '../src/index.ts';

const HOLDINGS: HoldingValue[] = [...HOLDING_KINDS, 'none'];
const HERE = ['here', 'not'];
const UNDOES = ['absent', 'same', 'another'];
const ASKED = ['own', 'own_e2', 'same', 'other_party', 'other_kind'];
const STATES: readonly string[] = UNIT_STATES;

const P1 = { typeId: 'person', id: 'p1' };
const P2 = { typeId: 'person', id: 'p2' };
const DAY = '2026-03-01';

function unit(holding: HoldingValue, state: string, here: string): UnitPlace {
  const nobody = holding === 'none';
  return {
    state: state as UnitState,
    holding,
    party: nobody || holding === 'own' ? null : P1,
    legalEntityId: nobody ? null : 'e1',
    receivedOn: here === 'here' ? DAY : null,
  };
}

/** The asked holder, seen from a unit of `holding`. */
function asker(holding: HoldingValue, asked: string): Holder {
  const kind: HoldingKind = holding === 'own' || holding === 'none' ? 'consigned' : holding;
  const otherKind: HoldingKind = kind === 'customer' ? 'stored' : 'customer';
  if (asked === 'own') return { kind: 'own', party: null, legalEntityId: 'e1' };
  if (asked === 'own_e2') return { kind: 'own', party: null, legalEntityId: 'e2' };
  if (asked === 'same') return { kind, party: P1, legalEntityId: 'e1' };
  if (asked === 'other_party') return { kind, party: P2, legalEntityId: 'e1' };
  return { kind: otherKind, party: P1, legalEntityId: 'e1' };
}

type Row = [cells: string[], answer: string];
const matches = (cells: string[], values: string[]) =>
  cells.every((cell, i) => cell === '*' || cell.split(' ').includes(values[i] as string));

/** Every combination of the dimensions. */
function all(...dimensions: (readonly string[])[]): string[][] {
  return dimensions.reduce<string[][]>(
    (rows, values) => rows.flatMap((row) => values.map((value) => [...row, value])),
    [[]],
  );
}

/** The differences between a function and its table; every combination has to match exactly one row. */
function judge(rows: Row[], combinations: string[][], actual: (values: string[]) => string) {
  const unclear: string[] = [];
  const differences: string[] = [];
  const used = new Set<Row>();
  for (const values of combinations) {
    const found = rows.filter(([cells]) => matches(cells, values));
    if (found.length !== 1) unclear.push(`${values.join(' ')}: ${found.length} rows`);
    else {
      const row = found[0] as Row;
      used.add(row);
      const got = actual(values);
      if (got !== row[1]) differences.push(`${values.join(' ')}: ${got} / ${row[1]}`);
    }
  }
  return {
    unclear: unclear.slice(0, 10),
    differences: differences.slice(0, 10),
    unused: rows.filter((row) => !used.has(row)),
  };
}
const CLEAN = { unclear: [], differences: [], unused: [] };

const OURS = 'own consigned';
const THEIRS = 'customer stored';
const GONE = 'delivered archived';
const STAYED = 'expected received in_preparation ready for_sale reserved sold';
const UNSOLD = 'expected received in_preparation ready for_sale reserved delivered archived';

describe('arrivalOf', () => {
  // holding, state, here, undoes, asked
  const table: Row[] = [
    [[OURS, 'sold', 'here', 'same another', '*'], 'already_ours'],
    // Every other unit of a sale to undo: not ours, or not sold, or not here.
    [[`${THEIRS} none`, '*', '*', 'another', '*'], 'other_holder'],
    [[OURS, UNSOLD, '*', 'another', '*'], 'other_holder'],
    [[OURS, 'sold', 'not', 'another', '*'], 'other_holder'],
    [[`${THEIRS} none`, '*', '*', 'same', '*'], 'return'],
    [[OURS, UNSOLD, '*', 'same', '*'], 'return'],
    [[OURS, 'sold', 'not', 'same', '*'], 'return'],
    // Without a sale to undo.
    [['*', GONE, '*', 'absent', '*'], 'return'],
    [['none', STAYED, '*', 'absent', '*'], 'return'],
    [['own', STAYED, 'here', 'absent', '*'], 'already_ours'],
    [[`consigned ${THEIRS}`, STAYED, 'here', 'absent', 'same'], 'is_here'],
    [
      [`consigned ${THEIRS}`, STAYED, 'here', 'absent', 'own own_e2 other_party other_kind'],
      'intake',
    ],
    [['own', STAYED, 'not', 'absent', 'own'], 'arrival'],
    [['own', STAYED, 'not', 'absent', 'own_e2 same other_party other_kind'], 'other_holder'],
    [[`consigned ${THEIRS}`, STAYED, 'not', 'absent', 'same'], 'arrival'],
    [
      [`consigned ${THEIRS}`, STAYED, 'not', 'absent', 'own own_e2 other_party other_kind'],
      'other_holder',
    ],
  ];

  it('answers every combination by exactly one row', () => {
    const combinations = all(HOLDINGS, STATES, HERE, UNDOES, ASKED);
    expect(combinations).toHaveLength(5 * 9 * 2 * 3 * 5);
    const result = judge(table, combinations, ([holding, state, here, undoes, asked]) => {
      const holder = asker(holding as HoldingValue, asked as string);
      const sold =
        undoes === 'absent'
          ? undefined
          : undoes === 'same'
            ? { ...holder }
            : { ...holder, legalEntityId: 'e3' };
      return arrivalOf(unit(holding as HoldingValue, state as string, here as string), {
        ...holder,
        undoes: sold,
      });
    });
    expect(result).toEqual(CLEAN);
  });

  it('takes a unit we do not know in, whoever is asked', () => {
    for (const asked of ASKED) {
      const holder = asker('none', asked);
      expect(arrivalOf(null, holder)).toBe('intake');
      expect(arrivalOf(null, { ...holder, undoes: holder })).toBe('intake');
    }
  });
});

describe('orderRefusal', () => {
  it('answers every unit', () => {
    // holding, state, here
    const table: Row[] = [
      [['*', GONE, '*'], 'null'],
      [['none', STAYED, '*'], 'null'],
      [[THEIRS, STAYED, 'not'], 'null'],
      [[OURS, STAYED, '*'], 'already_ours'],
      [[THEIRS, STAYED, 'here'], 'is_here'],
    ];
    const result = judge(table, all(HOLDINGS, STATES, HERE), ([holding, state, here]) =>
      String(orderRefusal(unit(holding as HoldingValue, state as string, here as string))),
    );
    expect(result).toEqual(CLEAN);
    expect(orderRefusal(null)).toBeNull();
  });
});

describe('stateAfterArrival', () => {
  it('answers every state, way and kind', () => {
    const unknown = 'unknown';
    // state, how, kind
    const table: Row[] = [
      [['*', 'return', '*'], 'received'],
      [[`${unknown} expected`, 'arrival intake', '*'], 'received'],
      [['received', 'arrival intake', '*'], 'received'],
      [['in_preparation', 'arrival intake', '*'], 'in_preparation'],
      [['ready', 'arrival intake', '*'], 'ready'],
      [['for_sale', 'arrival', '*'], 'for_sale'],
      [['reserved', 'arrival', '*'], 'reserved'],
      [['sold', 'arrival', '*'], 'sold'],
      [['delivered', 'arrival', '*'], 'delivered'],
      [['archived', 'arrival', '*'], 'archived'],
      [['for_sale', 'intake', OURS], 'for_sale'],
      [['reserved', 'intake', OURS], 'reserved'],
      [['for_sale reserved', 'intake', THEIRS], 'received'],
      [['sold delivered archived', 'intake', '*'], 'received'],
    ];
    const combinations = all([unknown, ...STATES], ['intake', 'arrival', 'return'], HOLDING_KINDS);
    const result = judge(table, combinations, ([state, how, kind]) =>
      stateAfterArrival(
        state === unknown ? null : (state as UnitState),
        how as 'intake' | 'arrival' | 'return',
        kind as HoldingKind,
      ),
    );
    expect(result).toEqual(CLEAN);
  });
});

describe('comingIn', () => {
  it('answers every state, with and without a day', () => {
    const EARLIER = '2026-02-01';
    // from, the day the unit has; the answer is the way and the day
    const table: Row[] = [
      [['expected', 'empty'], `arrival ${DAY}`],
      [['expected', 'set'], `arrival ${EARLIER}`],
      [[GONE, 'empty'], `return ${DAY}`],
      [[GONE, 'set'], `return ${EARLIER}`],
      [['received in_preparation ready for_sale reserved sold', 'empty'], 'null null'],
      [['received in_preparation ready for_sale reserved sold', 'set'], `null ${EARLIER}`],
    ];
    const result = judge(table, all(STATES, ['empty', 'set']), ([from, day]) => {
      const got = comingIn(from as UnitState, day === 'set' ? EARLIER : null, DAY);
      return `${got.how} ${got.receivedOn}`;
    });
    expect(result).toEqual(CLEAN);
  });
});

describe('stateAfterHolder', () => {
  it('answers every state and holder', () => {
    const OTHER = 'expected received in_preparation ready archived';
    // state, the kind it goes to (`nobody` for none), here
    const table: Row[] = [
      [['delivered', '*', '*'], 'delivered'],
      [['sold', `${THEIRS} nobody`, '*'], 'sold'],
      [['sold', OURS, 'here'], 'received'],
      [['sold', OURS, 'not'], 'expected'],
      [[`${OTHER} for_sale reserved`, 'nobody', '*'], 'archived'],
      [['for_sale reserved', THEIRS, 'here'], 'received'],
      [['for_sale reserved', THEIRS, 'not'], 'expected'],
      [['for_sale', OURS, '*'], 'for_sale'],
      [['reserved', OURS, '*'], 'reserved'],
      [['expected', `${OURS} ${THEIRS}`, '*'], 'expected'],
      [['received', `${OURS} ${THEIRS}`, '*'], 'received'],
      [['in_preparation', `${OURS} ${THEIRS}`, '*'], 'in_preparation'],
      [['ready', `${OURS} ${THEIRS}`, '*'], 'ready'],
      [['archived', `${OURS} ${THEIRS}`, '*'], 'archived'],
    ];
    const combinations = all(STATES, [...HOLDING_KINDS, 'nobody'], HERE);
    const result = judge(table, combinations, ([state, to, here]) =>
      stateAfterHolder(
        state as UnitState,
        to === 'nobody' ? null : (to as HoldingKind),
        here === 'here',
      ),
    );
    expect(result).toEqual(CLEAN);
  });
});
