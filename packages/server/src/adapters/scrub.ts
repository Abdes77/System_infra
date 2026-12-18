// Text that may reach a log or an error report loses what must not be kept there (F-12):
// email addresses, 64-character hex tokens, the credentials of a URL and payment keys.
// Each pattern starts only where a run of its characters starts (the look-behinds), so a long
// text without a match is scanned once and not once per position: the scrubbing of an error
// message that holds a request's input stays linear in its length. The URL-credential pattern is
// the one of @erp/db (packages/db/src/url-scrub.ts), shared with the database error scrubbing.
import { URL_CREDENTIALS } from '@erp/db';

const EMAIL =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const TOKEN = /(?<![0-9A-Fa-f])[0-9A-Fa-f]{64}(?![0-9A-Fa-f])/g;
const SECRET = /\b(?:(?:sk|rk)_(?:live|test)_|whsec_)[A-Za-z0-9_]+/g;

/** `text` with addresses, tokens, URL credentials and payment keys replaced by markers. */
export function scrubSecrets(text: string): string {
  return text
    .replace(URL_CREDENTIALS, '$1[credentials]@')
    .replace(SECRET, '[secret]')
    .replace(EMAIL, '[email]')
    .replace(TOKEN, '[token]');
}

/** The stack (or text) of a caught value, scrubbed for the console. */
export function scrubError(error: unknown): string {
  return scrubSecrets(String((error as { stack?: unknown } | null | undefined)?.stack ?? error));
}
