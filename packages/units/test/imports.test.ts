// @vitest-environment node
// The package stands alone: every file under `src` imports only a relative path that stays inside `src`; no
// `@erp/` package, no package, no `node:` module. And a second calculation (`test/reference-*.ts`) shares no
// code with the first: it has no import but `import type`. Read with the token reader of @erp/ads-signals,
// so no comment, quote or missing space hides an import.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tokens } from '../../ads-signals/test/source-tokens.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * What import, export-from, dynamic import and require name in `source`, and whether the whole statement is
 * an `import type`. A module that no plain text names is `(unreadable)`.
 */
function imports(source: string): { spec: string; typeOnly: boolean }[] {
  const out: { spec: string; typeOnly: boolean }[] = [];
  for (const [, name] of source.matchAll(/^\s*\/\/\/\s*<reference[^>]*=\s*['"]([^'"]*)/gm)) {
    out.push({ spec: name as string, typeOnly: false });
  }
  const all = tokens(source);
  const isSign = (at: number, value: string) => all[at]?.kind === 'sign' && all[at].value === value;
  const isText = (at: number) => all[at]?.kind === 'text';
  let typeOnly = false;
  for (const [at, { kind, value }] of all.entries()) {
    if (kind !== 'word' || isSign(at - 1, '.') || isSign(at - 1, '?.')) continue;
    if (value === 'import' || value === 'export') {
      // `import type from './x.ts'` is a value with the name `type`.
      const next = all[at + 1];
      const named = isSign(at + 2, '{') || isSign(at + 2, '*') || all[at + 2]?.kind === 'word';
      const isDefault = all[at + 2]?.value === 'from' && isText(at + 3);
      typeOnly = value === 'import' && next?.value === 'type' && named && !isDefault;
    }
    if ((value === 'import' || value === 'from') && isText(at + 1)) {
      out.push({ spec: all[at + 1]?.value as string, typeOnly });
    } else if (value === 'require' || (value === 'import' && isSign(at + 1, '('))) {
      const isPlain = isSign(at + 1, '(') && isText(at + 2) && isSign(at + 3, ')');
      out.push({
        spec: isPlain ? (all[at + 2]?.value as string) : '(unreadable)',
        typeOnly: false,
      });
    }
  }
  return out;
}

/** `files` maps a path relative to the package folder (`src/index.ts`) to its source; one line per violation. */
function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const { spec } of imports(source)) {
      // Only plain paths: an encoded point would leave `src` unseen.
      const inside =
        /^\.\.?\/[\w./-]+$/.test(spec) &&
        posix.normalize(posix.join(posix.dirname(file), spec)).startsWith('src/');
      if (!inside) errors.push(`${file} imports ${spec}`);
    }
  }
  return errors;
}

/** The imports of a second calculation that bring in code. */
function sharedCode(source: string): string[] {
  return imports(source)
    .filter(({ typeOnly }) => !typeOnly)
    .map(({ spec }) => spec);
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

describe('imports of packages/units/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('accepts relative imports inside src', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
      'src/sub/b.ts': "import { a } from '../a.ts';",
      'src/a.ts': "// import x from '@erp/db';\nexport const a = \"import 'zod'\";",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it.each([
    "import { x } from '@erp/db';",
    "import type { Money } from '@erp/records';",
    "import Big from 'big.js';",
    "import { readFileSync } from 'node:fs';",
    "export * from 'zod';",
    "import'zod';",
    "import x from '../test/x.ts';",
    "import x from '../../package.json';",
    "import x from '/etc/x.ts';",
    "import x from './%2e%2e/%2e%2e/test/x.ts';",
    "const m = await import('zod');",
    "const m = require('fs');",
    'const load = require;',
    "type T = import('zod').T;",
    '/// <reference types="node" />',
  ])('refuses %j', (source) => {
    expect(importViolations({ 'src/a.ts': source })).toHaveLength(1);
  });
});

describe('a second calculation shares no code with the first', () => {
  it('no test/reference-*.ts imports anything but types', () => {
    const files = Object.entries(readTree(join(pkgRoot, 'test'))).filter(([file]) =>
      /(^|\/)reference-[^/]*\.ts$/.test(file),
    );
    const shared = files.flatMap(([file, source]) =>
      sharedCode(source).map((s) => `${file}: ${s}`),
    );
    expect(shared).toEqual([]);
  });

  it.each([
    "import type { UnitState } from '../src/index.ts';",
    "import type * as units from '../src/index.ts';",
    "import type Units from '../src/index.ts';",
    "import type {\n  A,\n  B,\n} from '../src/types.ts';\nexport const a = 1;\nexport type C = A | B;",
  ])('accepts %j', (source) => {
    expect(sharedCode(source)).toEqual([]);
  });

  it.each([
    "import { canMove } from '../src/index.ts';",
    "import { type UnitState } from '../src/index.ts';",
    "import type from '../src/index.ts';",
    "import '../src/index.ts';",
    "import type { A } from '../src/types.ts';\nimport { b } from '../src/states.ts';",
    "import type { A } from '../src/types.ts';\nexport { b } from '../src/states.ts';",
    "export * from '../src/index.ts';",
    "import { mulberry32 } from './random.ts';",
    "const m = await import('../src/index.ts');",
    "const m = require('../src/index.ts');",
  ])('refuses %j', (source) => {
    expect(sharedCode(source)).toHaveLength(1);
  });
});
