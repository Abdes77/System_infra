import type { ReadErrorCode } from './result.ts';
import type { SourceBundle } from './table.ts';

/**
 * The kind of a file from its bytes, or the error code that ends the read. The name is a hint
 * between text formats only. Internal: not exported by the package. No format is recognised
 * before TIMPRS03b, so every input is `unknown_format`.
 */
export async function kindOf(
  _bytes: Uint8Array,
  _fileName?: string,
): Promise<SourceBundle['kind'] | ReadErrorCode> {
  return 'unknown_format';
}
