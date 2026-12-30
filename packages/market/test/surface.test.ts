// @vitest-environment node
// The public surface of @erp/market: exactly these values and types, each named in an export clause
// of `src/index.ts`. A step that adds a name adds it here.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as market from '../src/index.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const VALUES = [
  'FEE_NONE',
  'MARKET_NEWS_KINDS',
  'MARKET_REFUSALS',
  'MARKET_TERMS',
  'MARKET_WHY',
  'MATCH_CASES',
  'bytesOf',
  'cleanText',
  'feeOf',
  'findOf',
  'findOfWanted',
  'hiddenNames',
  'listingTextIssues',
  'matches',
  'normName',
  'parseDealTerms',
  'parseListing',
  'parseProfile',
  'parseWanted',
  'shownProfile',
  'termsBytes',
  'textIssues',
  'whyMatch',
];

const TYPES = [
  'DealTerms',
  'FeeSchedule',
  'Issue',
  'IssueCode',
  'ListingDoc',
  'MarketFind',
  'MarketNewsKind',
  'MarketProfile',
  'MarketRefusal',
  'MarketTerms',
  'MarketWhy',
  'MatchCase',
  'MatchReason',
  'Parsed',
  'PriceTax',
  'ShownProfile',
  'Text',
  'TextIssue',
  'TextIssueKind',
  'Usage',
  'WantedDoc',
  'WantedFind',
];

const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const CLAUSE = /\bexport\s+(type\s+)?\{([^}]*)\}\s*from\s*'[^']*'\s*;/g;

describe('the public surface of @erp/market', () => {
  const source = readFileSync(join(pkgRoot, 'src/index.ts'), 'utf8');

  it('names exactly these values and types, in export clauses only', () => {
    const values: string[] = [];
    const types: string[] = [];
    for (const [, type, names = ''] of withoutComments(source).matchAll(CLAUSE)) {
      for (const entry of names.split(',').map((name) => name.trim())) {
        if (entry === '') continue;
        const name = entry.replace(/^type\s+/, '').replace(/^.*\sas\s+/, '');
        (type || entry.startsWith('type ') ? types : values).push(name);
      }
    }
    expect(values.sort()).toEqual(VALUES);
    expect(types.sort()).toEqual(TYPES);
    expect(withoutComments(source).replace(CLAUSE, '').trim()).toBe('');
  });

  it('has exactly these values at run time', () => {
    expect(Object.keys(market).sort()).toEqual(VALUES);
  });

  it('has one entry, no side effects and these two dependencies', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.dependencies).toEqual({ '@erp/money': 'workspace:*', zod: 'catalog:' });
  });
});
