// @vitest-environment node
// The package imports no workspace package and nothing outside its own folder, and only the
// `/parse` entry reaches Chevrotain (design 2.12, KF3): the browser's evaluation entry never
// carries the parser.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Module specifiers named by import, export-from and dynamic import in `source`. */
export function specifiers(source: string): string[] {
  const out: string[] = [];
  // Comments are not imports. A line comment starts at the beginning of a line or after blanks.
  source = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of source.matchAll(re)) out.push(m[1] as string);
  return out;
}

const isChevrotain = (s: string) => s === 'chevrotain' || s.startsWith('chevrotain/');

/** Resolves a relative specifier from `from` to a key of `files`; undefined when none matches. */
function resolveRelative(
  files: Record<string, string>,
  from: string,
  spec: string,
): { path: string; leaves: boolean } {
  const joined = posix.normalize(posix.join(posix.dirname(from), spec));
  if (joined === '..' || joined.startsWith('../')) return { path: joined, leaves: true };
  const candidates = [joined, `${joined}.ts`, `${joined}/index.ts`];
  return { path: candidates.find((c) => c in files) ?? joined, leaves: false };
}

/**
 * `files` maps a path relative to the package folder (`src/index.ts`) to its source. Returns one
 * line per violation: an `@erp/` import, an import leaving the package, an import that does not
 * resolve, and any of `entries` (other than the entry under `src/parse/`) whose import closure
 * reaches `src/parse/` or Chevrotain.
 */
export function importViolations(files: Record<string, string>, entries: string[]): string[] {
  const errors: string[] = [];
  const edges = new Map<string, { files: string[]; chevrotain: boolean }>();
  for (const [file, source] of Object.entries(files)) {
    const node = { files: [] as string[], chevrotain: false };
    edges.set(file, node);
    for (const spec of specifiers(source)) {
      if (spec.startsWith('@erp/')) errors.push(`${file} imports ${spec}`);
      else if (isChevrotain(spec)) node.chevrotain = true;
      else if (spec.startsWith('.')) {
        const r = resolveRelative(files, file, spec);
        if (r.leaves) errors.push(`${file} imports ${spec}, which leaves the package`);
        else if (!(r.path in files)) errors.push(`${file} imports ${spec}, which does not resolve`);
        else node.files.push(r.path);
      } else if (spec.startsWith('/')) {
        errors.push(`${file} imports the absolute path ${spec}`);
      }
    }
  }
  for (const entry of entries) {
    if (entry.startsWith('src/parse/')) continue;
    const seen = new Set<string>();
    const stack = [entry];
    while (stack.length) {
      const f = stack.pop() as string;
      if (seen.has(f)) continue;
      seen.add(f);
      if (f.startsWith('src/parse/')) {
        errors.push(`entry ${entry} reaches ${f}`);
        continue;
      }
      const node = edges.get(f);
      if (!node) continue;
      if (node.chevrotain) errors.push(`entry ${entry} reaches chevrotain through ${f}`);
      stack.push(...node.files);
    }
  }
  return errors;
}

function readSources(dir: string, base = dir, out: Record<string, string> = {}) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) readSources(p, base, out);
    else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(e.name)) {
      out[relative(pkgRoot, p).split(sep).join('/')] = readFileSync(p, 'utf8');
    }
  }
  return out;
}

describe('imports of packages/formula', () => {
  const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as {
    exports: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const entries = Object.values(pkg.exports).map((p) => posix.normalize(p));

  it('has the eight entries', () => {
    expect(Object.keys(pkg.exports).sort()).toEqual(
      ['.', './check', './dates', './eval', './expr', './functions', './parse', './print'].sort(),
    );
  });

  it('declares no workspace dependency', () => {
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(names.filter((n) => n.startsWith('@erp/'))).toEqual([]);
  });

  it('imports no workspace package, nothing outside the folder, and no parser outside /parse', () => {
    const files = readSources(join(pkgRoot, 'src'));
    expect(Object.keys(files).length).toBeGreaterThan(5);
    for (const e of entries) expect(e in files).toBe(true);
    expect(importViolations(files, entries)).toEqual([]);
  });

  it('imports chevrotain nowhere outside src/parse/', () => {
    const files = readSources(join(pkgRoot, 'src'));
    for (const [f, source] of Object.entries(files)) {
      if (f.startsWith('src/parse/')) continue;
      expect(specifiers(source).filter(isChevrotain), f).toEqual([]);
    }
  });
});

describe('importViolations on in-memory file sets', () => {
  const entries = ['src/index.ts', 'src/eval/index.ts', 'src/parse/index.ts'];
  const clean = {
    'src/index.ts': `export * from './types.ts';`,
    'src/types.ts': `import type { Big } from 'big.js'; export type D = Big;`,
    'src/eval/index.ts': `import '../functions/all.ts'; export {};`,
    'src/functions/all.ts': `import './registry.ts';`,
    'src/functions/registry.ts': `export const x = 1;`,
    'src/parse/index.ts': `import { createToken } from 'chevrotain'; import '../types.ts';`,
  };

  it('accepts a clean set, with chevrotain only under src/parse/', () => {
    expect(importViolations(clean, entries)).toEqual([]);
  });

  it('does not take a comment for an import', () => {
    const v = importViolations(
      { ...clean, 'src/types.ts': `// import '@erp/db';\n/* import 'chevrotain'; */ export {};` },
      entries,
    );
    expect(v).toEqual([]);
  });

  it('fails on an @erp/ import', () => {
    const v = importViolations(
      { ...clean, 'src/types.ts': `import { newId } from '@erp/db/id';` },
      entries,
    );
    expect(v).toEqual(['src/types.ts imports @erp/db/id']);
  });

  it('fails on a path leaving the package', () => {
    const v = importViolations(
      { ...clean, 'src/types.ts': `export * from '../../records/src/index.ts';` },
      entries,
    );
    expect(v.some((e) => e.includes('leaves the package'))).toBe(true);
  });

  it('fails on an import that does not resolve', () => {
    const v = importViolations({ ...clean, 'src/types.ts': `import './missing.ts';` }, entries);
    expect(v.some((e) => e.includes('does not resolve'))).toBe(true);
  });

  it('fails when a non-parse entry reaches src/parse/, directly or deeper', () => {
    const direct = importViolations(
      { ...clean, 'src/eval/index.ts': `import '../parse/index.ts';` },
      entries,
    );
    expect(direct).toContain('entry src/eval/index.ts reaches src/parse/index.ts');
    const deep = importViolations(
      { ...clean, 'src/functions/registry.ts': `import '../parse/index.ts';` },
      entries,
    );
    expect(deep).toContain('entry src/eval/index.ts reaches src/parse/index.ts');
  });

  it('fails when a non-parse entry reaches chevrotain, in any form', () => {
    for (const line of [
      `import { Lexer } from 'chevrotain';`,
      `import type { IToken } from 'chevrotain/lib/x';`,
      `export * from 'chevrotain';`,
      `const m = await import('chevrotain');`,
    ]) {
      const v = importViolations({ ...clean, 'src/functions/registry.ts': line }, entries);
      expect(v, line).toEqual([
        'entry src/eval/index.ts reaches chevrotain through src/functions/registry.ts',
      ]);
    }
    const direct = importViolations({ ...clean, 'src/index.ts': `import 'chevrotain';` }, entries);
    expect(direct).toEqual(['entry src/index.ts reaches chevrotain through src/index.ts']);
  });
});
