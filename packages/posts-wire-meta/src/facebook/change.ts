// Changing the text of what stands on the Page and taking it back: `fb.edit` and `fb.remove` of
// docs/research/posting-meta.md. Both are answered by `errorOf(r, sent)`: only `success` proves that it was
// carried out, and on a removal neither a missing right nor "not found" counts as gone.
import type { WireAccount, WireRequest } from '@erp/posts';
import { objectAccount } from '../account-of.ts';
import { objectIdOf } from '../read.ts';
import { del, post } from '../request.ts';

/** The id of a post (`<number>_<number>`) or of a Reel; never the Page itself. */
function idOfPost(account: WireAccount, externalId: string): string {
  const id = objectIdOf(externalId);
  if (id === null) throw new TypeError('the id of a post must be one or two numbers');
  if (id === account.externalId || id === account.parentExternalId) {
    throw new TypeError('the id of the account is no post');
  }
  return id;
}

/** The text of a Reel is its `description`; no page of Meta shows that it can be changed. */
export function edit(account: WireAccount, externalId: string, text: string): WireRequest {
  const id = idOfPost(account, externalId);
  const body = id.includes('_') ? { message: text } : { description: text };
  return post(`/${id}`, body, { account: objectAccount(account, id, true) });
}

export function remove(account: WireAccount, externalId: string): WireRequest {
  const id = idOfPost(account, externalId);
  return del(`/${id}`, objectAccount(account, id, true));
}
