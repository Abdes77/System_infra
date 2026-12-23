// @vitest-environment node
// What a hostile vCard, JSON or zip file costs in memory, each read in a process of its own.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zipped } from './make/archive.ts';
import { lines } from './make/bytes.ts';
import { parts } from './make/workbook.ts';

describe('memory of reading text', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'timpr-text-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function peakOf(text: string | Uint8Array) {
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

  // 155 MB when the path was put before the names of all sheets at once, 13 MB now.
  it('holds a long path in a zip once, however many sheets the workbook has', () => {
    const sheets = Array.from({ length: 1_900 }, (_, i) => ({ name: `s${i}`, rows: '' }));
    const book = zipped(parts({ sheets }));
    const { end, raisedMb } = peakOf(zipped([[`${'p'.repeat(65_000)}.xlsx`, book]]));
    expect(end).toBe('empty');
    expect(raisedMb).toBeLessThan(80);
  }, 30_000);

  // 74 MB when the entries were listed first, 50 MB now, nearly all of it for `JSON.parse`. A row may
  // have no more keys than these: the scan refuses 200,001 different ones before they are parsed (G9).
  it.each([
    ['a row', (keys: string) => `[{${keys}}]`, 200_000],
    ['an object in a row', (keys: string) => `[{"a":{${keys}}}]`, 199_999],
  ])(
    'refuses 200,000 keys of %s before it lists them with their values',
    (_what, of, count) => {
      const keys = Array.from({ length: count }, (_, i) => `"k${i}":1`).join();
      const { end, raisedMb } = peakOf(of(keys));
      expect(end).toBe('too_many_columns');
      expect(raisedMb).toBeLessThan(62);
    },
    30_000,
  );

  // `JSON.parse` alone held 727 MB for 3.9 million different keys in 50 MB.
  it('refuses millions of different keys before they are parsed', () => {
    const keys = Array.from({ length: 1_000_000 }, (_, i) => `"k${i}":1`).join();
    const { end, raisedMb } = peakOf(`[{"a":{"b":{${keys}}}}]`);
    expect(end).toBe('too_many_cells');
    expect(raisedMb).toBeLessThan(60);
  }, 30_000);
});
