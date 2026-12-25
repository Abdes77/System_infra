// @vitest-environment node
// The package stays pure: every file under `src` imports only a relative path that stays inside `src`, and
// `@erp/ads-signals` only in `src/rates.ts`. The source is read with the token reader of @erp/ads-signals,
// so no comment, quote or missing space hides an import; `specifiers` is the reader of its import test.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tokens } from '../../ads-signals/test/source-tokens.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Module specifiers named by import, export-from, dynamic import and require in `source`, read as tokens:
 * no comment, quote or missing space hides one. A module that no plain text names is `(unreadable)`.
 */
function specifiers(source: string): string[] {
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

/** `files` maps a path relative to the package folder (`src/index.ts`) to its source; one line per violation. */
function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const spec of specifiers(source)) {
      if (spec === '@erp/ads-signals' && file === 'src/rates.ts') continue;
      // Only plain paths: an encoded point would leave `src` unseen.
      const inside =
        /^\.\.?\/[\w./-]+$/.test(spec) &&
        posix.normalize(posix.join(posix.dirname(file), spec)).startsWith('src/');
      if (!inside) errors.push(`${file} imports ${spec}`);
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

describe('imports of packages/experiment-rules/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('accepts relative imports inside src, and @erp/ads-signals in rates.ts', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
      'src/sub/b.ts': "import { a } from '../a.ts';",
      'src/a.ts': "// import x from '@erp/db';\nexport const a = \"import 'zod'\";",
      'src/rates.ts': "import { compareRates } from '@erp/ads-signals';",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it('refuses @erp/ads-signals outside rates.ts', () => {
    expect(
      importViolations({ 'src/lead.ts': "import { rates } from '@erp/ads-signals';" }),
    ).toEqual(['src/lead.ts imports @erp/ads-signals']);
  });

  it.each([
    "import { x } from '@erp/db';",
    "import s from 'simple-statistics';",
    "import { readFileSync } from 'node:fs';",
    "export * from 'zod';",
    "import'zod';",
    "import x from '../test/x.ts';",
    "import x from '/etc/x.ts';",
    "import x from './%2e%2e/%2e%2e/test/x.ts';",
    "const m = await import('zod');",
    "const m = require('fs');",
    'const load = require;',
    "import fs = require('fs');",
    "type T = import('zod').T;",
    '/// <reference types="node" />',
    "import { compareRates } from '@erp/ads-signals/compare';",
  ])('refuses %j', (source) => {
    expect(importViolations({ 'src/rates.ts': source })).toHaveLength(1);
  });

  // Put together here, because `pnpm check` (no-eval) refuses this form in the text of every file.
  it('refuses a dynamic import of a name', () => {
    const source = `const m = await import${'(name)'};`;
    expect(importViolations({ 'src/a.ts': source })).toEqual(['src/a.ts imports (unreadable)']);
  });
});
