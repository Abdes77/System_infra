// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { functionList } from '@erp/formula/functions';
import { describe, expect, it } from 'vitest';
import { FORMULA_ERROR_CODES, FORMULA_ISSUE_CODES } from '../src/types.ts';

const dir = new URL('../../i18n/locales/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

function keys(): string[] {
  return [
    ...FORMULA_ISSUE_CODES.map((c) => `issue.${c}`),
    ...FORMULA_ERROR_CODES.map((c) => `error.${c}`),
    ...functionList().map((f) => `fn.${f.name}`),
  ];
}

describe('formula messages', () => {
  it('finds the locale files', () => {
    expect(files).toContain('en.json');
    expect(files).toContain('ar-XB.json');
  });
  it('points every function docKey into the catalog', () => {
    for (const f of functionList()) expect(f.docKey).toBe(`formula:fn.${f.name}`);
  });
  for (const file of files) {
    it(`${file} has a text for every issue code, error code and function`, () => {
      const cat = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as {
        formula?: Record<string, Record<string, unknown>>;
      };
      const missing = keys().filter((k) => {
        const [group, name] = k.split('.') as [string, string];
        const v = cat.formula?.[group]?.[name];
        return typeof v !== 'string' || v.trim() === '';
      });
      expect(missing).toEqual([]);
    });
    it(`${file} uses {{name}} only where allowed`, () => {
      const cat = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as {
        formula: Record<string, Record<string, string>>;
      };
      const allowed = new Set([
        'issue.unknown_name',
        'issue.unknown_function',
        'issue.unknown_option',
      ]);
      for (const k of keys()) {
        const [group, name] = k.split('.') as [string, string];
        const has = /\{\{\s*name\s*\}\}/.test(cat.formula[group]?.[name] ?? '');
        expect(has, k).toBe(allowed.has(k));
      }
    });
  }
});
