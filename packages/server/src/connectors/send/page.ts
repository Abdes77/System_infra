// Meta's Page calls (autobuild/SPEC.md Q58.101): some operations are only allowed with the token of
// the Page itself. It is read with the credential of the call for the one Page the caller has
// checked, used for this one request, and kept nowhere: it lives in the local values of
// `sendAsPage`, and no answer, error, log line or row holds it. No other request may ask for it
// (`page-tokens.ts`).
//
// The request itself leaves only after the token was read. So whatever goes wrong before that is
// `not_sent`: a caller may try again without fear that Meta did it twice.
import { LATER_MS, type NotSent, notSent, type Outcome, type SendRequest } from './outcome.ts';
import { checkVendor, noteRate } from './pacing.ts';
import { type Call, cleaned, exchange, limitsOf } from './send.ts';
import type { TokenSource } from './token.ts';

/** The answer holds one token and one id. */
const MAX_ANSWER_BYTES = 65_536;

export const isPageId = (id: unknown): id is string => typeof id === 'string' && /^\d+$/.test(id);

/** https://developers.facebook.com/docs/graph-api/reference/page, field `access_token`. */
const tokenRead = (pageId: string): SendRequest => ({
  method: 'GET',
  url: `https://graph.facebook.com/v27.0/${pageId}?fields=access_token&appsecret_proof={{secret:appSecretProof}}`,
  headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
  secrets: ['oauthAccessToken', 'appSecretProof'],
  maxResponseBytes: MAX_ANSWER_BYTES,
});

export interface PageCall extends Call {
  /**
   * Told when an answer of Meta to the read is the reason for `no_account` or `sign_in_again`: its
   * status, and Meta's code and subcode, null when there are none. Never a text of Meta. One that
   * throws changes nothing.
   */
  pageRefused?(status: number, code: number | null, subcode: number | null): void | Promise<void>;
}

/**
 * Sends a checked request at Meta with the token of the Page, which `source` must be able to read.
 * The read is an attempt of its own: it takes a slot, and both hooks of the call hear of it, with
 * the purpose `page_token`.
 *
 * Whose Page it is, is the caller's to check. That `pageId` is the id of one is checked here as
 * well: the address of the read is made from it, and no `checkRequest` of a caller sees that one.
 */
export async function sendAsPage(
  call: PageCall,
  source: TokenSource,
  pageId: string,
): Promise<Outcome> {
  checkVendor(call.vendor);
  if (call.vendor !== 'meta') throw new TypeError(`${call.name.text} request: only Meta has Pages`);
  if (!isPageId(pageId)) throw new TypeError(`${call.name.text} request: no id of a Page`);
  const faked = call.fake?.() ?? null;
  if (faked !== null) return faked;
  // The read has a body policy of its own, so the call's would be looked at only after it.
  limitsOf(call);
  const read = await exchange(
    { ...call, request: tokenRead(pageId), cost: 1, object: null, bodyPolicy: {} },
    source,
    'page_token',
  );
  const token = await pageToken(read.answer, pageId, call);
  if (typeof token !== 'string') return token;
  // The values of the first request count as values of the second: none may stand in its answer.
  const page = { value: token, madeFrom: [...read.seen], since: read.since };
  return cleaned(await exchange(call, { first: async () => page, after: async () => null }));
}

// Meta's codes, from the table "Error codes" of docs/research/advertising-wire-meta.md.
const DEAD: ReadonlySet<number> = new Set([102, 104, 190, 457, 459, 483]);
/** Beside 190: the person has no role on the Page. A new sign-in does not change that. */
const NO_ROLE = 492;
const isRate = (code: number): boolean =>
  [4, 17, 32, 341, 613, 3979].includes(code) || (code >= 80_000 && code <= 80_014);
const PASSES: ReadonlySet<number> = new Set([1, 2, 3902, 6001]);

const later = (): NotSent => notSent('paced', LATER_MS);

/** The token of the Page, or why there is none. */
async function pageToken(
  answer: Outcome,
  pageId: string,
  call: PageCall,
): Promise<string | NotSent> {
  if (answer.kind === 'not_sent') return answer;
  // Only the read may have arrived, and it changes nothing.
  if (answer.kind === 'lost') return later();
  const { status, body } = answer.response;
  if (status === 429 || status >= 500) return later();
  const json = objectIn(body);
  const error = json?.error;
  const said = (typeof error === 'object' ? error : null) as Record<string, unknown> | null;
  const code = numberOf(said?.code);
  const subcode = numberOf(said?.error_subcode);
  const refused = async (reason: 'no_account' | 'sign_in_again'): Promise<NotSent> => {
    try {
      await call.pageRefused?.(status, code, subcode);
    } catch {
      console.error(`${call.name.log}.page_refusal_note_failed`, { platform: call.vendor });
    }
    return notSent(reason);
  };
  if (code !== null) {
    if (isRate(code)) {
      const { vendor, paceKey: key, name } = call;
      await noteRate({ vendor, key, retryAfterMs: null, log: name.log });
      return later();
    }
    if (code === 190 && subcode === NO_ROLE) return refused('no_account');
    if (DEAD.has(code)) return refused('sign_in_again');
    if (said?.is_transient === true || PASSES.has(code)) return later();
    return refused(status === 401 ? 'sign_in_again' : 'no_account');
  }
  if (status === 401) return refused('sign_in_again');
  if (status < 200 || status > 299 || json === null || error !== undefined) return later();
  const { id, access_token: token } = json;
  if (id !== undefined && id !== pageId) return later();
  // Meta leaves the field out for somebody without a role on the Page.
  if (token === undefined || token === null || token === '') return refused('no_account');
  return typeof token === 'string' && /^[\x21-\x7e]+$/.test(token) ? token : later();
}

const numberOf = (value: unknown): number | null => (typeof value === 'number' ? value : null);

function objectIn(body: Uint8Array): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(body).toString('utf8'));
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
