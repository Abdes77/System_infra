// @vitest-environment node
// Import rules of packages/industry-packs/src (Q48.101). A file under `src` may import a relative
// path inside `src` and exactly `zod`; besides these only `src/packs.ts` the list `packs/index.ts`,
// and only `src/testing.ts` a `.json` file under `fixtures/`, with `with { type: 'json' }`. Nothing
// in `src` imports `src/testing.ts`: it is an entry for tests.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Module specifiers named by import, export-from, dynamic import and require in `source`. */
function specifiers(source: string): { spec: string; json: boolean }[] {
  const out: { spec: string; json: boolean }[] = [];
  // Line comments first: a `packs/*.json` in one would open a block comment that hides the imports
  // up to the end of the next one.
  const code = source.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"](\s+with\s*\{\s*type\s*:\s*['"]json['"]\s*\})?/g,
    /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*[,)]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    for (const m of code.matchAll(re)) out.push({ spec: m[1] as string, json: m[2] !== undefined });
  }
  return out;
}

/** `files` maps a path from the package folder to its source; one line comes back per violation. */
function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const { spec, json } of specifiers(source)) {
      if (spec === 'zod') continue;
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        errors.push(`${file} imports ${spec}, which is not zod`);
        continue;
      }
      const target = posix.normalize(posix.join(posix.dirname(file), spec));
      if (target === 'src/testing.ts') {
        errors.push(`${file} imports ${spec}, which is for tests only`);
      } else if (target.startsWith('src/')) {
        if (!target.endsWith('.ts')) errors.push(`${file} imports ${spec} without its extension`);
      } else if (target === 'packs/index.ts' && file === 'src/packs.ts') {
        // The list of the packs stands beside the packs: their names are an industry's words.
      } else if (/^fixtures\/.+\.json$/.test(target) && file === 'src/testing.ts') {
        if (!json) errors.push(`${file} imports ${spec} without with { type: 'json' }`);
      } else {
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

describe('imports of packages/industry-packs/src', () => {
  it('imports: every file of src keeps the rules and writes no star export', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(['src/index.ts', 'src/types.ts', 'src/testing.ts']),
    );
    // The reader sees the imports that are there, so an empty answer below means something.
    expect(specifiers(files['src/types.ts'] as string).map((s) => s.spec)).toContain('zod');
    expect(importViolations(files)).toEqual([]);
    for (const [file, source] of Object.entries(files)) {
      expect(/\bexport\s*\*/.test(source), file).toBe(false);
    }
  });

  it('imports: a Node built-in, a workspace package and a path that leaves the package are refused', () => {
    const refused = [
      "import { readFileSync } from 'node:fs';",
      "import { readFileSync } from 'fs';",
      "import type { ConfigObject } from '@erp/config';",
      "export { x } from '@erp/db/id';",
      "export * from '@erp/config';",
      "import '@erp/config';",
      "import {\n  a,\n  b,\n} from '@erp/config';",
      "const m = await import('node:fs');",
      "const m = await import('@erp/config', { with: {} });",
      'const m = await import(`node:fs`);',
      "const m = require('fs');",
      "import x from 'zod/v4/core';",
      "import x from '../../config/src/index.ts';",
      "import x from '../test/imports.test.ts';",
      "import x from '../package.json' with { type: 'json' };",
      "import x from '/etc/x.ts';",
      "import { a } from './a';",
      "import { samplePack } from './testing.ts';",
      "// The files are packs/*.json.\nimport { a } from 'node:fs';\n/** A comment. */",
    ];
    for (const source of refused) {
      expect(importViolations({ 'src/index.ts': source }), source).toHaveLength(1);
    }
    expect(importViolations({ 'src/words/a.ts': "import x from '../../x.ts';" })).toHaveLength(1);
  });

  it('imports: src, zod, and the packs and fixtures from their one file are accepted', () => {
    const list = "import { FILES } from '../packs/index.ts';";
    const pack = "import p from '../packs/a.json' with { type: 'json' };";
    const fixture = "import f from '../fixtures/a.json' with { type: 'json' };";
    expect(
      importViolations({
        'src/index.ts':
          "// import x from '@erp/db';\nexport { a } from './a.ts';\nimport { z } from 'zod';",
        'src/words/a.ts': "import type { WordForms } from '../types.ts';",
        'src/packs.ts': list,
        'src/testing.ts': fixture,
      }),
    ).toEqual([]);
    expect(importViolations({ 'src/registry.ts': list })).toHaveLength(1);
    expect(importViolations({ 'src/packs.ts': pack })).toHaveLength(1);
    expect(importViolations({ 'src/packs.ts': fixture })).toHaveLength(1);
    expect(
      importViolations({ 'src/testing.ts': "import f from '../fixtures/a.json';" }),
    ).toHaveLength(1);
  });
});
