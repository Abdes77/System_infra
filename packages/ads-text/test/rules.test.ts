// @vitest-environment node
// Judges every rule file of the package (Q41.302), and samples in memory that break each rule.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ruleFileProblems } from './rule-schema.ts';

const rulesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'rules');

function ruleFiles(): Record<string, unknown> {
  if (!existsSync(rulesDir)) return {};
  return Object.fromEntries(
    readdirSync(rulesDir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => [name, JSON.parse(readFileSync(join(rulesDir, name), 'utf8')) as unknown]),
  );
}

const source = { page: 'https://example.com/limits', read: '2026-12-21', confirmed: true };
const length = {
  id: 'google.search.headlines',
  kind: 'length',
  platform: 'google',
  textKind: 'search',
  field: 'headlines',
  min: 3,
  max: 15,
  chars: 30,
  advisedChars: null,
  count: 'double_width',
  source,
};
const words = {
  id: 'words.en.guarantee',
  kind: 'words',
  platforms: 'all',
  languages: ['en'],
  categories: 'all',
  words: ['guaranteed', '#1', 'are you 18+?'],
  match: 'word',
  unlessProven: false,
  code: 'guarantee',
  severity: 'error',
  source,
};
const style = {
  id: 'style.exclamation',
  kind: 'style',
  platforms: ['google'],
  check: 'exclamation',
  max: 1,
  severity: 'error',
  source,
};

const problems = (...rules: unknown[]) => ruleFileProblems({ 'a.json': rules });

describe('the rule files of packages/ads-text', () => {
  it('break no rule', () => {
    expect(ruleFileProblems(ruleFiles())).toEqual([]);
  });
});

describe('ruleFileProblems', () => {
  it('accepts a good rule of each kind', () => {
    expect(problems(length, words, style)).toEqual([]);
  });

  it('refuses a repeated id across files', () => {
    const found = ruleFileProblems({ 'a.json': [length], 'b.json': [length] });
    expect(found).toEqual(['b.json: id google.search.headlines is already in a.json']);
  });

  it.each(['one', 'Google.search', 'a..b', 'a.b.c.d.e.f.g', 'a.b-c'])('refuses the id %s', (id) => {
    expect(problems({ ...length, id })).toHaveLength(1);
  });

  it.each(['http://example.com/x', 'example.com', ''])('refuses the page "%s"', (page) => {
    expect(problems({ ...length, source: { ...source, page } })).toHaveLength(1);
  });

  it.each(['21 December 2026', '2026-12-1', '2026-13-01', '2026-12-21T00:00:00Z'])(
    'refuses the read %s',
    (read) => {
      expect(problems({ ...length, source: { ...source, read } })).toHaveLength(1);
    },
  );

  it('refuses empty words and a blank word', () => {
    expect(problems({ ...words, words: [] })).toHaveLength(1);
    expect(problems({ ...words, words: [' '] })).toHaveLength(1);
  });

  it('refuses a word listed twice in one rule', () => {
    expect(problems({ ...words, words: ['Risk  free', 'risk free'] })).toHaveLength(1);
  });

  it('refuses a word listed twice when all overlaps a platform', () => {
    const second = { ...words, id: 'words.en.more', platforms: ['meta'], words: ['guaranteed'] };
    expect(problems(words, second)).toEqual([
      'a.json: words.en.more lists "guaranteed" again (first in words.en.guarantee)',
    ]);
    expect(ruleFileProblems({ 'a.json': [second], 'b.json': [words] })).toHaveLength(1);
  });

  it('accepts one word for another code, language or platform', () => {
    const one = { ...words, platforms: ['meta'], words: ['gratis'] };
    expect(
      problems(
        one,
        { ...one, id: 'w.code', code: 'price_unproven' },
        { ...one, id: 'w.language', languages: ['es'] },
        { ...one, id: 'w.platform', platforms: ['google'] },
      ),
    ).toEqual([]);
  });

  it.each(['free.*', 'colou?r', 'go+d', '(best)', '[0-9]', 'a|b', '\\bfree', '^free', 'free$'])(
    'refuses the pattern %s in a word',
    (w) => {
      expect(problems({ ...words, words: [w] })).toHaveLength(1);
    },
  );

  it('refuses an unknown member, in a rule and in its source', () => {
    for (const rule of [length, words, style]) {
      expect(problems({ ...rule, extra: 1 })).toHaveLength(1);
      expect(problems({ ...rule, source: { ...source, extra: 1 } })).toHaveLength(1);
    }
  });

  it('refuses a missing member, an unknown kind or value, and a file that is no array', () => {
    const { source: _, ...bare } = length;
    expect(problems(bare)).toHaveLength(1);
    expect(problems({ ...length, kind: 'other' })).toHaveLength(1);
    expect(problems({ ...words, code: 'other' })).toHaveLength(1);
    expect(problems({ ...style, platforms: [] })).toHaveLength(1);
    expect(ruleFileProblems({ 'a.json': length })).toEqual(['a.json: not an array of rules']);
  });

  it('refuses limits that contradict each other', () => {
    expect(problems({ ...length, min: 16 })).toHaveLength(1);
    expect(problems({ ...length, advisedChars: 31 })).toHaveLength(1);
  });
});
