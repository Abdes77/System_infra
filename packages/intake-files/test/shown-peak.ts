// `node test/shown-peak.ts <file> [keep]`: what `readShownSheets` makes of a file, how many
// milliseconds it took, the longest time it did not give way and by how many MB it raised the peak
// of memory. A process of its own, run by `attack/shown.test.ts`, since a peak never falls.
import { readFileSync } from 'node:fs';
import { readShownSheets } from '../src/index.ts';
import { peakMb } from './damage/peak.ts';

const [path = '', keep] = process.argv.slice(2);
const bytes = new Uint8Array(readFileSync(path));
let last = performance.now();
let longest = 0;
const beat = () => {
  const now = performance.now();
  longest = Math.max(longest, now - last);
  last = now;
  timer = setImmediate(beat);
};
let timer = setImmediate(beat);
const before = peakMb();
const start = performance.now();
const result = await readShownSheets({
  bytes,
  ...(keep && { keep: { rows: 500, tables: 20 } }),
});
const ms = Math.round(performance.now() - start);
clearImmediate(timer);
const end = result.ok
  ? `${result.tables.map((t) => `${t.rows.length}/${t.count}${t.isCounted ? '' : '+'}`).join()} more=${result.more} unread=${result.unread}`
  : `${result.code} (${result.detail})`;
console.log(
  JSON.stringify({ end, ms, gapMs: Math.round(longest), raisedMb: Math.round(peakMb() - before) }),
);
