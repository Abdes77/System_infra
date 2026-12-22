// @vitest-environment node
// The package stands alone: every file under `src` imports only a relative path that stays
// inside `src` (spec Q41.201). No `@erp/` package, no package, no `node:` module.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tokens } from './source-tokens.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Module specifiers named by import, export-from, dynamic import and require in `source`, read as tokens:
 * no comment, quote or missing space hides one. A module that no plain text names is `(unreadable)`.
 */
export function specifiers(source: string): string[] {
  const out: string[] = [];
  // Of Node or a package it would bring in the types.
  for (const [, name] of source.matchAll(/^\s*\/\/\/\s*<reference[^>]*=\s*['"]([^'"]*)/gm)) {
    out.push(name as string);
  }
  const all = tokens(source);
  const isSign = (at: number, value: string) => all[at]?.kind === 'sign' && all[at].value === value;
  const isText = (at: number) => all[at]?.kind === 'text';
  for (const [at, { kind, value }] of all.entries()) {
    if (kind !== 'word' || isSign(at - 1, '.') || isSign(at - 1, '?.')) continue;
    // `import 'x'`, `import … from 'x'` and `export … from 'x'`; a text follows no other word `from`.
    if ((value === 'import' || value === 'from') && isText(at + 1)) {
      out.push(all[at + 1]?.value as string);
    } else if (value === 'require' || (value === 'import' && isSign(at + 1, '('))) {
      const isPlain = isSign(at + 1, '(') && isText(at + 2) && isSign(at + 3, ')');
      out.push(isPlain ? (all[at + 2]?.value as string) : '(unreadable)');
    }
  }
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
      // `%2e` and `\\x2e` are a point too, so such a path may leave `src` unseen.
      if (!/^[\w./-]+$/.test(spec)) {
        errors.push(`${file} imports ${spec}, which is no plain path`);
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

  it.each([
    "import{x}from'zod';",
    "import*as x from'zod';",
    "import'zod';",
    "export*from'zod';",
    "import { 'a b' as x } from 'zod';",
    "import {\n  a, // it's a\n  b,\n} from 'zod';",
    "import { a /* (a) */ } from 'zod';",
    "import a from /* here */ 'zod';",
    "const a = '/*'; import x from 'zod'; const b = '*/';",
    'const m = await import(`zod`);',
    "const m = await import('zod', { with: { type: 'json' } });",
    'const m = require(`fs`);',
    "const load = require; load('fs');",
    "import fs = require('fs');",
    "// x\u2028import x from 'zod';",
    '/// <reference types="node" />',
  ])('refuses %j', (source) => {
    expect(importViolations({ 'src/a.ts': source })).toHaveLength(1);
  });

  // Put together here, because `pnpm check` (no-eval) refuses this form in the text of every file.
  it.each(['name', "'./a.ts' + name", "('./a.ts')"])(
    'refuses a dynamic import of %s',
    (argument) => {
      const source = `const m = await import${`(${argument})`};`;
      expect(importViolations({ 'src/a.ts': source })).toEqual([
        'src/a.ts imports (unreadable), which is not a relative path',
      ]);
    },
  );

  it.each(['./%2e%2e/%2e%2e/test/x.ts', './\\x2e./x.ts', './a.ts?x'])(
    'refuses the path %s',
    (path) => {
      expect(importViolations({ 'src/a.ts': `import x from '${path}';` })).toHaveLength(1);
    },
  );

  it('finds no import in comments, texts and names', () => {
    const source = `
      /* import x from 'zod'; */ const a = "import x from 'zod'"; const from = { import: a };
      const b = Array.from('abc'); const c = a.require('fs'); const d = import.meta;
    `;
    expect(specifiers(source)).toEqual([]);
  });

  it('refuses an absolute path', () => {
    expect(importViolations({ 'src/a.ts': "import x from '/etc/x.ts';" })).toHaveLength(1);
  });
});
