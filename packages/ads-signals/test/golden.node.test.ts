// @vitest-environment node
// The answers of today are those of the golden file, in node and in child processes with other
// languages, other time zones and without the engine's optimising compilers (spec Q41.210).
// `golden.test.ts` compares them under happy-dom.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BLOCKS, COUNT, FUNCTIONS, SEED } from './generate.ts';
import golden from './golden.json';
import { digestsOf } from './golden-run.ts';

const blocks = Array.from({ length: BLOCKS }, (_, block) => block);
const run = fileURLToPath(new URL('golden-run.ts', import.meta.url));

/** What `golden-run.ts` prints in a `node` of its own. */
function inChild(flags: readonly string[], env: Record<string, string>, ...args: string[]) {
  const child = spawnSync(
    process.execPath,
    ['--experimental-strip-types', ...flags, run, ...args],
    { encoding: 'utf8', env: { ...process.env, ...env } },
  );
  return { status: child.status, stdout: child.stdout, stderr: child.stderr };
}

it('the golden file holds the seed, the count and 90 different digests', () => {
  expect(golden).toMatchObject({ seed: SEED, count: COUNT });
  expect(golden.blocks).toHaveLength(BLOCKS);
  for (const block of golden.blocks) {
    expect(Object.keys(block).sort()).toEqual([...FUNCTIONS].sort());
  }
  const digests = golden.blocks.flatMap((block) => Object.values(block));
  expect(digests.filter((digest) => !/^[0-9a-f]{64}$/.test(digest))).toEqual([]);
  expect(new Set(digests).size).toBe(90);
});

it.each(blocks)('node: block %i equals the golden file', (block) => {
  expect(typeof window).toBe('undefined');
  expect(digestsOf(block)).toEqual(golden.blocks[block]);
});

describe.each([
  ['Kiritimati, Swedish', [], { TZ: 'Pacific/Kiritimati', LC_ALL: 'sv_SE.UTF-8' }],
  [
    "St. John's, Turkish, the engine's slow path",
    ['--no-opt', '--no-maglev', '--no-sparkplug'],
    { TZ: 'America/St_Johns', LC_ALL: 'tr_TR.UTF-8' },
  ],
])('a child process: %s', (_, flags, env) => {
  it.each(blocks)('block %i equals the golden file', (block) => {
    const child = inChild(flags, env, '--block', String(block));
    expect(child.status, child.stderr).toBe(0);
    expect(JSON.parse(child.stdout)).toEqual(golden.blocks[block]);
  });
});

it.each([[['--block']], [['--block', '10']], [['--all']], [['--write', 'x']]])(
  'golden-run.ts refuses %j',
  (args) => {
    const child = inChild([], {}, ...args);
    expect(child).toMatchObject({ status: 2, stdout: '' });
    expect(child.stderr).toContain('usage: golden-run.ts');
  },
);
