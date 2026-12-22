// @vitest-environment node
// The package stands alone (design part 40, 14.2): every file under `src` imports only relative
// paths inside `src`, `node:` modules and the packages in `dependencies` of its own package.json.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const dependencies = Object.keys(
  JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')).dependencies,
);

/** Module specifiers named by import, export-from, dynamic import and require in `source`. */
function specifiers(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g,
    /\brequire\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g,
  ];
  return patterns.flatMap((re) => [...code.matchAll(re)].map((m) => m[1] as string));
}

/** `files` maps a path in the package (`src/index.ts`) to its source; one line per violation. */
function importViolations(files: Record<string, string>, packages = dependencies): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const spec of specifiers(source)) {
      if (spec.startsWith('./') || spec.startsWith('../')) {
        const joined = posix.normalize(posix.join(posix.dirname(file), spec));
        if (!joined.startsWith('src/')) errors.push(`${file} imports ${spec}, which leaves src`);
      } else if (
        spec.startsWith('@erp/') ||
        !(spec.startsWith('node:') || packages.some((p) => spec === p || spec.startsWith(`${p}/`)))
      ) {
        errors.push(`${file} imports ${spec}, which is not in dependencies`);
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

describe('imports of packages/intake-files/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('names no workspace package in package.json', () => {
    const manifest = readFileSync(join(pkgRoot, 'package.json'), 'utf8');
    expect(manifest.match(/"@erp\/[^"]+"/g)).toEqual(['"@erp/intake-files"']);
  });

  it.each([
    "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
    "import { crc32 } from 'node:zlib';",
    "import yauzl from 'yauzl';",
    "import { parse } from 'csv-parse/sync';",
    "// import x from '@erp/db';\nexport const a = 1;",
  ])('accepts %s', (source) => {
    expect(importViolations({ 'src/a.ts': source })).toEqual([]);
  });

  it.each([
    "import { x } from '@erp/db';",
    "export * from 'zod';",
    "import x from 'yauzl-other';",
    "import { readFileSync } from 'fs';",
    "import x from '../test/x.ts';",
    "import x from '../../../package.json';",
    "import x from '/etc/x.ts';",
    "const m = await import('@erp/db');",
    "const m = require('fs');",
    'const m = await import(`@erp/db`);',
  ])('refuses %s', (source) => {
    expect(importViolations({ 'src/a.ts': source })).toHaveLength(1);
  });

  it('refuses a workspace package even when it is a dependency', () => {
    const files = { 'src/a.ts': "import { x } from '@erp/db';" };
    expect(importViolations(files, ['@erp/db'])).toHaveLength(1);
  });
});
