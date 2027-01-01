// Reads several documents, one after another, in one reading process (a new one after it was
// ended), so that thirty cases cost one start.
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { openReader } from '../src/process/parent.ts';
import type { ReadInput } from '../src/process/protocol.ts';
import type { DocResult, ReaderRunner } from '../src/types.ts';
import { nodeRunner } from './node-runner.ts';

/** One call for each input; the results in the same order. */
export async function readMany(
  inputs: ReadInput[],
  options: { limits?: Partial<DocLimits>; runner?: ReaderRunner; signal?: AbortSignal } = {},
): Promise<DocResult[]> {
  const reader = openReader(options.runner ?? nodeRunner(), { ...DOC_LIMITS, ...options.limits });
  try {
    const results: DocResult[] = [];
    for (const input of inputs) {
      results.push(await reader.run({ task: 'read', input }, options.signal));
    }
    return results;
  } finally {
    await reader.close();
  }
}
