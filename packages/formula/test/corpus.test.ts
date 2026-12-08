// @vitest-environment node
// The formula corpus as a test (docs/FORMULAS.md "The corpus"): one test per example whose
// functions all exist, selected by the function names in its tree. Examples that wait for the
// function library are counted and named, never listed by hand.
import { describe, expect, it } from 'vitest';
import { FUNCTION_NAMES, loadCorpus } from './corpus-format.ts';
import { missingFunctions, runExample } from './corpus-run.ts';

const FUNCTION_FREE_FILES = [
  'syntax',
  'literals',
  'operators',
  'empty',
  'types',
  'names',
  'options',
  'relations',
  'variables',
  'errors',
  'limits',
].map((f) => `${f}.json`);

const corpus = loadCorpus();
const ready = corpus.filter((e) => missingFunctions(e).length === 0);
const waiting = new Map<string, number>();
for (const e of corpus) {
  for (const name of missingFunctions(e)) waiting.set(name, (waiting.get(name) ?? 0) + 1);
}
const waitingCount = corpus.length - ready.length;
console.info(
  `formula corpus: ${ready.length} of ${corpus.length} examples run; ${waitingCount} wait for ` +
    (waiting.size === 0
      ? 'no function'
      : [...waiting.entries()].map(([name, n]) => `${name} (${n})`).join(', ')),
);

describe('the formula corpus', () => {
  it('runs every example of the function-free files', () => {
    const free = corpus.filter((e) => FUNCTION_FREE_FILES.includes(e.file));
    expect(free.length).toBeGreaterThan(400);
    expect(free.filter((e) => !ready.includes(e)).map((e) => e.name)).toEqual([]);
  });

  it('runs calls of names outside FUNCTION_NAMES, which give unknown_function', () => {
    const names: readonly string[] = FUNCTION_NAMES;
    const unknown = ready.filter(
      (e) =>
        'issues' in e.expected &&
        e.expected.issues[0]?.code === 'unknown_function' &&
        !names.includes(e.expected.issues[0].span),
    );
    expect(unknown.length).toBeGreaterThan(0);
  });

  for (const example of ready) {
    it(`${example.file}: ${example.name}`, () => {
      const r = runExample(example);
      expect(r.detail).toBe('');
      expect(r.pass).toBe(true);
    });
  }
});
