// Taking a post back from Instagram: `ig.remove` of docs/research/posting-meta.md. The text of a post
// cannot be changed there.
import type { WireAccount, WireError, WireRequest, WireResponse } from '@erp/posts';
import { objectAccount } from '../account-of.ts';
import { errorOf, failed } from '../errors.ts';
import { readJson } from '../json.ts';
import { at, idOf } from '../read.ts';
import { del } from '../request.ts';

/** The id of a medium or comment; never the account or its Page. */
export function idIn(account: WireAccount, value: string): string {
  const id = idOf(value);
  if (id === null) throw new TypeError('the id must be 1 to 20 digits');
  if (id === account.externalId || id === account.parentExternalId) {
    throw new TypeError('the id of the account is no medium and no comment');
  }
  return id;
}

export function remove(account: WireAccount, externalId: string): WireRequest {
  const id = idIn(account, externalId);
  return del(`/${id}`, objectAccount(account, id, false));
}

/**
 * `errorOf`, and besides: a removal that names another post in `deleted_id` than the one asked for is
 * `unclear`, for ours may still stand there. Without `deleted_id` its `success` is enough: the page says
 * that only `success` is always there.
 */
export function errorOfInstagram(r: WireResponse, sent?: WireRequest): WireError | null {
  const found = errorOf(r, sent);
  if (found !== null || sent?.method !== 'DELETE') return found;
  const deleted = at(readJson(r.body), 'deleted_id');
  if (deleted === undefined) return null;
  const asked = /^[^?]*\/(\d+)(?:\?|$)/.exec(String(sent.url))?.[1];
  return asked !== undefined && idOf(deleted) === asked ? null : failed('unclear', 'unknown').error;
}
