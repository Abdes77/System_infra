// Run as a process of its own by sheets-hostile.test.ts: reads the workbooks of a folder, one at a
// time, and writes what each ended as, how long it took and how much the peak of memory of the
// process grew over all of them.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { peakMb } from '../../../../intake-files/test/damage/peak.ts';
import { readContent } from '../../../src/assistant/files/readers.ts';

const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) throw new Error('run with --expose-gc');

const [dir = ''] = process.argv.slice(2);
const TYPES = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
} as const;

const before = peakMb();
const files: { name: string; end: string; ms: number }[] = [];
for (const name of readdirSync(dir).sort()) {
  const bytes = readFileSync(join(dir, name));
  const type = name.endsWith('.ods') ? TYPES.ods : TYPES.xlsx;
  const start = performance.now();
  const content = await readContent(bytes, type, name);
  const ms = Math.round(performance.now() - start);
  files.push({ name, end: content.kind === 'other' ? content.code : content.kind, ms });
  gc();
}
process.stdout.write(JSON.stringify({ files, grownMb: peakMb() - before }));
