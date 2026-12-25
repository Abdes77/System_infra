// @vitest-environment node
// The package stands alone (Q41.301): every file under `src` imports only a relative path that
// stays inside `src`, a `.json` file of `src` with `with { type: 'json' }`, or
// `get-east-asian-width`. No `@erp/` package, no `node:` module, no `zod`.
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

const ALLOWED_PACKAGES = ['get-east-asian-width'];

/**
 * `files` maps a path relative to the package folder (`src/index.ts`) to its source. Returns one
 * line per violation.
 */
export function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const { spec, json } of specifiers(source)) {
      if (ALLOWED_PACKAGES.includes(spec)) continue;
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        errors.push(`${file} imports ${spec}, which is not a relative path`);
        continue;
      }
      const joined = posix.normalize(posix.join(posix.dirname(file), spec));
      if (joined !== 'src' && !joined.startsWith('src/')) {
        errors.push(`${file} imports ${spec}, which leaves src`);
      } else if (joined.endsWith('.json') && !json) {
        errors.push(`${file} imports ${spec} without with { type: 'json' }`);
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

describe('imports of packages/ads-text/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('keeps the entry and the dependencies of package.json', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as {
      sideEffects: boolean;
      exports: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
    expect(pkg.dependencies).toEqual({ 'get-east-asian-width': 'catalog:' });
    expect(pkg.devDependencies).toEqual({
      typescript: 'catalog:',
      vitest: 'catalog:',
      zod: 'catalog:',
    });
  });

  it('accepts relative imports, the width package and json with the attribute', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
      'src/sub/b.ts': "import r from '../rules/style.json' with { type: 'json' };",
      'src/a.ts':
        "// import x from '@erp/db';\nimport { eastAsianWidth } from 'get-east-asian-width';",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it.each([
    "import { x } from '@erp/db';",
    "import { readFileSync } from 'node:fs';",
    "import { z } from 'zod';",
    "import type { ZodType } from 'zod';",
    "import x from 'get-east-asian-width/lookup';",
    "import x from '../test/rule-schema.ts';",
    "import x from '/etc/x.ts';",
    "import r from './rules/style.json';",
    "const m = await import('@erp/db');",
    "const m = require('fs');",
  ])('refuses %s', (line) => {
    expect(importViolations({ 'src/a.ts': line })).toHaveLength(1);
  });
});
