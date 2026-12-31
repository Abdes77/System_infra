// The numbers and the feature keys of the personal layer (docs/design/part-47.md, sections 4 and
// 14; track TUP5S02).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FEATURES, PERSONAL_LIMITS } from '../src/index.ts';

const FILE = fileURLToPath(new URL('../src/personal/limits.ts', import.meta.url));

describe('PERSONAL_LIMITS', () => {
  it('holds the numbers of the design, a kB being 1024 bytes', () => {
    expect(PERSONAL_LIMITS).toEqual({
      layoutTargets: 200,
      layoutBytes: 65_536,
      fieldsPerType: 30,
      fields: 100,
      fieldsKept: 200,
      valueBytes: 16_384,
      valueRecords: 20_000,
      pages: 30,
      pageBytes: 32_768,
      pageGrantees: 50,
      keepVisible: 200,
      offFor: 400,
      sweepUsers: 200,
      batchRows: 500,
      lostDays: 30,
    });
  });

  it('cannot be changed, and its file imports nothing', () => {
    expect(Object.isFrozen(PERSONAL_LIMITS)).toBe(true);
    expect(readFileSync(FILE, 'utf8')).not.toMatch(
      /^\s*import\b|\bfrom\s+['"]|import\(|require\(/m,
    );
  });

  it('keeps the two lists of ids within a value of the settings registry (16,384 bytes)', () => {
    const list = (n: number) =>
      JSON.stringify(Array.from({ length: n }, () => '0190f412-0000-7000-8000-000000000000'));
    // MAX_VALUE_BYTES of packages/settings-registry/src/validate.ts.
    expect(list(PERSONAL_LIMITS.offFor).length).toBe(15_601);
    expect(list(PERSONAL_LIMITS.offFor).length).toBeLessThanOrEqual(16_384);
    expect(list(PERSONAL_LIMITS.keepVisible).length).toBeLessThanOrEqual(16_384);
    expect(list(500).length).toBe(19_501);
  });
});

describe('the feature keys of the personal layer', () => {
  it('are four, in this order, each off unless granted', () => {
    const own = FEATURES.filter((f) => f.key.startsWith('personal.'));
    expect(own.map((f) => f.key)).toEqual([
      'personal.layout',
      'personal.fields',
      'personal.pages',
      'personal.share',
    ]);
    for (const f of own) expect(f.description, f.key).toMatch(/; off unless granted$/);
  });
});
