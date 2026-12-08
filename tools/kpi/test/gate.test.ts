// The wiring of `--gate` in the seven KPI commands, and the rule it relies on.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const kpiDir = resolve(__dirname, '..');
const lib = pathToFileURL(join(kpiDir, 'lib.mjs')).href;

describe('the KPI commands carry the gate', () => {
  for (let n = 1; n <= 7; n++) {
    it(`k${n}.mjs records through record and sets the exit code`, () => {
      const text = readFileSync(join(kpiDir, `k${n}.mjs`), 'utf8');
      expect(text).toContain(`record('K${n}'`);
      expect(text).toMatch(/process\.exitCode = (exitCode|r\.exitCode)/);
      const raw = text.split('\n').filter((l) => l.includes(`writeReading('K${n}'`));
      for (const l of raw) expect(l).toContain('value: null');
    });
  }
});

describe('record with --gate', () => {
  const run = (pass: boolean, args: string[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-'));
    const script = join(dir, 'run.mjs');
    writeFileSync(
      script,
      `import { record } from ${JSON.stringify(lib)};
const root = ${JSON.stringify(dir)};
const { exitCode } = record('K7', { value: 1, pass: ${pass}, detail: 'x' }, process.argv, root);
process.exitCode = exitCode;
`,
    );
    return spawnSync('node', [script, ...args], { encoding: 'utf8' }).status;
  };
  it('exits 1 on a miss with --gate and 0 without', () => {
    expect(run(false, ['--gate'])).toBe(1);
    expect(run(false, [])).toBe(0);
  });
  it('exits 0 on a pass either way', () => {
    expect(run(true, ['--gate'])).toBe(0);
    expect(run(true, [])).toBe(0);
  });
});
