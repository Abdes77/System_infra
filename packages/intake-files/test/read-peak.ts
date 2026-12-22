// `node test/read-peak.ts <file>`: reads the file and prints one line of JSON: how it ended, the size
// of each table, and by how many MB that raised the peak of memory. A process of its own, run by
// `xlsx.test.ts`, since a peak never falls.
import { readFileSync } from 'node:fs';
import { readSource } from '../src/index.ts';

/** Linux counts the first for this program alone, the second also for the one that started it. */
function peakMb(): number {
  if (process.platform !== 'linux') return process.resourceUsage().maxRSS / 1024;
  const kb = /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync('/proc/self/status', 'utf8'))?.[1];
  if (!kb) throw new Error('no peak in /proc/self/status');
  return Number(kb) / 1024;
}

const bytes = new Uint8Array(readFileSync(process.argv[2] ?? ''));
const before = peakMb();
const result = await readSource({ bytes });
const end = result.ok
  ? result.bundle.tables.map(({ rows, columns }) => `${rows.length} x ${columns.length}`).join()
  : result.code;
console.log(JSON.stringify({ end, raisedMb: Math.round(peakMb() - before) }));
