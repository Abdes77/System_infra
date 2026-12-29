// Run as a process of its own by pictures.test.ts: cuts the whole hostile set and writes how much
// the resident memory of the process grew.
import { readFileSync } from 'node:fs';
import { cutPicture } from '../../../src/assistant/files/pictures.ts';
import { hostilePictures } from '../hostile.ts';

/**
 * The most resident memory this program has had. Not `resourceUsage().maxRSS`: Linux carries that
 * one over from the process that started it, so under a large Vitest worker it named the worker's
 * memory, not ours.
 */
function peakRss(): number {
  if (process.platform !== 'linux') return process.resourceUsage().maxRSS * 1024;
  const kb = /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync('/proc/self/status', 'utf8'))?.[1];
  if (!kb) throw new Error('no VmHWM in /proc/self/status');
  return Number(kb) * 1024;
}

const before = process.memoryUsage().rss;
let count = 0;
for (const { bytes } of hostilePictures()) {
  cutPicture(bytes);
  count++;
}
process.stdout.write(JSON.stringify({ count, grown: peakRss() - before }));
