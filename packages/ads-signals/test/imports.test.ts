// @vitest-environment node
// The package stands alone: every file under `src` imports only a relative path that stays
// inside `src` (spec Q41.201). No `@erp/` package, no package, no `node:` module.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Module specifiers named by import, export-from, dynamic import and require in `source`. */
export function specifiers(source: string): string[] {
  const out: string[] = [];
  source = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of source.matchAll(re)) out.push(m[1] as string);
  return out;
}

/**
 * `files` maps a path relative to the package folder (`src/index.ts`) to its source. Returns one
 * line per violation: anything but a relative path that stays inside `src`.
 */
export function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const spec of specifiers(source)) {
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        errors.push(`${file} imports ${spec}, which is not a relative path`);
        continue;
      }
      const joined = posix.normalize(posix.join(posix.dirname(file), spec));
      if (joined !== 'src' && !joined.startsWith('src/')) {
        errors.push(`${file} imports ${spec}, which leaves src`);
      }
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

describe('imports of packages/ads-signals/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('accepts relative imports inside src', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
      'src/sub/b.ts': "import { a } from '../a.ts';",
      'src/a.ts': "// import x from '@erp/db';\nexport const a = 1;",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it('refuses a workspace package', () => {
    expect(importViolations({ 'src/a.ts': "import { x } from '@erp/db';" })).toHaveLength(1);
  });

  it('refuses a package', () => {
    expect(importViolations({ 'src/a.ts': "import Big from 'big.js';" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "export * from 'zod';" })).toHaveLength(1);
  });

  it('refuses simple-statistics, which only the tests may use', () => {
    expect(importViolations({ 'src/a.ts': "import { median } from 'simple-statistics';" })).toEqual(
      ['src/a.ts imports simple-statistics, which is not a relative path'],
    );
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

  it('refuses an absolute path', () => {
    expect(importViolations({ 'src/a.ts': "import x from '/etc/x.ts';" })).toHaveLength(1);
  });
});
