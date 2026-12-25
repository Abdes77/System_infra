// What is judged against the recorded answers of `test/recorded/<key>/`. The step that builds a request
// adds it here and takes its key out of `open.json`.
import type { WireAnswer, WireRequest, WireResponse } from '@erp/posts';
import type { RequestKey } from './keys.ts';

export interface Recorded {
  /** The request of `request.json`. */
  build(): WireRequest;
  /** The reader. A request without one of its own reads with `errorOf(r, sent)`: no error is `value: null`. */
  read(r: WireResponse): WireAnswer<unknown>;
  /** Paths such as `accounts.0.name`: without any one of them `answer.json` proves nothing. */
  needs: readonly string[];
  /** What the body `{}` is read as, where it is an answer. It counts by being there, also as null. */
  emptyIs?: unknown;
  /** Only the empty object is the good answer (`remove`): an object with members is `unclear`. */
  emptyOnly?: true;
}

export const REQUESTS: Partial<Record<RequestKey, Recorded>> = {};
