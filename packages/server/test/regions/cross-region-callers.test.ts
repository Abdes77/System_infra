// The scope that lets provisioning reach another region's database (TS7BS12; docs/design/part-31.md
// 2.18) has one user: this test reads the sources of the apps and packages and fails when
// `withCrossRegion` is named anywhere else, however it is reached (an import, a re-export under
// another name, a string).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isTestPath, sourceFiles } from '../../../../tools/checks/lib.mjs';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const NAME = /withCrossRegion|region-scope/;

describe('withCrossRegion', () => {
  it('is named by provisioning and @erp/db only', () => {
    const files = sourceFiles(ROOT, {
      extensions: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
    }).filter((rel) => /^(?:apps|packages)\//.test(rel) && !isTestPath(rel));
    // The walk sees the sources of both.
    expect(files).toContain('apps/admin/server/index.ts');
    expect(files.length).toBeGreaterThan(1_000);
    const naming = files.filter((rel) => NAME.test(readFileSync(`${ROOT}${rel}`, 'utf8')));
    expect(naming.sort()).toEqual([
      'packages/db/src/index.ts',
      'packages/db/src/region-scope.ts',
      // It asks whether the scope is open; it does not enter it.
      'packages/db/src/tenant-db.ts',
      'packages/server/src/provision.ts',
    ]);
    const guard = readFileSync(`${ROOT}packages/db/src/tenant-db.ts`, 'utf8');
    expect(guard).not.toContain('withCrossRegion');
  });
});
