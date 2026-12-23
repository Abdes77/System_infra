// The cases of candidates.ts against an implementation given as an argument, called only inside
// `it`: see keys.ts beside this file.
import { describe, expect, it } from 'vitest';
import type {
  MatchInput,
  MatchType,
  RowMatch,
  Stored,
} from '../../../../src/intake/decide/types.ts';
import { MATCH_CASES, type MatchCase } from '../cases/candidates.ts';
import { NEAR_PAIRS } from '../fixtures/near-pairs.ts';
import { type Book, type BookLine, book } from '../fixtures/people.ts';
import { int, pick, random, shuffle } from '../fixtures/random.ts';
import type { Keys } from './keys.ts';

export interface Candidates extends Pick<Keys, 'matchKey' | 'keyHash'> {
  matchRows(input: MatchInput): Map<number, RowMatch>;
}

type World = Pick<MatchCase, 'rows' | 'holders' | 'taken'>;

/** The input of a case; the lists are frozen, for the function has no business changing them. */
function inputOf({ rows, holders, taken = [] }: World): MatchInput {
  return {
    rows: Object.freeze(
      rows.map(([rowNo, keys]) => Object.freeze({ rowNo, keys: Object.freeze([...keys]) })),
    ),
    holders: Object.freeze(
      holders.map(
        (field) =>
          new Map(Object.entries(field).map(([key, ids]) => [key, Object.freeze([...ids])])),
      ),
    ),
    taken: new Set(taken),
  };
}

const PROJECT = 'project-1';

/**
 * Small worlds with few keys and few records, so that rows and records collide all the time. The
 * record ids are not in the order of the alphabet, and some are twice under one key.
 */
function worlds(seed: number, count: number): World[] {
  const next = random(seed);
  const ids = ['R', 'c', 'S', 'a', 'T', 'b'];
  return Array.from({ length: count }, () => {
    const fields = int(next, 1, 3);
    const key = (field: number) => (next() < 0.25 ? null : `${field}-${int(next, 1, 5)}`);
    return {
      rows: Array.from(
        { length: int(next, 1, 5) },
        (_, i) => [i + 1, Array.from({ length: fields }, (_, f) => key(f))] as const,
      ),
      holders: Array.from({ length: fields }, (_, f) => {
        const field: Record<string, string[]> = {};
        for (let k = 1; k <= 5; k++) {
          const list = Array.from({ length: int(next, 0, 2) }, () => pick(next, ids));
          if (list.length > 0) field[`${f}-${k}`] = list;
        }
        return field;
      }),
      taken: ids.filter(() => next() < 0.2),
    };
  });
}

/** The answers by row number: what they are, without the order the map has them in. */
const sorted = (answers: Map<number, RowMatch>) => [...answers].sort(([a], [b]) => a - b);

/** What the functions make of a book, beside what is known of it. */
export interface BookResult {
  /** Certain pairs of the book, and how many of them were found. */
  certain: number;
  found: number;
  /** Rows of certain pairs that did not get their record. */
  missed: number[];
  /** Rows with `one`, and those among them whose record is somebody else. */
  ones: number;
  wrong: number[];
}

/** Matches a whole book by address and number, as a preview would. */
export function matchBook({ matchRows, matchKey, keyHash }: Candidates, made: Book): BookResult {
  const keys = (line: BookLine) =>
    (['email', 'phone'] as const).map((type) => {
      const key = matchKey(type, line[type]);
      return key === null ? null : keyHash(PROJECT, key);
    });
  const holders = [new Map<string, string[]>(), new Map<string, string[]>()];
  for (const record of made.records) {
    for (const [field, hash] of keys(record).entries()) {
      if (hash === null) continue;
      const list = holders[field]?.get(hash);
      if (list) list.push(record.id);
      else holders[field]?.set(hash, [record.id]);
    }
  }
  const answers = matchRows({
    rows: made.rows.map((row) => ({ rowNo: row.rowNo, keys: keys(row) })),
    holders,
    taken: made.taken,
  });
  const whoIs = new Map(made.records.map((r) => [r.id, r.who]));
  const result: BookResult = {
    certain: made.certain.size,
    found: 0,
    missed: [],
    ones: 0,
    wrong: [],
  };
  for (const row of made.rows) {
    const answer = answers.get(row.rowNo);
    const recordId = answer?.found === 'one' ? answer.recordId : null;
    if (recordId !== null) {
      result.ones++;
      if (whoIs.get(recordId) !== row.who) result.wrong.push(row.rowNo);
    }
    const certain = made.certain.get(row.rowNo);
    if (certain === undefined) continue;
    if (certain === recordId) result.found++;
    else result.missed.push(row.rowNo);
  }
  return result;
}

export function candidatesSuite(functions: Candidates): void {
  const { matchRows, matchKey, keyHash } = functions;

  describe('Q40.606 matchRows', () => {
    for (const { name, answers, ...world } of MATCH_CASES) {
      it(name, () => {
        // As lists: an entry for every row and no other, in the order of the rows.
        expect([...matchRows(inputOf(world))]).toEqual(answers);
      });
    }
  });

  describe('Q40.606 order changes nothing', () => {
    it('rows in another order get the same answers, in their own order', () => {
      const next = random(606);
      const seen = new Set<string>();
      for (const world of worlds(1, 500)) {
        const before = matchRows(inputOf(world));
        const rows = shuffle(next, world.rows);
        const after = matchRows(inputOf({ ...world, rows }));
        expect(sorted(after)).toEqual(sorted(before));
        expect([...after.keys()]).toEqual(rows.map(([rowNo]) => rowNo));
        for (const answer of before.values()) seen.add(answer.found);
      }
      expect([...seen].sort()).toEqual(['none', 'one', 'several_records', 'several_rows']);
    });
    it('holders in another order give the same answers', () => {
      const next = random(607);
      const seen = new Set<string>();
      for (const world of worlds(2, 500)) {
        const before = matchRows(inputOf(world));
        const holders = world.holders.map((field) =>
          Object.fromEntries(
            shuffle(next, Object.entries(field)).map(([key, ids]) => [key, shuffle(next, ids)]),
          ),
        );
        const taken = shuffle(next, world.taken ?? []);
        expect([...matchRows(inputOf({ ...world, holders, taken }))]).toEqual([...before]);
        for (const answer of before.values()) seen.add(answer.found);
      }
      expect([...seen].sort()).toEqual(['none', 'one', 'several_records', 'several_rows']);
    });
  });

  describe('Q40.607 near pairs find nothing', () => {
    for (const type of ['email', 'phone', 'url', 'text', 'number'] satisfies MatchType[]) {
      it(`${type}: none of the 100 pairs that are nearly equal`, () => {
        const hashOf = (value: Stored) => {
          const key = matchKey(type, value);
          return key === null ? null : keyHash(PROJECT, key);
        };
        const find = (row: string | null, record: string | null) =>
          matchRows({
            rows: [{ rowNo: 1, keys: [row] }],
            holders: [new Map(record === null ? [] : [[record, ['R']]])],
            taken: new Set(),
          }).get(1);
        const pairs = NEAR_PAIRS.filter((p) => p.type === type);
        const problems: string[] = [];
        for (const { group, a, b, keys } of pairs) {
          const [hashA, hashB] = [hashOf(a), hashOf(b)];
          const say = (what: string) => problems.push(`${group}: ${a} and ${b}: ${what}`);
          if ((hashA !== null) !== (keys !== 'none')) say('the first has the wrong kind of key');
          if ((hashB !== null) !== (keys === 'both')) say('the second has the wrong kind of key');
          if (find(hashA, hashB)?.found !== 'none') say('the first finds the second');
          if (find(hashB, hashA)?.found !== 'none') say('the second finds the first');
          // The same way of asking does find a value that is equal.
          if (hashA !== null && find(hashA, hashA)?.found !== 'one') say('equal finds nothing');
        }
        expect(problems).toEqual([]);
        expect(pairs).toHaveLength(100);
      });
    }
  });

  describe('KIMP50 certain pairs', () => {
    it('finds every certain pair of 5,000 rows and 5,000 records', () => {
      const result = matchBook(functions, book(40, 5_000));
      expect(result.missed).toEqual([]);
      expect(result.found).toBe(result.certain);
      expect(result.certain).toBeGreaterThan(2_000);
    });
    it('gives no row the record of somebody else', () => {
      const result = matchBook(functions, book(50, 5_000));
      expect(result.wrong).toEqual([]);
      expect(result.ones).toBeGreaterThan(2_000);
    });
  });
}
