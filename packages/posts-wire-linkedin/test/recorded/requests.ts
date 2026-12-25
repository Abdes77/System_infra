// What is judged against the recorded answers of `test/recorded/<key>/`. The step that builds a request
// adds it here and takes its key out of `open.json`.
import type { WireAnswer, WireRequest, WireResponse } from '@erp/posts';
import type { RequestKey } from './keys.ts';

export interface Recorded {
  /** The request of `request.json`; null for a notice, which LinkedIn sends to us. */
  build(): WireRequest | null;
  /** The reader. A request without one of its own reads with `errorOf(r, sent)`: no error is `value: null`. */
  read(r: WireResponse): WireAnswer<unknown>;
  /**
   * Paths such as `body.elements.0.id` or `headers.x-restli-id`: without any one of them `answer.json`
   * proves nothing. Empty for the keys of `STATUS_ONLY` and for no other.
   */
  needs: readonly string[];
}

export const REQUESTS: Partial<Record<RequestKey, Recorded>> = {};
