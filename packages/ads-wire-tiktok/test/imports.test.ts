// @vitest-environment node
// The package stands alone (Q41.901): a file under `src` imports only a relative path that stays
// inside `src`, or one of the four runtime packages. No `@erp/` package, no `node:` module.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGES = ['@noble/hashes', 'csv-parse', 'fflate', 'libphonenumber-js'];

/** Module specifiers named by import, export-from, dynamic import and require in `source`. */
function specifiers(source: string): string[] {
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

/** `files` maps a path relative to the package folder to its source; one line per violation. */
function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const spec of specifiers(source)) {
      if (spec.startsWith('./') || spec.startsWith('../')) {
        const joined = posix.normalize(posix.join(posix.dirname(file), spec));
        if (joined !== 'src' && !joined.startsWith('src/')) {
          errors.push(`${file} imports ${spec}, which leaves src`);
        }
      } else if (!PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`))) {
        errors.push(`${file} imports ${spec}, which is not allowed`);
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

describe('imports of packages/ads-wire-tiktok/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(Object.keys(files)).toContain('src/wire.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('has the four runtime packages and no other in its manifest', () => {
    const manifest = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    expect(Object.keys(manifest.dependencies).sort()).toEqual(PACKAGES);
    expect(manifest.exports).toEqual({ '.': './src/index.ts' });
    expect(manifest.sideEffects).toBe(false);
  });

  it('accepts relative imports inside src and the four packages with their subpaths', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nexport type * from './sub/b.ts';",
      'src/sub/b.ts': "import { a } from '../a.ts';",
      'src/a.ts':
        "// import x from '@erp/db';\nimport words from './w.json' with { type: 'json' };",
      'src/c.ts': [
        "import { sha256 } from '@noble/hashes/sha2.js';",
        "import { parse } from 'csv-parse/browser/esm/sync';",
        "import { unzipSync } from 'fflate';",
        "import { parsePhoneNumberFromString } from 'libphonenumber-js/max';",
      ].join('\n'),
    };
    expect(importViolations(files)).toEqual([]);
  });

  it.each([
    "import { x } from '@erp/db';",
    "export * from 'zod';",
    "import { readFileSync } from 'node:fs';",
    "import x from 'fflate-other';",
    "import x from '../test/x.ts';",
    "import x from '/etc/x.ts';",
    "const m = await import('@erp/db');",
    "const m = require('fs');",
  ])('refuses %s', (source) => {
    expect(importViolations({ 'src/a.ts': source })).toHaveLength(1);
  });
});
