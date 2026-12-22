// @vitest-environment node
// Timing and source probes of @erp/tax (T15TS08). The answers of the other probes are in
// `edge.test.ts` (happy-dom).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type CalcLine, calculateDocument } from '../src/index.ts';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const sources = Object.fromEntries(
  readdirSync(srcDir)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => [name, readFileSync(join(srcDir, name), 'utf8')]),
);

/** `source` without its comments (block and line comments; no comment marker sits in a string). */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('calculateDocument timing', () => {
  it('calculates 1,000 lines in under 5,000 ms', () => {
    const lines: CalcLine[] = [];
    const rates = ['25', '12', '6', '25.5', '0', '7.25'];
    for (let i = 0; i < 1000; i++) {
      lines.push({
        quantity: ((i % 97) + 1) / 8,
        unitPrice: (i * 7919) % 1_000_000,
        discountPercent: (i % 13) * 2.5,
        category: i % 5 === 0 ? 'Z' : 'S',
        rate: i % 5 === 0 ? '0' : (rates[i % 4] as string),
      });
    }
    const started = performance.now();
    const result = calculateDocument(lines);
    const elapsed = performance.now() - started;
    expect(result.lines).toHaveLength(1000);
    expect(result.total).toBe(result.netTotal + result.taxTotal);
    expect(elapsed).toBeLessThan(5000);
  });
});

describe('sources of packages/tax/src', () => {
  it('has the seven files of the package', () => {
    expect(Object.keys(sources).sort()).toEqual([
      'calculate.ts',
      'categories.ts',
      'countries.ts',
      'determine.ts',
      'index.ts',
      'nexus.ts',
      'sale.ts',
      'starter.ts',
      'types.ts',
      'vat-number.ts',
    ]);
  });

  it('never has the text `export *`, comments included', () => {
    for (const [name, source] of Object.entries(sources)) {
      expect(source.includes('export *'), name).toBe(false);
    }
  });

  it('names every export of index.ts by name, from a file of src', () => {
    const index = code(sources['index.ts'] as string);
    const statements = index
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s !== '');
    for (const statement of statements) {
      expect(statement).toMatch(/^export (type )?\{[^}]+\} from '\.\/[a-z-]+\.ts'$/);
    }
  });

  it('uses no Intl, clock, random number, eval or node: module', () => {
    for (const [name, source] of Object.entries(sources)) {
      const body = code(source);
      expect(body, name).not.toMatch(/\bIntl\b/);
      expect(body, name).not.toMatch(/\bDate\b/);
      expect(body, name).not.toMatch(/\bMath\.random\b|\bcrypto\b/);
      expect(body, name).not.toMatch(/\beval\b|new Function|\bimport\s*\(|\brequire\b/);
      expect(body, name).not.toMatch(/['"]node:/);
      expect(body, name).not.toMatch(/\bprocess\b|\bglobalThis\b|\bwindow\b|\bdocument\b/);
    }
  });

  it('does no work at load beyond defining constants', () => {
    for (const [name, source] of Object.entries(sources)) {
      // Every top-level statement starts with import, export, const, function, type, interface
      // or a closing bracket of one of them.
      const top = code(source)
        .split('\n')
        .filter((l) => l !== '' && !/^\s/.test(l));
      for (const l of top) {
        expect(l, name).toMatch(/^(import|export|const|function|type|interface|\}|\]|\)|'|\|)/);
      }
    }
  });
});
