// @vitest-environment node
// The package stands alone (design part 37 M1): every file under `src` imports only a relative
// path that stays inside `src`, or one of its three npm packages. No `@erp/` package, no `node:`
// module; only files under `src/playbooks/` may also import `@erp/money`, which is as pure (the
// currency check of the price norms, TKNW2S03). `categories.ts` imports nothing at all.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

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

/** The npm packages the knowledge package may use. */
export const ALLOWED_PACKAGES = ['htmlparser2', 'robots-parser', 'zod'];

/** The one workspace package, and the only folder that may import it. */
const MONEY = '@erp/money';
const MONEY_FOLDER = 'src/playbooks/';

/**
 * `files` maps a path relative to the package folder (`src/index.ts`) to its source. Returns one
 * line per violation: anything but a relative path that stays inside `src` or an allowed package;
 * `src/categories.ts` may import nothing, and `@erp/money` is for `src/playbooks/` alone.
 */
export function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const spec of specifiers(source)) {
      if (file === 'src/categories.ts') {
        errors.push(`${file} imports ${spec}, and it must import nothing`);
        continue;
      }
      if (ALLOWED_PACKAGES.includes(spec)) continue;
      if (spec === MONEY && file.startsWith(MONEY_FOLDER)) continue;
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        errors.push(`${file} imports ${spec}, which is not a relative path`);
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

describe('imports of packages/knowledge/src', () => {
  it('has files and no violation', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('keeps categories.ts free of imports', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(specifiers(files['src/categories.ts'] ?? 'missing import x from "y"')).toEqual([]);
  });

  it('keeps the dependencies of package.json to the three packages and @erp/money', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      exports: Record<string, string>;
    };
    const { [MONEY]: money, ...npm } = pkg.dependencies;
    expect(money).toBe('workspace:*');
    expect(Object.keys(npm).sort()).toEqual([...ALLOWED_PACKAGES].sort());
    expect(Object.values(npm).every((v) => v === 'catalog:')).toBe(true);
    expect(pkg.exports['./categories']).toBe('./src/categories.ts');
    expect(pkg.exports['./playbooks']).toBe('./src/playbooks/index.ts');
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

  it('accepts @erp/money under src/playbooks/ and nowhere else', () => {
    const source = "import { isCurrency } from '@erp/money';";
    expect(importViolations({ 'src/playbooks/document.ts': source })).toEqual([]);
    for (const file of ['src/extract.ts', 'src/index.ts', 'src/playbooks.ts', 'src/sub/a.ts']) {
      expect(importViolations({ [file]: source }), file).toHaveLength(1);
    }
    expect(importViolations({ 'src/categories.ts': source })).toHaveLength(1);
  });

  it('refuses any other workspace package under src/playbooks/', () => {
    for (const spec of ['@erp/db', '@erp/money/src/index.ts', '@erp/server', 'node:fs']) {
      const files = { 'src/playbooks/a.ts': `import { x } from '${spec}';` };
      expect(importViolations(files), spec).toHaveLength(1);
    }
  });

  it('accepts its three packages and refuses any other', () => {
    expect(
      importViolations({
        'src/a.ts':
          "import { Parser } from 'htmlparser2';\nimport r from 'robots-parser';\nimport { z } from 'zod';",
      }),
    ).toEqual([]);
    expect(importViolations({ 'src/a.ts': "import Big from 'big.js';" })).toHaveLength(1);
    expect(importViolations({ 'src/a.ts': "export * from 'zod/v4';" })).toHaveLength(1);
  });

  it('refuses any import in categories.ts', () => {
    expect(importViolations({ 'src/categories.ts': "import { z } from 'zod';" })).toHaveLength(1);
    expect(importViolations({ 'src/categories.ts': "import x from './text.ts';" })).toHaveLength(1);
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

  it('refuses an absolute path', () => {
    expect(importViolations({ 'src/a.ts': "import x from '/etc/x.ts';" })).toHaveLength(1);
  });
});
