// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { matchRows } from '../../../src/intake/decide/candidates.ts';
import { keyHash, matchKey } from '../../../src/intake/decide/keys.ts';
import type { MatchInput, RowMatch } from '../../../src/intake/decide/types.ts';
import { int, pick, random } from './fixtures/random.ts';
import { candidatesSuite } from './suites/candidates.ts';

candidatesSuite({ matchRows, matchKey, keyHash });

/** The rule as the design words it, row against row: slow, and written without the maps. */
function byTheWords({ rows, holders, taken }: MatchInput): [number, RowMatch][] {
  const fieldsOf = (keys: readonly (string | null)[]) =>
    keys.map((key, i) => {
      const all = new Set(key === null ? [] : holders[i]?.get(key));
      return { all, free: [...all].filter((id) => !taken.has(id)) };
    });
  const freeOf = (keys: readonly (string | null)[]) => fieldsOf(keys).flatMap((f) => f.free);
  return rows.map((row) => {
    const fields = fieldsOf(row.keys);
    const by = fields.findIndex((f) => f.free.length > 0);
    if (by < 0) return [row.rowNo, { found: 'none' }];
    const recordIds = [...new Set(freeOf(row.keys))].sort();
    const [recordId = ''] = recordIds;
    if (recordIds.length > 1 || fields.some((f) => f.free.length > 0 && f.all.size > 1)) {
      return [row.rowNo, { found: 'several_records', recordIds }];
    }
    if (rows.some((other) => other !== row && freeOf(other.keys).includes(recordId))) {
      return [row.rowNo, { found: 'several_rows', recordId }];
    }
    return [row.rowNo, { found: 'one', recordId, by }];
  });
}

describe('Q40.606 matchRows beside the rule in words', () => {
  it('gives the same answers in 3,000 small worlds', () => {
    const next = random(6060);
    const ids = ['R', 'c', 'S', 'a', 'T', 'b', 'U'];
    const seen: Record<string, number> = {};
    for (let i = 0; i < 3_000; i++) {
      const fields = int(next, 1, 3);
      const input: MatchInput = {
        rows: Array.from({ length: int(next, 1, 6) }, (_, r) => ({
          rowNo: 10 - r,
          keys: Array.from({ length: fields }, () => (next() < 0.3 ? null : `${int(next, 1, 6)}`)),
        })),
        holders: Array.from(
          { length: fields },
          () =>
            new Map(
              Array.from({ length: 6 }, (_, k) => [
                `${k + 1}`,
                Array.from({ length: int(next, 0, 2) }, () => pick(next, ids)),
              ]),
            ),
        ),
        taken: new Set(ids.filter(() => next() < 0.25)),
      };
      const answers = [...matchRows(input)];
      expect(answers).toEqual(byTheWords(input));
      for (const [, { found }] of answers) seen[found] = (seen[found] ?? 0) + 1;
    }
    for (const found of ['none', 'one', 'several_records', 'several_rows']) {
      expect(seen[found], found).toBeGreaterThan(500);
    }
  });
});

describe('Q40.606 matchRows with one key on very many', () => {
  // A text such as "unknown" stands on thousands of lines of real books, on both sides. A list of
  // its own for every row would be 900 million ids.
  it('answers 30,000 rows and 30,000 records that all share it', () => {
    const count = 30_000;
    const ids = Array.from({ length: count }, (_, i) => `record-${String(i).padStart(6, '0')}`);
    const answers = matchRows({
      rows: Array.from({ length: count }, (_, i) => ({ rowNo: i + 1, keys: ['unknown'] })),
      holders: [new Map([['unknown', ids]])],
      taken: new Set(ids.slice(0, 1)),
    });
    expect(answers.size).toBe(count);
    expect(answers.get(1)).toEqual({ found: 'several_records', recordIds: ids.slice(1) });
    expect(answers.get(count)).toEqual(answers.get(1));
  });
});
