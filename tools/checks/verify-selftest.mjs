// Proves the gate: plants one violation per step of `pnpm verify`, expects it to fail at that
// step, removes the file, and finally expects a clean `pnpm verify` to pass.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const cases = [
  {
    step: 'pnpm typecheck',
    file: 'packages/db/src/zz-selftest-typecheck.ts',
    content: "export const selftest: number = 'not a number';\n",
  },
  {
    step: 'pnpm lint',
    file: 'packages/db/src/zz-selftest-lint.ts',
    content: 'debugger;\n',
  },
  {
    step: 'pnpm check',
    file: 'packages/zz-selftest/note.txt',
    content: 'an unexpected package folder\n',
  },
  {
    step: 'pnpm test',
    file: 'tools/test/zz-selftest.test.ts',
    content:
      "import { expect, it } from 'vitest';\n\nit('fails on purpose', () => {\n  expect(1).toBe(2);\n});\n",
  },
];

function verify() {
  const r = spawnSync('pnpm', ['verify'], { cwd: root, encoding: 'utf8' });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
}

function plant(c) {
  const path = join(root, c.file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, c.content);
}

function remove(c) {
  const path = join(root, c.file);
  rmSync(path, { force: true });
  if (c.file.startsWith('packages/zz-selftest/'))
    rmSync(dirname(path), { recursive: true, force: true });
}

const failures = [];
const cleanup = () => {
  for (const c of cases) remove(c);
};
process.on('SIGINT', () => {
  cleanup();
  process.exit(130);
});

try {
  for (const c of cases) {
    plant(c);
    const { status, output } = verify();
    remove(c);
    if (status === 0) failures.push(`${c.step}: verify passed with a planted violation`);
    else if (!output.includes(`verify: FAILED at "${c.step}"`)) {
      failures.push(`${c.step}: verify failed, but not at this step`);
    } else console.log(`selftest: verify fails at "${c.step}" as expected`);
  }
} finally {
  cleanup();
}

const clean = verify();
if (clean.status !== 0) {
  failures.push('clean tree: verify failed');
  console.error(clean.output);
} else console.log('selftest: verify passes on the clean tree');

if (failures.length > 0) {
  console.error(`verify selftest failed:\n${failures.map((f) => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log('verify selftest ok');
