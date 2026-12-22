// @vitest-environment node
// KAD14: every fixture of Meta's pages against the operation it describes. Which operations are
// still open stands in `conformance/open.json`, and that list must be exactly true.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { manager, operations } from '../src/registry.ts';
import { type AnyOperations, runConformance } from './conformance/run.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, 'fixtures');

function readTree(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(files, readTree(full));
    else files[relative(root, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return files;
}

it('conformance: every fixture holds and open.json is exactly true', () => {
  const open: unknown = JSON.parse(readFileSync(join(here, 'conformance/open.json'), 'utf8'));
  const files = existsSync(root) ? readTree(root) : {};
  const { problems, line } = runConformance(
    { ...operations, ...manager } as AnyOperations,
    files,
    open,
  );
  console.log(line);
  expect(problems).toEqual([]);
});
