// `@erp/intake-docs/process`: the runner for production. What it starts, and what holds the process
// and what does not, is told in host.ts.
import type { ReaderRunner } from '../types.ts';
import { childRunner } from './host.ts';

/**
 * Starts the reading process as a child process of Node, on Linux only. `start` throws for another
 * entry than the package's own, for a `maxMemory` that is no whole number above 0, and when there
 * is no process to be had.
 */
export function processRunner(): ReaderRunner {
  return childRunner();
}
