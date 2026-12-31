// `node test/read-peak.ts <file> [<limits as JSON>]`: reads the file and prints one line of JSON: how
// it ended, the size of each table, how many milliseconds it took and by how many MB that raised the
// peak of memory. A process of its own, run by the tests, since a peak never falls.
import { readFileSync } from 'node:fs';
import { readSource } from '../src/index.ts';
import { peakMb } from './damage/peak.ts';

const [path = '', limits = '{}'] = process.argv.slice(2);
const bytes = new Uint8Array(readFileSync(path));
const before = peakMb();
const start = performance.now();
const result = await readSource({ bytes, limits: JSON.parse(limits) });
const ms = Math.round(performance.now() - start);
const end = result.ok
  ? result.bundle.tables.map(({ rows, columns }) => `${rows.length} x ${columns.length}`).join()
  : result.code;
console.log(JSON.stringify({ end, ms, raisedMb: Math.round(peakMb() - before) }));
