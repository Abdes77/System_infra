// The hidden ("page-backed") Instagram account of a Page, and an ad that names it (Q41.1544).
// Nothing calls these: the live check first asks whether Meta wants such an account (Q41.1550, 6).
import { adRequest } from './ad.ts';
import { isObject, readId, readPage } from './answers.ts';
import { parseCreated } from './create.ts';
import { readAnswer } from './errors.ts';
import { digits, getRequest, postRequest } from './request.ts';
import type { CreateAdInput, WireOperation } from './wire.ts';

const accountsOf = (pageId: string): string => `/${digits(pageId)}/page_backed_instagram_accounts`;

/**
 * The id of the one account, or null. Meta shows "an empty response" for none; a list and a bare
 * object are both read, anything else is no answer.
 */
function idIn(json: unknown): string | null {
  if (!isObject(json)) throw new Error('it is no object');
  if (Object.keys(json).length === 0) return null;
  if (!Object.hasOwn(json, 'data')) return readId(json, 'id');
  const { items, nextCursor } = readPage(json, null);
  if (items.length > 1 || nextCursor !== null) throw new Error('a Page has one account at most');
  return items.length === 0 ? null : readId(items[0], 'id');
}

const readPageInstagram: WireOperation<{ pageId: string }, { id: string | null }> = {
  effect: 'read',
  build: (_ctx, { pageId }) => getRequest(accountsOf(pageId), { fields: 'id' }),
  parse: (_ctx, _input, response) => readAnswer(response, (json) => ({ id: idIn(json) })),
};

/** Meta answers with the account that exists, so a repeat makes no second one. */
const createPageInstagram: WireOperation<{ pageId: string }, { id: string }> = {
  effect: 'change',
  build: (_ctx, { pageId }) => postRequest(accountsOf(pageId), {}, {}),
  parse: parseCreated,
};

const createAdOnInstagram: WireOperation<
  CreateAdInput & { instagramUserId: string },
  { id: string }
> = {
  effect: 'change',
  build: (ctx, input) =>
    adRequest(ctx, input, { instagram_user_id: digits(input.instagramUserId) }),
  parse: parseCreated,
};

export const metaInstagram = { readPageInstagram, createPageInstagram, createAdOnInstagram };
