// @vitest-environment node
// The length rules (Q41.304): the pairs, their fields and numbers, the order, and the files.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type AdsPlatform, lengthRules, type TextField, type TextKind } from '../src/index.ts';
import { ruleFileProblems } from './rule-schema.ts';

const rulesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'rules');

const PLATFORMS: AdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];
const KINDS: TextKind[] = ['search', 'performance_max', 'demand_gen', 'feed'];
const FIELDS: TextField[] = [
  'headlines',
  'longHeadlines',
  'descriptions',
  'primaryTexts',
  'paths',
  'businessName',
];

/** `field min-max x chars (advised) count`, as docs/research/advertising-text-rules.md has them. */
const EXPECTED: Record<string, string[]> = {
  'google search': [
    'headlines 3-15 x 30 double_width',
    'descriptions 2-4 x 90 double_width',
    'paths 0-2 x 15 double_width',
    'businessName 1-1 x 25 double_width',
  ],
  'google performance_max': [
    'headlines 3-15 x 30 double_width',
    'headlines 1-15 x 15 double_width',
    'longHeadlines 1-5 x 90 double_width',
    'descriptions 2-5 x 90 double_width',
    'descriptions 1-5 x 60 double_width',
    'paths 0-2 x 15 double_width',
    'businessName 1-1 x 25 double_width',
  ],
  'google demand_gen': [
    'headlines 1-5 x 40 double_width',
    'headlines 1-5 x 30 double_width',
    'descriptions 1-5 x 90 double_width',
    'businessName 1-1 x 25 double_width',
  ],
  'microsoft search': [
    'headlines 3-15 x 30 double_width',
    'descriptions 2-4 x 90 double_width',
    'paths 0-2 x 15 double_width',
    'businessName 1-1 x 25 double_width',
  ],
  'meta feed': [
    'headlines 1-5 x 255 (27) characters',
    'descriptions 0-5 x 255 (25) characters',
    'primaryTexts 1-5 x 1024 (150) characters',
    'businessName 1-1 x 75 characters',
  ],
  'tiktok feed': ['primaryTexts 1-5 x 100 double_width', 'businessName 1-1 x 40 double_width'],
  'linkedin feed': [
    'headlines 1-1 x 200 (70) characters',
    'descriptions 0-1 x 300 (100) characters',
    'primaryTexts 1-1 x 3000 (150) characters',
    'businessName 1-1 x 100 characters',
  ],
};

const PAIRS = PLATFORMS.flatMap((platform) =>
  KINDS.map((textKind) => ({ platform, textKind, name: `${platform} ${textKind}` })),
);

describe('lengthRules', () => {
  it.each(PAIRS)('gives the rules of $name in order, or none', ({ platform, textKind, name }) => {
    const lines = lengthRules(platform, textKind).map((r) => {
      const advised = r.advisedChars === null ? '' : ` (${r.advisedChars})`;
      return `${r.field} ${r.min}-${r.max} x ${r.chars}${advised} ${r.count}`;
    });
    expect(lines).toEqual(EXPECTED[name] ?? []);
  });

  it('is empty for Amazon and for a pair that does not exist', () => {
    for (const textKind of KINDS) expect(lengthRules('amazon', textKind)).toEqual([]);
    expect(lengthRules('meta', 'search')).toEqual([]);
    expect(lengthRules('google', 'feed')).toEqual([]);
  });

  it.each(PAIRS)('keeps the order of AdText and puts the main rule first: $name', (pair) => {
    const rules = lengthRules(pair.platform, pair.textKind);
    const order = rules.map((r) => FIELDS.indexOf(r.field));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const field of FIELDS) {
      const [main, second, ...more] = rules.filter((r) => r.field === field);
      expect(more).toEqual([]);
      if (main === undefined || second === undefined) continue;
      expect(second.chars).toBeLessThan(main.chars);
      expect(second.count).toBe(main.count);
      expect(second.min).toBeGreaterThan(0);
      expect(second.min).toBeLessThanOrEqual(main.max);
    }
  });

  it('gives each caller a list of its own', () => {
    lengthRules('google', 'search').pop();
    expect(lengthRules('google', 'search')).toHaveLength(4);
  });
});

describe('the files length.<platform>.json', () => {
  const files = Object.fromEntries(
    readdirSync(rulesDir)
      .filter((name) => name.startsWith('length.'))
      .map((name) => [name, JSON.parse(readFileSync(join(rulesDir, name), 'utf8')) as unknown]),
  );

  it('stand for the five platforms and pass the rule schema', () => {
    expect(Object.keys(files).sort()).toEqual([
      'length.google.json',
      'length.linkedin.json',
      'length.meta.json',
      'length.microsoft.json',
      'length.tiktok.json',
    ]);
    expect(ruleFileProblems(files)).toEqual([]);
  });

  it('hold only rules of their platform, and lengthRules gives every one', () => {
    for (const [name, content] of Object.entries(files)) {
      const platform = name.split('.')[1] as AdsPlatform;
      const given = KINDS.flatMap((textKind) => lengthRules(platform, textKind));
      expect(given).toHaveLength((content as unknown[]).length);
      expect(given).toEqual(expect.arrayContaining(content as unknown[]));
    }
  });
});
