import { EntryFault } from './archive.ts';
import { Budget, effectiveLimits, ReadStop } from './limits.ts';
import type { ReadLimits, ReadResult } from './result.ts';

/**
 * Reads a file into tables of text cells. Never throws for bad input: every failure is a
 * `ReadErrorCode`. No format has a reader before TIMPRS03b, so every input within `maxBytes` is
 * `unknown_format`.
 */
export async function readSource(input: {
  bytes: Uint8Array;
  fileName?: string;
  limits?: Partial<ReadLimits>;
}): Promise<ReadResult> {
  try {
    const budget = new Budget(effectiveLimits(input.limits));
    budget.checkFile(input.bytes.length);
    return { ok: false, code: 'unknown_format' };
  } catch (error) {
    return failure(error);
  }
}

/** Whatever else a reader or a package throws means that the file is not what it seemed. */
function failure(error: unknown): ReadResult {
  if (error instanceof ReadStop)
    return { ok: false, code: error.code, ...(error.detail && { detail: error.detail }) };
  return { ok: false, code: error instanceof EntryFault ? error.code : 'corrupt' };
}
