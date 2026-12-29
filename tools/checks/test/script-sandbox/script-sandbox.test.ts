// Tests of the script-sandbox check beyond the one-rule fixtures of `pnpm check:selftest`: which
// two files may start a process, by their full paths. Every case builds a temporary root, runs
// `node tools/checks/script-sandbox.mjs <root>` and reads its report.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const checkFile = join(repo, 'tools', 'checks', 'script-sandbox.mjs');
const HOMES = ['packages/script-sandbox/src/local.ts', 'packages/intake-docs/src/process/host.ts'];

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function run(files: Record<string, string>): { ok: boolean; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'script-sandbox-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  const r = spawnSync('node', [checkFile, root], { encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` };
}

describe('script-sandbox', () => {
  it.each(HOMES)('passes %s, as it stands in the repository', (home) => {
    const r = run({ [home]: readFileSync(join(repo, home), 'utf8') });
    expect(r.out).toContain('script-sandbox ok');
    // Read, and not passed over.
    expect(r.out).toContain('1 files that name the stand-in or child_process');
    expect(r.ok).toBe(true);
  });

  const text = `import { spawn } from 'node:child_process';\nexport const s = spawn;\n`;
  it.each([
    'packages/intake-docs/src/process/parent.ts',
    'packages/intake-docs/src/process/runner.ts',
    'packages/intake-docs/src/process/host.mjs',
    'packages/intake-docs/src/process/host/index.ts',
    'packages/intake-docs/src/host.ts',
    'packages/intake/src/process/host.ts',
    'packages/script-sandbox/src/process/host.ts',
    'apps/worker/packages/intake-docs/src/process/host.ts',
  ])('fails for %s, and names both files that may', (file) => {
    const r = run({ [file]: text });
    expect(r.ok).toBe(false);
    expect(r.out).toContain('script-sandbox check failed');
    expect(r.out).toContain(`${file}:1: imports node:child_process; only ${HOMES.join(' and ')}`);
  });

  it('does not let either import the stand-in outside test code', () => {
    const testing = `import { a } from '@erp/script-sandbox/testing';\nexport const b = a;\n`;
    const r = run(Object.fromEntries(HOMES.map((home) => [home, testing])));
    expect(r.ok).toBe(false);
    for (const home of HOMES) expect(r.out).toContain(`${home}:1: imports @erp/script-sandbox`);
  });
});
