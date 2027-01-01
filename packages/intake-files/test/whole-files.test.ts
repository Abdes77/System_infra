// @vitest-environment node
// What a file as large as the limits allow costs in time and memory, each read in a process of its
// own. A bound on time is several times what a quiet machine takes, and less than it took there
// before the repair its line names.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { archive, repeatedly } from './make/archive.ts';
import { utf8 } from './make/bytes.ts';

describe('time and memory of', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'timpr-whole-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const tel = `TEL;TYPE=${Array(40).fill('a')},b:1\n`;
  const cards = repeatedly('BEGIN:VCARD\nFN:A\n', tel.repeat(1_000), 520, 'END:VCARD\n');
  const oneCell = repeatedly('a\n', 'x'.repeat(1_000_000), 48);

  it.each<[string, () => Uint8Array, end: string, seconds: number, mb: number]>([
    // 14.8 s and 1,473 MB with a reviver, which is called for each value; now 2.6 s and 470 MB.
    [
      'one long integer beside 4.99 million objects',
      () => utf8(`[{"a":[${'{},'.repeat(4_989_999)}{}],"b":12345678901234567890}]`),
      '1 x 2',
      10,
      800,
    ],
    // All 193 MB of the vCard files would take over 10 s; now the first is refused by its size.
    [
      'a zip of a text of 48 MB in one cell and four vCard files of 48 MB each',
      () => {
        const names = ['a.txt', 'b.vcf', 'c.vcf', 'd.vcf', 'e.vcf'];
        return archive(names.map((name, i) => ({ name, packed: i ? cards : oneCell })));
      },
      'unpacked_too_large',
      5,
      250,
    ],
    // 52 million fields took 5.9 s; now the count of them ends the read at 1.1 s.
    [
      '52 MB of CSV fields behind the header, a quoted one in each piece',
      () => utf8(`sep=,\na\n${`${','.repeat(499)}"a"b\n`.repeat(104_000)}`),
      'too_many_cells',
      5,
      100,
    ],
    // Without the look at the number of fields each piece copies the row so far, for minutes.
    [
      '3 million commas in one row',
      () => utf8(`a,b\n${','.repeat(3_000_000)}`),
      'too_many_columns',
      5,
      100,
    ],
    // 1,023 MB when a row grew by `push`, which keeps room for 16 more cells; now 391 MB.
    [
      'a zip of 39 CSV files of one column',
      () => {
        const packed = repeatedly('a\n', '1\n'.repeat(5_000), 50);
        return archive(Array.from({ length: 39 }, (_, i) => ({ name: `${i}.csv`, packed })));
      },
      'too_many_cells',
      20,
      650,
    ],
    // 517 MB when only the rows made short were filled up with `push`; now 263 MB.
    [
      'a zip of 9 CSV files whose second column gets a value in the last row',
      () => {
        const packed = repeatedly('sep=;\na;\n', '1\n'.repeat(1_000), 249, '1;1\n');
        return archive(Array.from({ length: 9 }, (_, i) => ({ name: `${i}.csv`, packed })));
      },
      Array(9).fill('249001 x 2').join(),
      20,
      390,
    ],
  ])(
    '%s',
    (_what, bytes, end, seconds, mb) => {
      const path = join(dir, 'input');
      writeFileSync(path, bytes());
      const script = fileURLToPath(new URL('./read-peak.ts', import.meta.url));
      const run = spawnSync(process.execPath, [script, path], {
        encoding: 'utf8',
        // A read that would not end fails here and does not hold up the run.
        timeout: 30_000,
      });
      expect(run.signal).toBeNull();
      expect(run.stderr).toBe('');
      const read = JSON.parse(run.stdout) as { end: string; ms: number; raisedMb: number };
      expect(read.end).toBe(end);
      expect(read.ms).toBeLessThan(seconds * 1_000);
      expect(read.raisedMb).toBeLessThan(mb);
    },
    60_000,
  );
});
