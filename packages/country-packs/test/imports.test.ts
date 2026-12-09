// @vitest-environment node
// Import rules of packages/country-packs/src (design part 14, P3): a relative path inside `src`;
// a `.json` file under `../data/` or `../packs/` written with `with { type: 'json' }` (and under
// `../fixtures/` from `src/testing.ts` only); exactly `@erp/money` or `@erp/tax`. Nothing else.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Module specifiers named by import, export-from, dynamic import and require in `source`. */
export function specifiers(source: string): { spec: string; json: boolean }[] {
  const out: { spec: string; json: boolean }[] = [];
  source = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"](\s+with\s*\{\s*type\s*:\s*['"]json['"]\s*\})?/g,
    /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*[,)]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    for (const m of source.matchAll(re))
      out.push({ spec: m[1] as string, json: m[2] !== undefined });
  }
  return out;
}

const WORKSPACE = ['@erp/money', '@erp/tax'];

/**
 * `files` maps a path relative to the package folder (`src/index.ts`) to its source. Returns one
 * line per violation.
 */
export function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const { spec, json } of specifiers(source)) {
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        if (!WORKSPACE.includes(spec)) {
          errors.push(`${file} imports ${spec}, which is neither @erp/money nor @erp/tax`);
        }
        continue;
      }
      const joined = posix.normalize(posix.join(posix.dirname(file), spec));
      if (joined === 'src' || joined.startsWith('src/')) continue;
      const dataDirs = ['data/', 'packs/'];
      if (file === 'src/testing.ts') dataDirs.push('fixtures/');
      if (dataDirs.some((d) => joined.startsWith(d))) {
        if (!joined.endsWith('.json')) {
          errors.push(`${file} imports ${spec}, which is not a .json file`);
        } else if (!json) {
          errors.push(`${file} imports ${spec} without with { type: 'json' }`);
        }
        continue;
      }
      errors.push(`${file} imports ${spec}, which leaves src`);
    }
  }
  return errors;
}

function readTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) Object.assign(out, readTree(full));
    else out[relative(pkgRoot, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return out;
}

describe('imports of packages/country-packs/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('never writes a star export in src', () => {
    const files = readTree(join(pkgRoot, 'src'));
    for (const [file, source] of Object.entries(files)) {
      expect(source.includes('export *'), file).toBe(false);
    }
  });

  it('accepts relative imports inside src', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
      'src/sub/b.ts': "import { a } from '../a.ts';",
      'src/a.ts': "// import x from '@erp/db';\nexport const a = 1;",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it('accepts @erp/money and @erp/tax', () => {
    const files = {
      'src/a.ts': "import { x } from '@erp/money';\nimport type { T } from '@erp/tax';",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it('refuses another workspace package and a subpath', () => {
    expect(importViolations({ 'src/a.ts': "import { x } from '@erp/db';" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "import { x } from '@erp/money/x';" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "import { x } from '@erp/tax/calc';" })).toHaveLength(1);
  });

  it('accepts a json file of data or packs with the attribute', () => {
    const files = {
      'src/a.ts': "import d from '../data/us-regions.json' with { type: 'json' };",
      'src/sub/b.ts': "import p from '../../packs/us/pack.json' with { type: 'json' };",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it('refuses a json import without the attribute', () => {
    const files = { 'src/a.ts': "import d from '../data/us-regions.json';" };
    expect(importViolations(files)).toHaveLength(1);
  });

  it('refuses a json path into test, and a non-json file in data', () => {
    expect(
      importViolations({ 'src/a.ts': "import d from '../test/x.json' with { type: 'json' };" }),
    ).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "import d from '../data/x.ts';" })).toHaveLength(1);
  });

  it('takes fixtures from src/testing.ts only', () => {
    const line = "import d from '../fixtures/xa.json' with { type: 'json' };";
    expect(importViolations({ 'src/registry.ts': line })).toHaveLength(1);
    expect(importViolations({ 'src/testing.ts': line })).toEqual([]);
  });

  it('refuses a package', () => {
    expect(importViolations({ 'src/a.ts': "import Big from 'big.js';" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "export * from 'zod';" })).toHaveLength(1);
  });

  it('refuses a node: module', () => {
    expect(
      importViolations({ 'src/a.ts': "import { readFileSync } from 'node:fs';" }),
    ).toHaveLength(1);
  });

  it('refuses a path leaving src', () => {
    expect(importViolations({ 'src/a.ts': "import x from '../test/x.ts';" })).toHaveLength(1);
    expect(
      importViolations({ 'src/sub/a.ts': "import x from '../../package.json';" }),
    ).toHaveLength(1);
  });

  it('refuses a dynamic import and a require', () => {
    expect(importViolations({ 'src/a.ts': "const m = await import('@erp/db');" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "const m = require('fs');" })).toHaveLength(1);
  });

  it('refuses a dynamic import with options or a template literal', () => {
    expect(
      importViolations({ 'src/a.ts': "const m = await import('@erp/db', { with: {} });" }),
    ).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': 'const m = await import(`node:fs`);' })).toHaveLength(1);
    expect(
      importViolations({
        'src/a.ts': "const d = await import('../data/x.json', { with: { type: 'json' } });",
      }),
    ).toHaveLength(1);
  });

  it('refuses an absolute path', () => {
    expect(importViolations({ 'src/a.ts': "import x from '/etc/x.ts';" })).toHaveLength(1);
  });
});
