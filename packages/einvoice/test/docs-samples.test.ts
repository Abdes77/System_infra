// @vitest-environment node
// The files in docs/samples/einvoice (written by `pnpm einvoice:samples`) are what the owner
// validates with an official validator: they must be the golden files, byte for byte.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toUbl } from '../src/index.ts';
import { SAMPLE_NAMES, SAMPLES } from './samples.ts';

const here = dirname(fileURLToPath(import.meta.url));
const samplesDir = join(here, '..', '..', '..', 'docs', 'samples', 'einvoice');
const goldenDir = join(here, 'golden');

describe('docs/samples/einvoice', () => {
  it('holds exactly one .xml file per sample and nothing else', () => {
    expect(readdirSync(samplesDir).sort()).toEqual(SAMPLE_NAMES.map((n) => `${n}.xml`).sort());
  });

  for (const name of SAMPLE_NAMES) {
    it(`${name}.xml is the golden file and toUbl(sample)`, () => {
      const doc = SAMPLES[name];
      if (!doc) throw new Error(`no sample ${name}`);
      const actual = readFileSync(join(samplesDir, `${name}.xml`));
      expect(actual.equals(readFileSync(join(goldenDir, `${name}.xml`)))).toBe(true);
      expect(actual.toString('utf8')).toBe(toUbl(doc));
    });
  }
});
