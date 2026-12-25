import { detect } from './detect.ts';
import { Budget, effectiveLimits } from './limits.ts';
import { failure } from './read.ts';
import type { ReadErrorCode } from './result.ts';
import type { SourceBundle } from './table.ts';

/** The kind of a file alone, or the code that ends its read. Internal: the cases ask it. */
export async function kindOf(
  bytes: Uint8Array,
  fileName?: string,
): Promise<SourceBundle['kind'] | ReadErrorCode> {
  try {
    const found = await detect(bytes, fileName, new Budget(effectiveLimits()));
    return typeof found === 'string' ? found : found.kind;
  } catch (error) {
    return failure(error).code;
  }
}
