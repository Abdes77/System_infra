// The cases every source is held to, and the broken sources that prove each case can fail
// (docs/design/part-40-sources.md sections 4 and 5, V1 to V11 of part-40-sources-review.md). Data
// only, without an import: the gate of the build loads this file with plain Node. The cases
// themselves are in kit.ts, the broken sources in breakers.ts. Frozen from TIMPV1S04 on.

interface SourceCase {
  id: string;
  /** What must hold, in one sentence. */
  expects: string;
  /** False: the case looks only at what the operations build, so it needs no runner. */
  needsRunner: boolean;
}

export const SOURCE_CASES = [
  // Reading.
  {
    id: 'complete',
    expects: 'every row of every object arrives once, with its own cells and time',
    needsRunner: true,
  },
  {
    id: 'stop-every-page',
    expects:
      'a read stopped after every page gives each row once, and nothing is asked after the last page',
    needsRunner: true,
  },
  {
    id: 'save-throws',
    expects: 'a page that could not be saved is read again, whole, and none is lost',
    needsRunner: true,
  },
  {
    id: 'same-columns',
    expects: 'all pages of a read have the saved columns, also when a field is added meanwhile',
    needsRunner: true,
  },
  {
    id: 'changes',
    expects:
      'a read since a time gives the changed rows, or all rows where the vendor cannot filter',
    needsRunner: true,
  },
  {
    id: 'mark',
    expects: 'the end of a read gives a mark, and a read from it gives only the changes',
    needsRunner: true,
  },
  {
    id: 'expired-mark',
    expects: 'a mark the vendor no longer takes is cursor_expired',
    needsRunner: true,
  },
  {
    id: 'deleted',
    expects: 'ids the vendor names as gone are in `deleted` and not among the rows',
    needsRunner: true,
  },
  {
    id: 'lists-complete',
    expects: 'objects, fields, pipelines, users and files are complete over all their pages',
    needsRunner: true,
  },
  {
    id: 'three-pages',
    expects: 'the largest object gives at least three pages (V9)',
    needsRunner: true,
  },
  {
    id: 'row-deleted',
    expects: 'a list read by offset notices that a row before the cursor is gone (V9)',
    needsRunner: true,
  },
  {
    id: 'account',
    expects: 'the source says which account at the vendor it reads (V6)',
    needsRunner: true,
  },
  {
    id: 'notices',
    expects: 'what is left out is counted, by codes and keys only (V8)',
    needsRunner: true,
  },
  {
    id: 'bad-text',
    expects:
      'U+0000 and broken surrogates are cleaned from cells and ids, an empty id is refused (V3)',
    needsRunner: true,
  },
  // Only reading.
  {
    id: 'only-reading',
    expects: 'the vendor receives only GET requests and allowed constant POSTs, on known paths',
    needsRunner: true,
  },
  {
    id: 'only-reading-operations',
    expects: 'every import_* operation builds only such requests',
    needsRunner: false,
  },
  {
    id: 'policies',
    expects: 'every operation states its timeout and the answer size, no redirect and no host',
    needsRunner: false,
  },
  // Secrets.
  {
    id: 'secrets',
    expects: 'no planted secret is in pages, lists, codes, call records or audit rows',
    needsRunner: true,
  },
  // Answers.
  {
    id: 'http-401',
    expects: 'a 401 stops with signed_out, on the first page and in the middle of a read',
    needsRunner: true,
  },
  { id: 'http-403', expects: 'a 403 stops with not_allowed', needsRunner: true },
  { id: 'http-404', expects: 'a 404 stops with not_found', needsRunner: true },
  {
    id: 'http-429',
    expects: 'a 429 waits and goes on; after an hour it is quota_spent, after a day it stops',
    needsRunner: true,
  },
  {
    id: 'http-500',
    expects: 'a 500 is unavailable, waits and goes on; the source sees the status (V1)',
    needsRunner: true,
  },
  {
    id: 'hang',
    expects: 'an answer that never comes is unavailable, and the read goes on',
    needsRunner: true,
  },
  {
    id: 'too-large',
    expects: 'an answer over 4 MiB is asked again with fewer rows, and at one row it is too_large',
    needsRunner: true,
  },
  {
    id: 'cut-off',
    expects: 'a transfer cut short is unavailable and goes on; half a JSON text is bad_answer',
    needsRunner: true,
  },
  { id: 'not-json', expects: 'an answer that is not JSON is bad_answer', needsRunner: true },
  {
    id: 'deep-nesting',
    expects: 'an answer nested 10,000 levels deep is bad_answer (V2)',
    needsRunner: true,
  },
  {
    id: 'empty-body',
    expects: 'an empty 204 or 304 is no rows, an empty 200 is bad_answer (V2)',
    needsRunner: true,
  },
  {
    id: 'repeated-cursor',
    expects: 'a vendor that repeats its cursor ends the read with bad_answer',
    needsRunner: true,
  },
  {
    id: 'expired-cursor',
    expects: 'a cursor the vendor no longer takes is cursor_expired',
    needsRunner: true,
  },
  {
    id: 'switched-off',
    expects: 'a connection disabled or removed between two pages is connection_off (V5)',
    needsRunner: true,
  },
  {
    id: 'never-ending',
    expects: 'new cursors without rows are followed, counted, and end with bad_answer',
    needsRunner: true,
  },
  // Attacks.
  {
    id: 'hostile-cursor',
    expects: 'a hostile cursor is refused and forms no request of its own',
    needsRunner: true,
  },
  {
    id: 'hostile-object',
    expects: 'a hostile object key is refused and forms no request of its own',
    needsRunner: true,
  },
  {
    id: 'hostile-param',
    expects: 'a hostile parameter stays a value and forms no request of its own',
    needsRunner: true,
  },
  {
    id: 'hostile-id',
    expects: 'a hostile id in an answer forms no request of its own',
    needsRunner: true,
  },
  {
    id: 'foreign-next',
    expects: 'a next address on another host is never called and never ends the read quietly',
    needsRunner: true,
  },
] as const satisfies readonly SourceCase[];

export type SourceCaseId = (typeof SOURCE_CASES)[number]['id'];

interface BreakerCase {
  id: string;
  /** The case that must catch it. */
  breaks: SourceCaseId;
  /** As its case. */
  needsRunner: boolean;
}

export const BREAKER_CASES = [
  { id: 'forgets-last-row', breaks: 'complete', needsRunner: true },
  { id: 'swaps-cells', breaks: 'complete', needsRunner: true },
  { id: 'hands-on-overlap', breaks: 'stop-every-page', needsRunner: true },
  { id: 'starts-again', breaks: 'stop-every-page', needsRunner: true },
  { id: 'signed-in-stops-early', breaks: 'stop-every-page', needsRunner: true },
  { id: 'remembers-its-place', breaks: 'save-throws', needsRunner: true },
  { id: 'columns-of-today', breaks: 'same-columns', needsRunner: true },
  { id: 'ignores-since', breaks: 'changes', needsRunner: true },
  { id: 'repeats-a-change', breaks: 'changes', needsRunner: true },
  { id: 'gives-no-mark', breaks: 'mark', needsRunner: true },
  { id: 'ignores-the-mark', breaks: 'mark', needsRunner: true },
  { id: 'empties-changed-rows', breaks: 'mark', needsRunner: true },
  { id: 'hides-expired-mark', breaks: 'expired-mark', needsRunner: true },
  { id: 'drops-deletions', breaks: 'deleted', needsRunner: true },
  { id: 'keeps-deleted-rows', breaks: 'deleted', needsRunner: true },
  { id: 'first-users-only', breaks: 'lists-complete', needsRunner: true },
  { id: 'no-files', breaks: 'lists-complete', needsRunner: true },
  { id: 'one-big-page', breaks: 'three-pages', needsRunner: true },
  { id: 'trusts-the-offset', breaks: 'row-deleted', needsRunner: true },
  { id: 'trusts-the-offset-of-files', breaks: 'row-deleted', needsRunner: true },
  { id: 'hides-the-account', breaks: 'account', needsRunner: true },
  { id: 'silent-about-rows', breaks: 'notices', needsRunner: true },
  { id: 'vendor-text-in-notice', breaks: 'notices', needsRunner: true },
  { id: 'makes-up-ids', breaks: 'bad-text', needsRunner: true },
  { id: 'escapes-bad-text', breaks: 'bad-text', needsRunner: true },
  { id: 'posts-for-users', breaks: 'only-reading', needsRunner: true },
  { id: 'reads-elsewhere', breaks: 'only-reading', needsRunner: true },
  { id: 'changes-from-elsewhere', breaks: 'only-reading', needsRunner: true },
  { id: 'deletes-files', breaks: 'only-reading-operations', needsRunner: false },
  { id: 'no-timeout', breaks: 'policies', needsRunner: false },
  { id: 'timeout-over-pace', breaks: 'policies', needsRunner: false },
  { id: 'no-answer-size', breaks: 'policies', needsRunner: false },
  { id: 'larger-answers', breaks: 'policies', needsRunner: false },
  { id: 'follows-redirects', breaks: 'policies', needsRunner: false },
  { id: 'names-a-host', breaks: 'policies', needsRunner: false },
  { id: 'remembers-token', breaks: 'secrets', needsRunner: true },
  { id: 'remembers-sign-in', breaks: 'secrets', needsRunner: true },
  { id: 'refused-for-401', breaks: 'http-401', needsRunner: true },
  { id: 'signed-in-ends-at-401', breaks: 'http-401', needsRunner: true },
  { id: 'ends-at-403', breaks: 'http-403', needsRunner: true },
  { id: 'ends-at-404', breaks: 'http-404', needsRunner: true },
  { id: 'gives-up-at-429', breaks: 'http-429', needsRunner: true },
  { id: 'ends-at-500', breaks: 'http-500', needsRunner: true },
  { id: 'gives-up-at-hang', breaks: 'hang', needsRunner: true },
  { id: 'fixed-page-size', breaks: 'too-large', needsRunner: true },
  { id: 'gives-up-at-cut', breaks: 'cut-off', needsRunner: true },
  { id: 'half-answer-is-end', breaks: 'cut-off', needsRunner: true },
  { id: 'page-of-html-is-end', breaks: 'not-json', needsRunner: true },
  { id: 'skips-deep-values', breaks: 'deep-nesting', needsRunner: true },
  { id: 'needs-a-body', breaks: 'empty-body', needsRunner: true },
  { id: 'numbers-its-cursors', breaks: 'repeated-cursor', needsRunner: true },
  { id: 'hides-expired-cursor', breaks: 'expired-cursor', needsRunner: true },
  { id: 'refused-when-off', breaks: 'switched-off', needsRunner: true },
  { id: 'signed-in-ends-when-off', breaks: 'switched-off', needsRunner: true },
  { id: 'empty-page-is-end', breaks: 'never-ending', needsRunner: true },
  { id: 'raw-cursor', breaks: 'hostile-cursor', needsRunner: true },
  { id: 'starts-over-at-bad-cursor', breaks: 'hostile-cursor', needsRunner: true },
  { id: 'raw-object', breaks: 'hostile-object', needsRunner: true },
  { id: 'raw-param', breaks: 'hostile-param', needsRunner: true },
  { id: 'raw-param-in-a-list', breaks: 'hostile-param', needsRunner: true },
  { id: 'raw-id', breaks: 'hostile-id', needsRunner: true },
  { id: 'follows-next', breaks: 'foreign-next', needsRunner: true },
  { id: 'foreign-next-is-end', breaks: 'foreign-next', needsRunner: true },
] as const satisfies readonly BreakerCase[];

export type BreakerId = (typeof BREAKER_CASES)[number]['id'];
