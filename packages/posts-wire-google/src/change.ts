// Other words for a post that stands there, and taking it back (docs/research/posting-google.md, `### edit`,
// `### remove`). Both are answered by `errorOf(r, sent)`. Only the text is changed: that is our choice, for
// no page of Google says which other members of a post can be.
import type { WireAccount, WireRequest } from '@erp/posts';
import { POSTS_HOST } from './constants.ts';
import { postPath } from './look.ts';
import { del, patch } from './request.ts';

/** Google may examine a changed post again, so look after a change. An empty `text` is one. */
export function edit(account: WireAccount, externalId: string, text: string): WireRequest {
  // A member left out of the body while the mask names it may empty the post.
  if (typeof text !== 'string') throw new TypeError('the new words of a post must be a text');
  return patch(
    POSTS_HOST,
    postPath(account, externalId),
    { updateMask: 'summary' },
    { summary: text },
  );
}

/**
 * Careful with a 404 (`not_found`): it says that the post is gone, but Google may also give it when the
 * place is no longer reachable, and then the post still stands there. Before a post is booked as removed, a
 * look by the list of its place must answer `candidates` on every page, and none may be this post.
 */
export const remove = (account: WireAccount, externalId: string): WireRequest =>
  del(POSTS_HOST, postPath(account, externalId));
