// What an open page is, as far as it decides how an operation runs on it (design part 60, 4.3): the
// one place that reads it. It is read at the open page, never at `AppRuntime`, from the two things
// above it that only the app's own code sets; no block, page or configuration can say it of itself.
import type { BlockRuntime } from '@erp/blocks';
import type { RuntimeShared } from './context.tsx';

export interface PageFacts {
  /** A page this platform ships, as it ships it: not one a company made or changed. */
  readonly ours: boolean;
  /** The key `blocks.general` is there for this page. */
  readonly general: boolean;
}

/** Outside an open page: nothing is ours. */
export const NO_PAGE: PageFacts = Object.freeze({ ours: false, general: false });

/** `rt` and `blocks` are the `RuntimeCtx` and the block runtime of that open page. */
export function pageOf(rt: RuntimeShared, blocks: Pick<BlockRuntime, 'features'>): PageFacts {
  return {
    // TBLK4 declares the member, with the trees that set it.
    ours: (rt as RuntimeShared & { readonly ours?: unknown }).ours === true,
    general: blocks.features.includes('blocks.general'),
  };
}
