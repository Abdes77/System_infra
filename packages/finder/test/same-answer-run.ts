// Registers the comparison with `same-answer.jsonl`: calls of every function of the package with the
// answers they gave when the file was made, `[function, arguments, answer]` as JSON, one a line;
// `{"throws": …}` for an error. `same-answer.test.ts` (happy-dom) and `same-answer.node.test.ts`
// (node) both call it, so both give the same text, member by member in the same order. An answer
// that is changed on purpose: the failing test prints the new line, which takes the place of the old.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import * as finder from '../src/index.ts';

type AnyFunction = (...args: unknown[]) => unknown;

const LINES = readFileSync(join(import.meta.dirname, 'same-answer.jsonl'), 'utf8')
  .trim()
  .split('\n');
const functions = new Map(
  Object.entries(finder).filter((entry): entry is [string, AnyFunction] => {
    return typeof entry[1] === 'function';
  }),
);

/** The line as it is today: the same call, and what it answers now. */
function lineToday(line: string): string {
  const [name, args] = JSON.parse(line) as [string, unknown[]];
  let answer: unknown;
  try {
    answer = functions.get(name)?.(...args);
  } catch (error) {
    answer = { throws: String(error) };
  }
  return JSON.stringify([name, args, answer]);
}

export function registerSameAnswerTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe(`${LINES.length} stored answers`, () => {
    it('are of every function, about 300 in all', () => {
      const asked = new Set(LINES.map((line) => JSON.parse(line)[0]));
      expect([...asked].sort()).toEqual([...functions.keys()].sort());
      expect(LINES.length).toBeGreaterThanOrEqual(300);
      expect(new Set(LINES).size).toBe(LINES.length);
    });

    it.each([...functions.keys()])('%s answers the same', (name) => {
      const stored = LINES.filter((line) => line.startsWith(`["${name}",`));
      expect(stored.length).toBeGreaterThan(0);
      expect(stored.map(lineToday)).toEqual(stored);
      // Once more, the last first: no answer hangs on the calls before it.
      expect([...stored].reverse().map(lineToday).reverse()).toEqual(stored);
    });
  });
}
