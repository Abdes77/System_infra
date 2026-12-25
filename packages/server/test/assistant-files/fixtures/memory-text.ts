// Run as a process of its own by readers.test.ts: reads the whole set of hostile texts and tables
// and writes how much the resident memory of the process grew.
import { readContent } from '../../../src/assistant/files/readers.ts';
import { hostileDocuments } from '../hostile.ts';

const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) throw new Error('run with --expose-gc');

const before = process.memoryUsage().rss;
let count = 0;
for (const { bytes, contentType, complete } of hostileDocuments()) {
  await readContent(bytes, contentType, 'file', { complete });
  // Garbage of the files before is collected: what is measured is what reading a file takes and
  // keeps, not how long V8 lets dead strings lie on a machine with much memory.
  gc();
  count++;
}
const peak = process.resourceUsage().maxRSS * 1024;
process.stdout.write(JSON.stringify({ count, grown: peak - before }));
