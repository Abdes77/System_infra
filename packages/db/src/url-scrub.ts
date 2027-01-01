// The one place that knows how a connection URL and its password are kept out of text (TS6AS04a):
// `URL_CREDENTIALS` finds the credentials of any URL (`scheme://user:password@`), and
// `scrubUrlError` removes a database URL and its password from an error's message and stack.
// packages/db (snapshot.ts, snapshot-fake.ts, registry.ts) and the log scrubbing of @erp/server
// (packages/server/src/adapters/scrub.ts) use these; no other copy of either rule exists in
// packages/db or packages/server.

/**
 * The `user:password@` part of a URL of any scheme; group 1 is the scheme with its `://`. It
 * starts only where a scheme starts (the look-behind), so a long text is scanned once. Global:
 * use it with `String.prototype.replace` (a `test` or `exec` would carry `lastIndex` over).
 */
export const URL_CREDENTIALS = /(?<![A-Za-z0-9+.-])([A-Za-z0-9+.-]+:\/\/)[^\s/@:]*:[^\s/@]*@/g;

/**
 * Whether `text`, a note an operator or staff typed, holds the `user:password@` of a URL, with or without a
 * scheme before it. A mail address alone passes, also after `contact: ` or a time of day.
 */
export const holdsCredentials = (text: string): boolean => /:\S+@/.test(text);

/**
 * Refuses the words of a command line that can hold a database URL, with or without its scheme,
 * and repeats none: the commands of tools/db print the message of an error as it is.
 */
export function refuseTypedUrls(words: readonly string[], usage: string): void {
  if (words.some((word) => /[:@]/.test(word))) {
    throw new Error(`an argument holds ":" or "@", as a database URL does; ${usage}`);
  }
}

/** A whole database URL, up to the first blank or quote. */
const DATABASE_URL = /postgre(?:s|sql):\/\/[^\s'"`]*/gi;

/**
 * The password of `url` as written and decoded; none for a URL that does not parse. Also used by
 * `pnpm db:databases` (tools/db/databases.mjs) to collect the passwords it scrubs.
 */
export function passwordsOf(url: string): string[] {
  let password = '';
  try {
    password = new URL(url).password;
  } catch {
    return [];
  }
  let decoded = password;
  try {
    decoded = decodeURIComponent(password);
  } catch {
    // A malformed escape: the written form is the only one that can appear.
  }
  return [password, decoded].filter((s) => s.length > 0);
}

/**
 * `text` without any database URL (replaced by `<url>`) or any of `secrets` (replaced by
 * `<secret>`; an empty one is ignored). The text rule of `scrubUrlError`, also used by
 * snapshot-fake.ts for the local superuser's password.
 */
export function scrubUrlText(text: string, secrets: readonly string[]): string {
  let out = text.replace(DATABASE_URL, '<url>');
  for (const secret of secrets) if (secret.length > 0) out = out.split(secret).join('<secret>');
  return out;
}

/**
 * `error` without any database URL (replaced by `<url>`) or the password of `url` (replaced by
 * `<secret>`) in its message or stack. An Error is changed in place and returned; any other value
 * becomes a new Error of its scrubbed text.
 */
export function scrubUrlError(error: unknown, url: string): unknown {
  const secrets = passwordsOf(url);
  const clean = (text: string): string => scrubUrlText(text, secrets);
  if (error instanceof Error) {
    const message = clean(error.message);
    if (message !== error.message) error.message = message;
    if (error.stack) error.stack = clean(error.stack);
    return error;
  }
  return new Error(clean(String(error)));
}
