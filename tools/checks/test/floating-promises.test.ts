// biome.json refuses a promise in any code, tests and product, that is neither awaited nor returned
// (`noFloatingPromises`). With fast-check 5 `fc.assert` answers a promise for every property, so a
// floating one leaves its test green whatever the property says. The configuration of the
// repository is run here on a small folder of its own.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
let root = '';

/** The lines of `body` the rule refuses in the file `rel`, counted from 1. */
function refused(rel: string, body: string[]): number[] {
  const head = [
    "import * as fc from 'fast-check';",
    'const claim = fc.property(fc.nat(), () => true);',
    'const holds = () => fc.assert(claim);',
  ];
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${[...head, ...body, 'export { claim, holds };'].join('\n')}\n`);
  const run = spawnSync(
    join(repo, 'node_modules/.bin/biome'),
    ['lint', '--reporter=json', '--diagnostic-level=error', rel],
    { cwd: root, encoding: 'utf8' },
  );
  const { diagnostics } = JSON.parse(run.stdout) as {
    diagnostics: { category: string; location: { start: { line: number } } }[];
  };
  expect(run.status, run.stderr).toBe(diagnostics.length > 0 ? 1 : 0);
  return diagnostics
    .filter((d) => d.category === 'lint/nursery/noFloatingPromises')
    .map((d) => d.location.start.line - head.length)
    .sort((a, b) => a - b);
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'erp-floating-'));
  cpSync(join(repo, 'biome.json'), join(root, 'biome.json'));
  mkdirSync(join(root, 'node_modules'));
  // A copy: the linter reads no types through a link that leads out of its folder.
  cpSync(
    realpathSync(join(repo, 'packages/experiment-rules/node_modules/fast-check')),
    join(root, 'node_modules/fast-check'),
    { recursive: true },
  );
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

it.each([
  'packages/x/test/a.test.ts',
  'packages/x/test/help.ts',
  'e2e/a.spec.ts',
  'packages/x/src/a.ts',
  'apps/x/src/a.ts',
  'tools/a.ts',
])('refuses a floating property in %s, also behind a helper', (rel) => {
  expect(
    refused(rel, [
      'export function floating() {',
      '  fc.assert(claim);',
      '  holds();',
      '}',
      'export async function awaited() {',
      '  fc.assert(claim);',
      '  await fc.assert(claim);',
      '  await holds();',
      '}',
      'export const returned = () => fc.assert(claim);',
    ]),
  ).toEqual([2, 3, 6]);
});

it('takes a file where every property is awaited or returned', () => {
  expect(
    refused('packages/x/test/good.test.ts', [
      'export const awaited = async () => {',
      '  await fc.assert(claim);',
      '};',
      'export const returned = () => fc.assert(claim);',
    ]),
  ).toEqual([]);
});
