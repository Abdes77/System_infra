import { readFileSync } from 'node:fs';

/**
 * The most memory this process has held, in MB. On Linux from `/proc`: `maxRSS` of
 * `process.resourceUsage()` begins there at the memory of the program that started this one, which
 * for a child of vitest is hundreds of MB.
 */
export function peakMb(): number {
  if (process.platform !== 'linux') return process.resourceUsage().maxRSS / 1024;
  const kb = /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync('/proc/self/status', 'utf8'))?.[1];
  if (!kb) throw new Error('no peak in /proc/self/status');
  return Number(kb) / 1024;
}
