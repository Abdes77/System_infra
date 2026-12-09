// @vitest-environment node
// The function library is complete (docs/FORMULAS.md "Functions", "The corpus"; design 4.3):
// the registry names exactly the functions of design 4.3, and no corpus example waits for one.
import { describe, expect, it } from 'vitest';
import { functionList } from '../src/functions/index.ts';
import { FUNCTION_NAMES, loadCorpus } from './corpus-format.ts';
import { missingFunctions } from './corpus-run.ts';

describe('the function library', () => {
  it('names exactly the functions of FUNCTION_NAMES, each once', () => {
    const names = functionList().map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(FUNCTION_NAMES).size).toBe(FUNCTION_NAMES.length);
    expect([...names].sort()).toEqual([...FUNCTION_NAMES].sort());
  });

  it('leaves no corpus example waiting for a function', () => {
    const corpus = loadCorpus();
    expect(corpus.length).toBeGreaterThan(1000);
    const waiting = corpus
      .map((e) => ({ name: e.name, missing: missingFunctions(e) }))
      .filter((e) => e.missing.length > 0);
    expect(waiting).toEqual([]);
  });
});
