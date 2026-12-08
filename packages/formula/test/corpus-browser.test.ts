// KF1, browser half (autobuild/SPEC.md Q7.33): the whole corpus runs in the browser test
// environment (happy-dom) and every example gives the result the server run gives.
// `corpus.test.ts` is the server run of the same examples.
import { describe, expect, it, vi } from 'vitest';
import { loadCorpus } from './corpus-format.ts';
import { runExample } from './corpus-run.ts';

// Where the corpus files are read from. Vite rewrites `new URL('./corpus/', import.meta.url)`
// in `corpus-format.ts` to a path against the happy-dom location (`http://localhost:3000`) in
// this environment, and `fs` refuses that URL. So here, and only here, the two loaders read the
// same files by path: the same reading as `corpus-format.ts` (the files sorted by name, then the
// corrections, then `envs.json`), nothing else of that module is replaced. The examples
// themselves run through `runExample` with the browser globals.
vi.mock('./corpus-format.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./corpus-format.ts')>();
  const { readdirSync, readFileSync } = await import('node:fs');
  const { dirname, join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const dir = dirname(fileURLToPath(import.meta.url));
  const read = (...parts: string[]): unknown =>
    JSON.parse(readFileSync(join(dir, ...parts), 'utf8'));
  const loadEnvs = () => read('envs.json') as ReturnType<typeof actual.loadEnvs>;
  const loadCorpus = () => {
    const all = readdirSync(join(dir, 'corpus'))
      .filter((f) => f.endsWith('.json'))
      .sort()
      .flatMap((file) =>
        (read('corpus', file) as ReturnType<typeof actual.loadCorpus>).map((e) => ({ ...e, file })),
      );
    for (const c of read('corpus-corrections.json') as ReturnType<typeof actual.loadCorrections>) {
      const i = all.findIndex((e) => e.name === c.name);
      const target = all[i];
      if (target === undefined) throw new Error(`corpus correction names no example: ${c.name}`);
      all[i] = { ...target, expected: c.expected };
    }
    return all;
  };
  return { ...actual, loadEnvs, loadCorpus };
});

describe('the formula corpus in the browser environment', () => {
  it('runs in an environment that has a window', () => {
    expect(typeof window).not.toBe('undefined');
  });

  it('runs every example and each one passes', () => {
    const corpus = loadCorpus();
    expect(corpus.length).toBeGreaterThanOrEqual(300);
    const failed: string[] = [];
    let passed = 0;
    for (const example of corpus) {
      const r = runExample(example);
      if (r.pass) passed++;
      else failed.push(`${example.file}: ${r.detail}`);
    }
    console.info(`KF1 browser ${passed}/${corpus.length}`);
    expect(failed).toEqual([]);
    expect(passed).toBe(corpus.length);
  });
});
