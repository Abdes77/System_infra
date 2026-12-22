import type { ReadLimits, ReadResult } from './result.ts';

/**
 * Reads a file into tables of text cells. Never throws for bad input: every failure is a
 * `ReadErrorCode`. No format has a reader before TIMPRS03b, so every input is `unknown_format`.
 */
export async function readSource(input: {
  bytes: Uint8Array;
  fileName?: string;
  limits?: Partial<ReadLimits>;
}): Promise<ReadResult> {
  void input;
  return { ok: false, code: 'unknown_format' };
}
