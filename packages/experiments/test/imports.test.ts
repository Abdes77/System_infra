// @vitest-environment node
// The package stands alone: every file under `src` imports only a relative path that stays inside
// `src`, and names nothing that only Node has.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tokens } from '../../ads-signals/test/source-tokens.ts';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** Never written in `src`, not even as the name of a member. */
const NODE_ONLY = ['Buffer', 'process', 'require', '__dirname', '__filename', 'global'];

/** One line per violation of the file at `path` (below the package folder, `src/index.ts`). */
function violations(path: string, source: string): string[] {
  const found = /^\s*\/\/\/\s*<reference/m.test(source) ? ['a reference directive'] : [];
  const all = tokens(source);
  for (const [at, { kind, value }] of all.entries()) {
    if (kind !== 'word') continue;
    const next = all[at + 1];
    if (NODE_ONLY.includes(value)) found.push(value);
    else if (value === 'import' && next?.value === '(') found.push('a dynamic import');
    else if ((value === 'import' || value === 'from') && next?.kind === 'text') {
      const to = posix.normalize(posix.join(posix.dirname(path), next.value));
      if (!/^\.\.?\/[\w./-]+$/.test(next.value) || !to.startsWith('src/')) {
        found.push(`an import of ${next.value}`);
      }
    }
  }
  return found.map((what) => `${path}: ${what}`);
}

describe('imports of packages/experiments/src', () => {
  it('has files and no violation', () => {
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) =>
      name.endsWith('.ts'),
    );
    expect(files).toContain('index.ts');
    const found = files.flatMap((name) =>
      violations(`src/${name}`, readFileSync(join(src, name), 'utf8')),
    );
    expect(found).toEqual([]);
  });

  it.each([
    "import { x } from '@erp/db';",
    "import { readFileSync } from 'node:fs';",
    "export * from 'zod';",
    "import'fs';",
    "import x from '../test/x.ts';",
    "import x from './%2e%2e/x.ts';",
    "const m = await import('./a.ts');",
    "const m = require('./a.ts');",
    "const size = Buffer.byteLength('x');",
    'const args = process.argv;',
    'globalThis.process;',
    '/// <reference types="node" />',
  ])('refuses %j', (source) => {
    expect(violations('src/a.ts', source)).toHaveLength(1);
  });

  it('accepts a relative import inside src, and words in comments and texts', () => {
    const source = "// process\nimport type { T } from './types.ts';\nconst a = 'Buffer';";
    expect(violations('src/a.ts', source)).toEqual([]);
  });
});
