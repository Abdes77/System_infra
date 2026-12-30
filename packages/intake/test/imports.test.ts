// @vitest-environment node
// The package stays browser-safe: every file under `src` imports only a relative path that stays
// inside `src`, a dictionary of the package, or one of the packages below (design 14.3), and
// names no global of Node.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Exact specifiers; `@noble/hashes` is used through its two browser-safe entries, `date-fns` through
 * the three functions the package needs (its index loads all 304 files, 0.4 s at each start).
 */
const PACKAGES = new Set([
  '@date-fns/tz',
  '@date-fns/utc',
  '@erp/money',
  '@noble/hashes/sha2.js',
  '@noble/hashes/utils.js',
  'date-fns/format',
  'date-fns/isValid',
  'date-fns/parse',
  'leven',
  'libphonenumber-js',
  'zod',
]);
const NODE_GLOBALS = ['process', 'Buffer', 'require', '__dirname'];

/** `source` without its comments; a `//` inside a string stays. */
export function withoutComments(source: string): string {
  return source.replace(
    /('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/.*$/gm,
    (_, text: string | undefined) => text ?? ' ',
  );
}

/** Module specifiers named by import, export-from, dynamic import and require in `code`. */
export function specifiers(code: string): string[] {
  const out: string[] = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of code.matchAll(re)) out.push(m[1] as string);
  return out;
}

/**
 * `files` maps a path relative to the package folder (`src/index.ts`) to its source. Returns one
 * line per violation.
 */
export function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    const code = withoutComments(source);
    for (const spec of specifiers(code)) {
      if (spec.startsWith('./') || spec.startsWith('../')) {
        const joined = posix.normalize(posix.join(posix.dirname(file), spec));
        const inSrc = joined === 'src' || joined.startsWith('src/');
        if (!inSrc && !/^dictionaries\/[^/]+\.json$/.test(joined)) {
          errors.push(`${file} imports ${spec}, which leaves src`);
        }
      } else if (!PACKAGES.has(spec)) {
        errors.push(`${file} imports ${spec}, which is not an allowed package`);
      }
    }
    if (/\bimport\s*\(\s*[^'"\s]/.test(code)) {
      errors.push(`${file} imports a specifier that is not a plain string`);
    }
    for (const name of NODE_GLOBALS) {
      if (new RegExp(`\\b${name}\\b`).test(code)) errors.push(`${file} names ${name}`);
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

const one = (source: string) => importViolations({ 'src/a.ts': source });

describe('imports of packages/intake/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('accepts relative imports, dictionaries and the allowed packages', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
      'src/sub/b.ts':
        "import { a } from '../a.ts';\nimport en from '../../dictionaries/en.json' with { type: 'json' };",
      'src/a.ts': [
        "// import x from '@erp/db'; process and require are only words here",
        "/* Buffer __dirname import y from 'node:fs' */",
        ...[...PACKAGES].map((name) => `export * from '${name}';`),
        "export const url = 'https://example.test'; // require",
        'export interface F { required: boolean }',
      ].join('\n'),
    };
    expect(importViolations(files)).toEqual([]);
  });

  it('refuses another workspace package and another package', () => {
    expect(one("import { x } from '@erp/db';")).toHaveLength(1);
    expect(one("import Big from 'big.js';")).toHaveLength(1);
    expect(one("export * from '@erp/money/convert';")).toHaveLength(1);
    expect(one("import { x } from 'date-fns/parse/x';")).toHaveLength(1);
    expect(one("import { x } from 'date-fns/locale';")).toHaveLength(1);
    expect(one("import { parse } from 'date-fns';")).toHaveLength(1);
  });

  it('refuses a node: module and a bare Node name', () => {
    expect(one("import { readFileSync } from 'node:fs';")).toHaveLength(1);
    expect(one("import { join } from 'path';")).toHaveLength(1);
  });

  it('refuses a path leaving src', () => {
    expect(one("import x from '../test/x.ts';")).toHaveLength(1);
    expect(one("import x from '../package.json';")).toHaveLength(1);
    expect(one("import x from '../dictionaries/en.ts';")).toHaveLength(1);
    expect(one("import x from '/etc/x.ts';")).toHaveLength(1);
  });

  it('refuses a dynamic import of anything else', () => {
    expect(one("const m = await import('@erp/db');")).toHaveLength(1);
    // Joined here, so that `pnpm check:no-eval` does not read the fixture as code.
    expect(one(['const m = await import', '(name);'].join(''))).toHaveLength(1);
  });

  it('refuses the globals of Node', () => {
    expect(one('const e = process.cwd();')).toHaveLength(1);
    expect(one('const b = Buffer.from([]);')).toHaveLength(1);
    expect(one('const d = __dirname;')).toHaveLength(1);
    expect(one("const m = require('zod');")).toHaveLength(1);
    expect(one("const s = '//'; process.exit();")).toHaveLength(1);
  });
});
