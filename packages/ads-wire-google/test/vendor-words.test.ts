// @vitest-environment node
// `src/vendor/words.json` holds the words of Google that `tools/checks/no-crm-code.mjs` refuses in
// source code, and no other: a word that may stand in the code stands there. The check itself says
// which those are, so this test runs it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import words from '../src/vendor/words.json' with { type: 'json' };

const SOURCES = fileURLToPath(new URL('../src/', import.meta.url));
const CHECK = fileURLToPath(new URL('../../../tools/checks/no-crm-code.mjs', import.meta.url));

/** What the check says to a source that holds the text. */
function checked(text: string): { status: number | null; output: string } {
  const root = mkdtempSync(join(tmpdir(), 'vendor-words-'));
  try {
    mkdirSync(join(root, 'packages/a/src'), { recursive: true });
    writeFileSync(join(root, 'packages/a/src/a.ts'), `export const a = ${JSON.stringify(text)};\n`);
    const { status, stdout, stderr } = spawnSync(process.execPath, [CHECK, root], {
      encoding: 'utf8',
    });
    return { status, output: `${stdout}${stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it('holds only words the check refuses', () => {
  expect(checked('Learn More').status).toBe(0);
  expect(Object.keys(words).length).toBeGreaterThan(0);
  for (const word of Object.values(words)) {
    const { status, output } = checked(word);
    expect(status, word).not.toBe(0);
    expect(output, word).toContain('packages/a/src/a.ts:1: the word');
  }
});

it('holds only words that are used', () => {
  const sources = readdirSync(SOURCES, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => readFileSync(join(SOURCES, file), 'utf8'));
  for (const name of Object.keys(words)) {
    expect(sources.filter((source) => source.includes(`words.${name}`)).length, name).toBe(1);
  }
});
