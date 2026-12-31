// Asking a source for a list, page by page (autobuild/SPEC.md Q40.337, Q40.338): the one caller of
// `askSource`, which itself neither waits nor counts. The caller of `askPage` saves the place between
// two pages, so a list goes on after a stop, at the pace of the source, and always comes to an end:
// - refused, it is asked again by `nextWait`, which stops after 24 hours, and no sooner than the
//   vendor said; a page ends the count;
// - a list has at most `READ_MAX.listPages` pages;
// - a cursor that comes again is `bad_answer`. The runner sees only the one just used; here each is
//   also held against `kept`, which is replaced after 1, 2, 4, 8 … pages. So a circle of any length
//   is found, at most about three times its length after it began, with one cursor kept.
import {
  askSource,
  type IntakeSource,
  nextWait,
  type OpenSource,
  type Outcome,
  SOURCE_LIMITS,
  type SourceErrorCode,
  type SourceNotice,
  type SourceQuestions,
} from '../sources/index.ts';
import { type Asking, type ListKind, READ_MAX } from './state.ts';

export type { Asking } from './state.ts';

/** What is asked for in pages: the fields of an object, or a list of the source. */
export type Listed = 'fields' | ListKind;
/** The question without its place. */
export type QueryOf<K extends Listed> = Omit<SourceQuestions[K]['query'], 'cursor'>;
export type ItemOf<K extends Listed> = SourceQuestions[K]['answer']['items'][number];

export type AskedPage<T> =
  /** `next` null: that was the last page. */
  | { state: 'page'; items: T[]; notices: SourceNotice[]; next: Asking | null }
  /** To be asked again with `next` after this time; `code` when the vendor just refused. */
  | { state: 'wait'; next: Asking; afterSeconds: number; code?: SourceErrorCode }
  /** Trying again does not help. `cursor_expired`: the caller starts anew, and counts that. */
  | { state: 'stopped'; code: SourceErrorCode | 'too_many_items' };

/** Before the first page. */
export const firstAsking: Asking = Object.freeze({
  cursor: null,
  kept: null,
  pages: 0,
  tries: 0,
  firstRefusedAt: null,
  notBefore: null,
});

/** What the clocks of two workers may differ by, and more; as in sources/run.ts. */
const CLOCKS_MS = 3_600_000;

const after = (now: Date, ms: number): string => new Date(now.getTime() + ms).toISOString();
const isPowerOfTwo = (n: number): boolean => Number.isInteger(Math.log2(n));

/** The pace is that of `source`, so it has to be the one that was opened. */
function refuseOther(open: OpenSource, source: IntakeSource): void {
  if (open.source !== source.key) {
    throw new TypeError(`intake: ${source.key} is not the opened source ${open.source}`);
  }
}

/** A time no page can have left behind would hold up the list for ever, or never let it give up. */
function isOdd({ notBefore, firstRefusedAt }: Asking, now: Date): boolean {
  const later = (time: string | null, ms: number): boolean =>
    time !== null && !(Date.parse(time) <= now.getTime() + ms);
  return later(notBefore, SOURCE_LIMITS.waitMs + CLOCKS_MS) || later(firstRefusedAt, CLOCKS_MS);
}

/** Asks for the page at `at`; `now` is the time of the caller's clock. */
export async function askPage<K extends Listed>(
  open: OpenSource,
  source: IntakeSource,
  what: K,
  q: QueryOf<K>,
  at: Asking,
  now: Date,
): Promise<AskedPage<ItemOf<K>>> {
  refuseOther(open, source);
  if (at.pages >= READ_MAX.listPages[what]) return { state: 'stopped', code: 'too_many_items' };
  // As for a cursor the vendor no longer takes.
  if (isOdd(at, now)) return { state: 'stopped', code: 'cursor_expired' };
  const leftMs = at.notBefore === null ? 0 : Date.parse(at.notBefore) - now.getTime();
  if (leftMs > 0) return { state: 'wait', next: at, afterSeconds: Math.ceil(leftMs / 1_000) };

  const { maxCalls, minIntervalMs } = source.pace;
  const paceMs = maxCalls * minIntervalMs;
  const query = { ...q, cursor: at.cursor } as unknown as SourceQuestions[K]['query'];
  const asked = await askSource(open, what, query);
  if (!asked.ok) {
    const tries = at.tries + 1;
    const firstRefusedAt = at.firstRefusedAt ?? now.toISOString();
    const wait = nextWait(asked.code, tries, firstRefusedAt, now);
    if (!wait.again) return { state: 'stopped', code: wait.code };
    const leastMs = Math.max(paceMs, asked.waitMs ?? 0);
    const afterSeconds = Math.max(wait.afterSeconds, Math.ceil(leastMs / 1_000));
    const notBefore = after(now, afterSeconds * 1_000);
    const next = { ...at, tries, firstRefusedAt, notBefore };
    return { state: 'wait', next, afterSeconds, code: wait.code };
  }

  const { items, cursor, notices = [] } = asked.value;
  const page = { state: 'page', items: items as ItemOf<K>[], notices } as const;
  if (cursor === null) return { ...page, next: null };
  if (cursor === at.cursor || cursor === at.kept) return { state: 'stopped', code: 'bad_answer' };
  const pages = at.pages + 1;
  const next: Asking = {
    ...firstAsking,
    cursor,
    kept: isPowerOfTwo(pages) ? cursor : at.kept,
    pages,
    notBefore: paceMs > 0 ? after(now, paceMs) : null,
  };
  return { ...page, next };
}

/** Which account at the vendor the connection reads. One call, neither waited for nor counted. */
export function askAccount(
  open: OpenSource,
  source: IntakeSource,
): Promise<Outcome<{ id: string | null; label: string | null }>> {
  refuseOther(open, source);
  return askSource(open, 'account', {});
}
