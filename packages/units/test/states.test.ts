// @vitest-environment node
// The moves of a unit against a second, simple calculation (test/reference-states.ts).
import { describe, expect, it } from 'vitest';
import {
  canMove,
  type MoveAnswer,
  type MoveAsked,
  type MoveRefusal,
  type PackMoves,
  UNIT_STATES,
  type UnitState,
} from '../src/index.ts';
import { mulberry32 } from './random.ts';
import { referenceMove } from './reference-states.ts';

const HOLDINGS = ['own', 'consigned', 'customer', 'stored', 'none'] as const;
const YES_NO = [false, true] as const;

const textOf = (answer: MoveAnswer) => (answer.ok ? `ok ${answer.to}` : answer.reason);

describe('canMove: all 81 pairs for both askers', () => {
  it.each(['person', 'module'] as const)('agrees with the reference for a %s', (by) => {
    const pairs = new Set<string>();
    const differences: string[] = [];
    let cases = 0;
    for (const from of UNIT_STATES) {
      for (const to of UNIT_STATES) {
        pairs.add(`${from} ${to}`);
        for (const holding of HOLDINGS) {
          for (const arrived of YES_NO) {
            for (const onHold of YES_NO) {
              for (const saleOwned of YES_NO) {
                for (const missing of [[], ['colour']]) {
                  const asked = { by, holding, arrived, onHold, saleOwned, missing };
                  const got = textOf(canMove(from, to, asked));
                  const want = referenceMove(from, to, asked);
                  cases += 1;
                  if (got !== want) {
                    differences.push(`${from} > ${to} ${JSON.stringify(asked)}: ${got} / ${want}`);
                  }
                }
              }
            }
          }
        }
      }
    }
    expect([pairs.size, cases]).toEqual([81, 81 * 5 * 16]);
    expect(differences.slice(0, 10)).toEqual([]);
  });
});

function pick<T>(random: () => number, list: readonly T[]): T {
  return list[Math.floor(random() * list.length)] as T;
}

function some(random: () => number, share: number): UnitState[] {
  return UNIT_STATES.filter(() => random() < share);
}

function randomPack(random: () => number): PackMoves {
  const forbidden: [UnitState, UnitState][] = [];
  const count = Math.floor(random() * 12);
  for (let i = 0; i < count; i += 1) {
    forbidden.push([pick(random, UNIT_STATES), pick(random, UNIT_STATES)]);
  }
  return { hidden: some(random, 0.15), forbidden };
}

function randomMove(random: () => number) {
  const from = pick(random, UNIT_STATES);
  const to = random() < 0.15 ? ('back' as const) : pick(random, UNIT_STATES);
  const asked: MoveAsked = {
    by: pick(random, ['person', 'module'] as const),
    holding: pick(random, random() < 0.5 ? (['own', 'consigned'] as const) : HOLDINGS),
    arrived: random() < 0.5,
    onHold: random() < 0.25,
    saleOwned: random() < 0.25,
    holderChanged: random() < 0.25,
  };
  if (random() < 0.5) asked.pack = random() < 0.1 ? null : randomPack(random);
  if (random() < 0.2) asked.onlyFrom = [...some(random, 0.3), ...(random() < 0.5 ? [from] : [])];
  if (random() < 0.3) asked.missing = random() < 0.5 ? [] : ['colour'];
  if (random() < 0.8) asked.backTo = random() < 0.1 ? null : pick(random, UNIT_STATES);
  return { from, to, asked };
}

const BLOCKS = 20;
const PER_BLOCK = 1000;

describe('TIP9-K1 states: 20,000 generated moves', () => {
  let counted = 0;
  const seen = new Set<MoveRefusal | 'ok' | 'back'>();

  it.each(Array.from({ length: BLOCKS }, (_, i) => i + 1))('seed %i', (seed) => {
    const random = mulberry32(seed);
    const differences: string[] = [];
    for (let i = 0; i < PER_BLOCK; i += 1) {
      const { from, to, asked } = randomMove(random);
      const answer = canMove(from, to, asked);
      const got = textOf(answer);
      const want = referenceMove(from, to, asked);
      counted += 1;
      seen.add(answer.ok ? 'ok' : answer.reason);
      if (answer.ok && to === 'back') seen.add('back');
      if (got !== want) {
        differences.push(`${from} > ${to} ${JSON.stringify(asked)}: ${got} / ${want}`);
      }
    }
    expect(differences.slice(0, 10)).toEqual([]);
  });

  it('counted 20,000', () => {
    expect(counted).toBe(20_000);
    // Every answer was among them, so no rule went unasked.
    expect([...seen].sort()).toEqual(
      [
        'back',
        'fields_missing',
        'not_allowed',
        'not_arrived',
        'not_ours',
        'ok',
        'on_hold',
        'other_state',
        'sale_has_owner',
        'same',
        'stays',
      ].sort(),
    );
  });
});
