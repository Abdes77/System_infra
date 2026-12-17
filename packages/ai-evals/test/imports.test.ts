// @vitest-environment node
// The package is pure (no database, no network, no `@erp/server`): every file under `src` imports
// only a relative path that stays inside `src`, `ai`, `zod`, `@erp/print/html`, `node:fs/promises`
// or `node:path`. Every test file names the node environment on its first line, because the
// package falls in the happy-dom project of `vitest.config.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED = new Set(['ai', 'zod', '@erp/print/html', 'node:fs/promises', 'node:path']);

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
 * line per violation: anything but an allowed module or a relative path that stays inside `src`.
 */
export function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const spec of specifiers(source)) {
      if (ALLOWED.has(spec)) continue;
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        errors.push(`${file} imports ${spec}, which is not allowed`);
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

describe('imports of packages/ai-evals/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(Object.keys(files)).toContain('src/testing/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('accepts relative imports inside src and the allowed modules', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
      'src/sub/b.ts': "import { a } from '../a.ts';\nimport { escapeHtml } from '@erp/print/html';",
      'src/a.ts': "import { z } from 'zod';\nimport { APICallError } from 'ai';",
      'src/c.ts': "import { readFile } from 'node:fs/promises';\nimport { join } from 'node:path';",
      'src/d.ts': "// import x from '@erp/db';\nexport const d = 1;",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it('refuses the server, the database and other workspace paths', () => {
    expect(
      importViolations({ 'src/a.ts': "import { askModel } from '@erp/server';" }),
    ).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "import { x } from '@erp/db';" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "import { x } from '@erp/print';" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "import { x } from '@erp/print/email';" })).toHaveLength(
      1,
    );
  });

  it('refuses other packages and node modules', () => {
    expect(importViolations({ 'src/a.ts': "import { x } from '@ai-sdk/anthropic';" })).toHaveLength(
      1,
    );
    expect(importViolations({ 'src/a.ts': "import { x } from 'ai/internal';" })).toHaveLength(1);
    expect(
      importViolations({ 'src/a.ts': "import { readFileSync } from 'node:fs';" }),
    ).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "import { request } from 'node:https';" })).toHaveLength(
      1,
    );
  });

  it('refuses a path leaving src, a dynamic import and a require', () => {
    expect(importViolations({ 'src/a.ts': "import x from '../test/x.ts';" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "const m = await import('@erp/db');" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "const m = require('fs');" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "import x from '/etc/x.ts';" })).toHaveLength(1);
  });
});

describe('test files of packages/ai-evals', () => {
  it('each starts with the node environment line', () => {
    const tests = Object.entries(readTree(join(pkgRoot, 'test'))).filter(([file]) =>
      file.endsWith('.test.ts'),
    );
    expect(tests.length).toBeGreaterThan(0);
    const wrong = tests
      .filter(([, source]) => !source.startsWith('// @vitest-environment node\n'))
      .map(([file]) => file);
    expect(wrong).toEqual([]);
  });
});
