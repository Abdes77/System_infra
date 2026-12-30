// A new text for a post, and taking it back (docs/research/posting-linkedin.md, `edit`, `remove`). Neither
// has a reader: `errorOf(r, sent)` answers both, and only a 204 is a success.
import type { PostWire } from '@erp/posts';
import { toLittle } from './little.ts';
import { postPath } from './look.ts';
import { del, patch } from './request.ts';

/**
 * **Only a post that a look called `published` is changed.** Of one that failed LinkedIn says "An edit is
 * required in order to re-attempt publishing": a change could bring up a post that was given up and has been
 * sent anew.
 *
 * The address names no account, and the token of a person who administers several pages lets the change
 * through for each of them. So the id comes from a target of this very account; one that a person typed is
 * looked at first, for that look compares the author.
 *
 * After an `unclear` answer a look by the id settles nothing, for `published` says that the post stands and
 * not with which text. The caller either reads the text in the list (`LookPost.text` of the entry with this
 * id, by a look with `externalId` null and the post's `sentAt`), or sends the newest whole text again: never
 * an older one, and one change after the other for each post. That makes no second post. The address names
 * the post, LinkedIn changes "only specific portions of an existing entity", and `$set` writes the whole
 * `commentary`.
 */
export const edit: NonNullable<PostWire['edit']> = (account, externalId, text) => {
  if (typeof text !== 'string' || text === '') throw new TypeError('a changed text is not empty');
  const body = { patch: { $set: { commentary: toLittle(text) } } };
  return patch(postPath(externalId), body, account.externalId);
};

/**
 * A second removal is answered by 204 again, so "it is gone" and "I removed it" look alike. Whose post it is
 * the address does not say either: an id that a person typed is removed only after a look called it `published`.
 */
export const remove: NonNullable<PostWire['remove']> = (account, externalId) =>
  del(postPath(externalId), account.externalId);
