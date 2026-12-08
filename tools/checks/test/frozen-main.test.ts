// The frozen-contract guard and `pnpm contract:record` can be imported from any process (the
// acceptance suite imports `checkReviewed`): importing them runs no command and does not throw
// when the process's argv[1] is no file. Run as scripts, they still act as commands.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..', '..');
const modules = {
  'tools/checks/frozen.mjs': 'checkReviewed',
  'tools/contract/record.mjs': 'record',
};

describe('importing the frozen-contract modules', () => {
  for (const [rel, name] of Object.entries(modules)) {
    it(`${rel} imports from a process whose argv[1] is no file`, () => {
      const url = new URL(`file://${join(root, rel)}`).href;
      const r = spawnSync(
        'node',
        [
          '--input-type=module',
          '-e',
          `const m = await import(${JSON.stringify(url)}); console.log(typeof m.${name});`,
          'no-such-file-here',
        ],
        { cwd: root, encoding: 'utf8' },
      );
      expect(r.stderr).toBe('');
      expect(r.stdout.trim()).toBe('function');
      expect(r.status).toBe(0);
    });
  }

  it('run as a script, frozen.mjs is still the command', () => {
    const r = spawnSync('node', [join(root, 'tools/checks/frozen.mjs')], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(r.stdout).toMatch(/^frozen ok: \d+ frozen files match the manifest/);
    expect(r.status).toBe(0);
  });
});
