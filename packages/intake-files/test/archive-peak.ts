// `node test/archive-peak.ts <file> <maxUnpackedBytes>`: opens the archive, unpacks every entry
// and prints one line of JSON: how it ended and by how many MB that raised the peak of memory.
// A process of its own, run by `archive.test.ts`, since a peak never falls.
import { readFileSync } from 'node:fs';
import { EntryFault, openArchive } from '../src/archive.ts';
import { Budget, effectiveLimits, ReadStop } from '../src/limits.ts';

/** Linux counts the first for this program alone, the second also for the one that started it. */
function peakMb(): number {
  if (process.platform !== 'linux') return process.resourceUsage().maxRSS / 1024;
  const kb = /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync('/proc/self/status', 'utf8'))?.[1];
  if (!kb) throw new Error('no peak in /proc/self/status');
  return Number(kb) / 1024;
}

const [path = '', most] = process.argv.slice(2);
const bytes = new Uint8Array(readFileSync(path));
const budget = new Budget(effectiveLimits({ maxUnpackedBytes: Number(most) }));
const before = peakMb();
let end = 'read';
try {
  const { entries, unpack } = await openArchive(bytes, budget);
  for (const entry of entries) await unpack(entry);
} catch (error) {
  if (!(error instanceof ReadStop || error instanceof EntryFault)) throw error;
  end = error.code;
}
const taken = budget.limits.maxUnpackedBytes - budget.left.bytes;
console.log(JSON.stringify({ end, taken, raisedMb: Math.round(peakMb() - before) }));
