// @vitest-environment node
// `toUbl` against the golden files: each `golden/<name>.xml` was written by hand from the Peppol
// BIS Billing 3.0 syntax tree before any writer existed (T15XS03), so it pins the writer from
// outside. The writer must give the file's bytes exactly; every golden file has a sample.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toUbl } from '../src/index.ts';
import { SAMPLE_NAMES, SAMPLES } from './samples.ts';

const goldenDir = join(dirname(fileURLToPath(import.meta.url)), 'golden');

describe('golden files', () => {
  for (const name of SAMPLE_NAMES) {
    it(`toUbl(${name}) gives golden/${name}.xml byte for byte`, () => {
      const doc = SAMPLES[name];
      if (!doc) throw new Error(`no sample ${name}`);
      const expected = readFileSync(join(goldenDir, `${name}.xml`));
      const actual = toUbl(doc);
      expect(actual).toBe(expected.toString('utf8'));
      expect(Buffer.from(actual, 'utf8').equals(expected)).toBe(true);
    });
  }

  it('has a sample for every golden file', () => {
    const files = readdirSync(goldenDir).sort();
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(file.endsWith('.xml')).toBe(true);
      expect(SAMPLE_NAMES).toContain(file.slice(0, -'.xml'.length));
    }
  });
});
