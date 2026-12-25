// The one entry of the allow list of the egress-only check for documents (TIMPU1S14): it lets
// packages/intake-docs/src/process/host.ts start the reading process, and no other file. Every case
// builds a temporary root, runs `node tools/checks/egress-only.mjs <root>` and reads its report.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const checkFile = join(repo, 'tools', 'checks', 'egress-only.mjs');

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function run(files: Record<string, string>): { ok: boolean; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'egress-only-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  const r = spawnSync('node', [checkFile, root], { encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` };
}

describe('egress-only and packages/intake-docs/src/process/host.ts', () => {
  const HOST = 'packages/intake-docs/src/process/host.ts';
  const text = readFileSync(join(repo, HOST), 'utf8');
  const real: { file: string; reason: string }[] = JSON.parse(
    readFileSync(join(repo, 'tools', 'checks', 'egress-allow.json'), 'utf8'),
  );
  const entries = real.filter(({ file }) => file.startsWith('packages/intake-docs/'));

  it('passes with the entry of the real list, which is the only one of the package', () => {
    expect(entries.map(({ file }) => file)).toEqual([HOST]);
    const r = run({ [HOST]: text, 'tools/checks/egress-allow.json': JSON.stringify(entries) });
    expect(r.out).toContain('egress-only ok');
    expect(r.ok).toBe(true);
  });

  it('fails without the entry, and for a neighbour with it', () => {
    const without = run({ [HOST]: text });
    expect(without.ok).toBe(false);
    expect(without.out).toContain(`${HOST}:`);
    expect(without.out).toContain('import of node:child_process');

    const neighbour = 'packages/intake-docs/src/process/parent.ts';
    const beside = run({
      [HOST]: text,
      [neighbour]: text,
      'tools/checks/egress-allow.json': JSON.stringify(entries),
    });
    expect(beside.ok).toBe(false);
    expect(beside.out).toContain(`${neighbour}:`);
    expect(beside.out).not.toContain(`${HOST}:`);
  });
});
