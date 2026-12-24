// `node test/archive-peak.ts <file> <maxUnpackedBytes>`: opens the archive, unpacks every entry
// and prints one line of JSON: how it ended and by how many MB that raised the peak of memory.
// A process of its own, run by `archive.test.ts`, since a peak never falls.
import { readFileSync } from 'node:fs';
import { EntryFault, openArchive } from '../src/archive.ts';
import { Budget, effectiveLimits, ReadStop } from '../src/limits.ts';
import { peakMb } from './damage/peak.ts';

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
