// The workspace part brings nothing of the console with it: every import of `src/workspace/**`
// stays inside that folder or names a shared package.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve('packages/blocks-staff/src/workspace');
const SHARED = new Set([
  '@erp/blocks',
  '@erp/blocks/markdown',
  '@erp/i18n',
  '@erp/ui',
  'react',
  'zod',
]);
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g;

/** The imports of a file of the folder that leave what it may take. */
function refused(file: string, source: string): string[] {
  return [...source.matchAll(IMPORT)]
    .map((m) => m[1] as string)
    .filter((spec) =>
      spec.startsWith('.')
        ? !resolve(dirname(file), spec).startsWith(ROOT + sep)
        : !SHARED.has(spec),
    );
}

const files = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => join(ROOT, f));

describe('the imports of the workspace blocks', () => {
  it('reach neither the marker, the index nor another entry of the console', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const file of files) {
      expect(refused(file, readFileSync(file, 'utf8')), file).toEqual([]);
    }
  });

  it('would refuse each of them', () => {
    const file = join(ROOT, 'note', 'Component.tsx');
    for (const spec of [
      '../../marker',
      '../../index.ts',
      '../..',
      '../../parts',
      '../../chart',
      '../../progress',
      '../../icon',
      '@erp/blocks-staff',
      '@erp/blocks-staff/parts',
    ]) {
      for (const source of [
        `import { x } from '${spec}';`,
        `export * from '${spec}';`,
        `import '${spec}';`,
        `await import('${spec}');`,
      ]) {
        expect(refused(file, source), source).toEqual([spec]);
      }
    }
  });
});
