// How drawing a page says no (docs/DECISIONS.md, TIMPU1S09): design 10.1 gives `drawPage` no result
// with a code.
import type { DocErrorCode } from '../types.ts';

/** There is no picture; the message is the code and nothing of the document. */
export class DocReadError extends Error {
  readonly code: DocErrorCode;
  constructor(code: DocErrorCode) {
    super(code);
    this.name = 'DocReadError';
    this.code = code;
  }
}

/** What the reading process says in `detail` when the document has no such page: the caller's
 * mistake, not the document's. */
export const NO_SUCH_PAGE = 'no such page';
