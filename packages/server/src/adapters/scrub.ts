// Text that may reach a log or an error report loses what must not be kept there (F-12):
// email addresses, 64-character hex tokens, the credentials of a URL, payment keys, the platform's
// own API credentials, phone numbers, `bearer`/`basic`/`token` credentials, `key=value` credentials
// and long opaque keys.
// Each pattern starts only where a run of its characters starts (the look-behinds), so a long
// text without a match is scanned once and not once per position: the scrubbing of an error
// message that holds a request's input stays linear in its length. The URL-credential pattern is
// the one of @erp/db (packages/db/src/url-scrub.ts), shared with the database error scrubbing.
import { URL_CREDENTIALS } from '@erp/db';

const EMAIL =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const TOKEN = /(?<![0-9A-Fa-f])[0-9A-Fa-f]{64}(?![0-9A-Fa-f])/g;
// Payment keys; a `whsec_` signing secret whole (standard base64, so it holds `+`, `/` and ends in
// `=`); and the credentials of `/api/v1` (`erpk1_…`, `erps1_…`) whole: a secret with many `-` and
// `_` has no part long enough for LONG_OPAQUE. The last two have no `\b` before them, since a letter
// or digit may touch them (`%20erpk1_…` in a URL, `\nwhsec_…` in a JSON text).
const SECRET =
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9_]+|whsec_[A-Za-z0-9_+/]+={0,2}|erp[A-Za-z]\d_[A-Za-z0-9_-]+/g;
// The patterns below are the owner's own (customer-support, observability/src/scrub.ts). Each
// starts only where a run of its characters starts, and every repetition that is not bounded
// consumes what it matches, so none of them is retried at every position of a long run.
// North American numbers in their usual spellings (also a bare run of 10 or 11 digits), and any
// international "+" number. All quantifiers are bounded.
const NANP_PHONE = /(?<![\w-])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?![\w-])/g;
const INTL_PHONE = /(?<![\w-])\+\d[\d\s.-]{7,17}\d(?![\w-])/g;
const BEARER = /\b(bearer|basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
// A value that an earlier pattern already turned into a marker (`token=[token]`) keeps it, so the
// older markers come out as before.
const KEY_VALUE =
  /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|token|secret|password|passwd|signature)(["']?\s*[:=]\s*["']?)(?!\[(?:email|token|secret|credentials|phone)\](?![^\s"'&,;]))[^\s"'&,;]+/gi;
const LONG_OPAQUE = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{24,}/g;
const KEY_PART_LENGTH = 16;
const HEX_ID_LENGTH = 32;
const HEX_ID = /^[0-9A-Fa-f]{32}$/;
const LETTERS = /^[A-Za-z]*$/;

/** A name made of letters and a 32-character hex id, such as `job.t01a2...` (a tenant or job id). */
function isNamedHexId(part: string): boolean {
  const cut = part.length - HEX_ID_LENGTH;
  return cut >= 0 && HEX_ID.test(part.slice(cut)) && LETTERS.test(part.slice(0, cut));
}

/**
 * A long run of letters, digits, `_` and `-` is a key only when one of its parts (split on `_`
 * and `-`) has at least 16 characters with a digit and a letter outside a-f. UUIDs, hex strings
 * (event ids, pnpm store paths), words joined by hyphens, hashed chunk names and letters followed
 * by a 32-character hex id (the names of jobs and queues) stay readable. Linear in the run.
 */
function looksLikeSecret(run: string): boolean {
  return run
    .split(/[_-]/)
    .some(
      (part) =>
        part.length >= KEY_PART_LENGTH &&
        /\d/.test(part) &&
        /[G-Zg-z]/.test(part) &&
        !isNamedHexId(part),
    );
}

/** `text` with addresses, tokens, credentials, payment keys, phone numbers and keys replaced by markers. */
export function scrubSecrets(text: string): string {
  return text
    .replace(URL_CREDENTIALS, '$1[credentials]@')
    .replace(SECRET, '[secret]')
    .replace(EMAIL, '[email]')
    .replace(TOKEN, '[token]')
    .replace(BEARER, (_match, scheme: string) => `${scheme} [secret]`)
    .replace(KEY_VALUE, (_match, name: string, separator: string) => `${name}${separator}[secret]`)
    .replace(INTL_PHONE, '[phone]')
    .replace(NANP_PHONE, '[phone]')
    .replace(LONG_OPAQUE, (run) => (looksLikeSecret(run) ? '[secret]' : run));
}

/** The stack (or text) of a caught value, scrubbed for the console. */
export function scrubError(error: unknown): string {
  return scrubSecrets(String((error as { stack?: unknown } | null | undefined)?.stack ?? error));
}
