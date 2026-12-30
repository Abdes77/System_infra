// Frozen contract test: docs/contracts/permissions.md §6. `systemPolicy()` switches permissions
// off, so only the files of `system-importers.allow.json` may import `@erp/records/system`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const allow: string[] = JSON.parse(readFileSync(join(here, 'system-importers.allow.json'), 'utf8'));

const MODULE = 'packages/records/src/system';
const SKIPPED = [
  'node_modules',
  'test',
  'tests',
  '__tests__',
  'fixtures',
  'dist',
  '.next',
  '.turbo',
];
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST_FILE = /\.(test|spec)\.[a-z]+$/;
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"`])([^'"`\n]+)\1/g;

/** The code files below `dir` (a path from the repository root) that §6.2 scans. */
function codeFiles(dir: string): string[] {
  if (!existsSync(join(root, dir))) return [];
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED.includes(entry.name) ? [] : codeFiles(path);
    return CODE.test(entry.name) && !TEST_FILE.test(entry.name) ? [path] : [];
  });
}
const folders = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => posix.join(dir, entry.name));

/** True when the text of `file` imports the module, by its package name or a relative path. */
function importsSystem(file: string, text: string): boolean {
  return [...text.matchAll(SPECIFIER)].some(([, , specifier = '']) => {
    if (specifier === '@erp/records/system') return true;
    if (!specifier.startsWith('.')) return false;
    return posix.join(posix.dirname(file), specifier).replace(/\.[a-z]+$/, '') === MODULE;
  });
}
const allowed = (file: string): boolean =>
  allow.some((entry) =>
    entry.endsWith('/**') ? file.startsWith(entry.slice(0, -2)) : file === entry,
  );

describe('importers of @erp/records/system', () => {
  it('the allow-list holds exactly the fifteen entries of the contract (§6.1)', () => {
    expect(allow).toEqual([
      'packages/server/src/inbox/records.ts',
      'packages/server/src/invoicing/payments.ts',
      'packages/server/src/invoicing/post.ts',
      'packages/server/src/invoicing/recalc.ts',
      'packages/server/src/provision.ts',
      'packages/server/src/schedule/records.ts',
      'packages/server/src/usage-sweep.ts',
      'packages/server-admin/src/procedures/export.ts',
      'packages/server-admin/src/config/upgrade.ts',
      'tools/perf/**',
      'tools/seed/**',
      'packages/records/src/store/computed.ts',
      'packages/server/src/purchasing/recalc.ts',
      'packages/server/src/purchasing/orders.ts',
      'packages/server/src/purchasing/receipts.ts',
    ]);
    expect(allowed('tools/perf/seed/run.mjs')).toBe(true);
    expect(allowed('tools/performance.ts')).toBe(false);
    expect(allowed('packages/server/src/provision.test.ts')).toBe(false);
  });

  it.each([
    [`import { systemPolicy } from '@erp/records/system';`, 'packages/server/src/x.ts', true],
    [`const m = await import("@erp/records/system");`, 'apps/client/src/x.ts', true],
    [`const { systemPolicy } = require('@erp/records/system')`, 'tools/kpi/x.cjs', true],
    [`export { systemPolicy } from './system.ts';`, 'packages/records/src/index.ts', true],
    [`import { systemPolicy } from '../system';`, 'packages/records/src/store/get.ts', true],
    [`import x from '../../../records/src/system.ts';`, 'packages/server/src/a/b.ts', true],
    [`import { createRecordStore } from '@erp/records';`, 'packages/server/src/x.ts', false],
    [`import { x } from './system.ts';`, 'packages/server/src/x.ts', false],
  ])('the scan reads %s in %s as %s (§6.1)', (text, file, expected) => {
    expect(importsSystem(file, text)).toBe(expected);
  });

  it('no file outside the allow-list imports the module (§6.1, §6.2)', () => {
    const scanned = [...folders('packages').map((p) => `${p}/src`), ...folders('apps'), 'tools'];
    const files = scanned.flatMap(codeFiles);
    expect(files.length).toBeGreaterThan(20);
    expect(files).toContain(`${MODULE}.ts`);
    const importers = files.filter(
      (file) =>
        file !== `${MODULE}.ts` && importsSystem(file, readFileSync(join(root, file), 'utf8')),
    );
    expect(importers.filter((file) => !allowed(file))).toEqual([]);
  });
});
