// @vitest-environment node
// What a hostile vCard or JSON file costs in memory, each read in a process of its own.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lines } from './make/bytes.ts';

describe('memory of reading text', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'timpr-text-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function peakOf(text: string) {
    const path = join(dir, 'input');
    writeFileSync(path, text);
    const script = fileURLToPath(new URL('./read-peak.ts', import.meta.url));
    const run = spawnSync('node', [script, path], { encoding: 'utf8' });
    expect(run.stderr).toBe('');
    return JSON.parse(run.stdout) as { end: string; raisedMb: number };
  }

  // 625 MB when every escape was replaced though the cell is cut, 20 MB now.
  it('unescapes no more of a vCard value than its cell can hold', () => {
    const note = `NOTE:${'\\n'.repeat(5_000_000)}`;
    const { end, raisedMb } = peakOf(lines('BEGIN:VCARD', 'FN:A', note, 'END:VCARD'));
    expect(end).toBe('1 x 23');
    expect(raisedMb).toBeLessThan(200);
  }, 30_000);

  // 284 MB when the entries were listed first, 147 MB now, nearly all of it for `JSON.parse`.
  it.each([
    ['a row', (keys: string) => `[{${keys}}]`],
    ['an object in a row', (keys: string) => `[{"a":{${keys}}}]`],
  ])(
    'refuses a million keys of %s before it lists them with their values',
    (_what, of) => {
      const keys = Array.from({ length: 1_000_000 }, (_, i) => `"k${i}":1`).join();
      const { end, raisedMb } = peakOf(of(keys));
      expect(end).toBe('too_many_columns');
      expect(raisedMb).toBeLessThan(215);
    },
    30_000,
  );
});
