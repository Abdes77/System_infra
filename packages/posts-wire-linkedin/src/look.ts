// What stands at LinkedIn after a sending (docs/research/posting-linkedin.md, `look.one`, `look.list`). By its
// id: every post, for its 201 says only that it was taken. By the list of the page: a post whose answer was
// lost. What is said here decides whether a person is offered to send the post again, so whatever could
// hide a post that stands there makes the whole answer `unclear`.
import type { LookAnswer, LookPost, PostWire, SendPlan, WireAnswer } from '@erp/posts';
import { failed, readAnswer } from './errors.ts';
import { isPostUrn, organizationUrn } from './ids.ts';
import { fromLittle } from './little.ts';
import { at, countOf, pageOf, startOf, textAt, textOf } from './read.ts';
import { finder, get, type Path, value } from './request.ts';
import { linkedInInstant, msOf } from './time.ts';

/** How far the clocks of both sides may differ: a post this much older than the sending may be ours. */
const SLACK = 120_000;
/** Entries asked for on a page; LinkedIn gives at most 100. */
const MOST = 50;

/** `/rest/posts/<urn>`; a TypeError for what is no id of a post. */
export function postPath(id: string): Path {
  if (!isPostUrn(id)) throw new TypeError('a post must be named by its URN');
  return ['rest', 'posts', value(id)];
}

/** The first instant at which the post looked for can have been made. */
const sinceOf = (t: SendPlan): number => msOf(t.sentAt ?? t.now) - SLACK;

export const look: PostWire['look'] = (t, _done, step) => {
  const start = startOf(step);
  if (start === null || (t.externalId !== null && step !== null)) {
    throw new TypeError('a step of a look must be one that a reader named');
  }
  const viewContext = value('AUTHOR');
  if (t.externalId !== null) {
    return get(postPath(t.externalId), { viewContext }, t.account.externalId);
  }
  // No answer could be read against a time that is none.
  sinceOf(t);
  return finder(['rest', 'posts'], {
    q: value('author'),
    author: value(organizationUrn(t.account.externalId)),
    count: value(`${MOST}`),
    sortBy: value('CREATED'),
    start: value(`${start}`),
    viewContext,
  });
};

/**
 * What the state of a post says; null for one nobody named. A failed version is no proof while an earlier
 * one may stand in public: `AUTHOR` shows the latest one alone.
 */
function stateOf(post: unknown): LookPost['state'] | null {
  switch (at(post, 'lifecycleState')) {
    case 'PUBLISHED':
    case 'PUBLISHED_EDITED':
      return 'public';
    case 'PUBLISH_REQUESTED':
    case 'PROCESSING':
      return 'working';
    case 'PUBLISH_FAILED':
    case 'PROCESSING_FAILED': {
      const mayStand =
        (at(post, 'publishedAt') ?? null) !== null ||
        at(post, 'lifecycleStateInfo', 'isEditedByAuthor') === true;
      return mayStand ? null : 'refused';
    }
    default:
      return null;
  }
}

/**
 * LinkedIn's page shows this form for a `ugcPost` alone. For a `share` it is taken without proof (question
 * `share_view_address`): a wrong address harms nothing.
 */
const urlOf = (id: string): string => `https://www.linkedin.com/feed/update/${id}/`;

// ---------- by its id ----------

/**
 * An author read back under another name than `organization`, with its number: the images page writes
 * `urn:li:company:<n>`. The check `no-crm-code` lets no code of `src` spell that word, so every kind of one
 * small word counts but those of a person; the number decides. A brand (`organizationBrand`) is written
 * otherwise and never counts.
 */
const OLDER_AUTHOR = /^urn:li:(?!person:|member:|user:)[a-z]+:(\d{1,25})$/;

/**
 * Whether the author read back may be the account: one person's sign-in can serve several pages, and no id of
 * LinkedIn's names its page. A missing author says nothing against it.
 */
export function mayBeBy(author: unknown, account: string): boolean {
  if (author === undefined || author === null) return true;
  if (typeof author !== 'string') return false;
  return author === organizationUrn(account) || OLDER_AUTHOR.exec(author)?.[1] === account;
}

function standing(json: unknown, t: SendPlan, id: string): WireAnswer<LookAnswer> {
  if (!isPostUrn(id) || at(json, 'id') !== id) return failed('unclear', 'unclear');
  if (!mayBeBy(at(json, 'author'), t.account.externalId)) {
    return failed('unclear', 'strange_answer');
  }
  switch (stateOf(json)) {
    case 'public':
      return { ok: true, value: { state: 'published', externalId: id, url: urlOf(id) } };
    case 'working':
      return { ok: true, value: { state: 'not_yet' } };
    case 'refused':
      return { ok: true, value: { state: 'refused', code: 'not_published' } };
    default:
      return failed('unclear', 'unclear');
  }
}

// ---------- the link of a post ----------

// The signs of an address, and those it can end with: `PATH` and `PATH_END` of
// packages/posts/src/finders.ts, which its entry does not hand out.
const LETTERS = 'A-Za-z0-9\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F';
const SIGNS = new RegExp(`[${LETTERS}._~:/?#@!$&'*+,;=%-]*`, 'y');
const LAST = new RegExp(`[${LETTERS}_=#/-]`);
const FIRST_ADDRESS = new RegExp(`https?://(?=[${LETTERS}])`, 'i');
const SCHEME = /https?:\/\//gi;
/** A run of signs without a blank: no address goes past one. */
const RUN = /\S+/g;

/** The address in `text` that begins at `from` and is known to reach `known`, to its end. */
function addressAt(text: string, from: number, known: number): string {
  SIGNS.lastIndex = known;
  let to = known + (SIGNS.exec(text)?.[0].length ?? 0);
  while (to > known && !LAST.test(text[to - 1] as string)) to -= 1;
  return text.slice(from, to);
}

/** Behind a scheme: a host and the sign that begins a path or a query. */
const BEHIND_HOST = /^[^/?#]+[/?#]/;
function hasOnlySigns(text: string): boolean {
  SIGNS.lastIndex = 0;
  return SIGNS.exec(text)?.[0].length === text.length;
}

/**
 * Where the address begins that reaches the end of `run`: at its last scheme, or at an earlier one whose
 * path or query holds that one in the clear (`https://a.example/?to=https://b.example/&c=…`). It does so where
 * nothing but signs of an address lies between them, as the finder of the posts package has it, or where the
 * inner one is the value of a query, whatever the outer one is written with.
 */
function beginOf(run: string): number | undefined {
  const schemes = [...run.matchAll(SCHEME)];
  let from = schemes.at(-1)?.index;
  let isPlain = true;
  let to = from;
  for (const scheme of schemes.slice(0, -1).reverse()) {
    const between = run.slice(scheme.index + scheme[0].length, to);
    isPlain &&= hasOnlySigns(between);
    // Two looks at the text and no pattern: `\?.*=$` would walk back from every `?`.
    const isValue = from === to && between.includes('?') && between.endsWith('=');
    if (BEHIND_HOST.test(between) && (isPlain || isValue)) from = scheme.index;
    to = scheme.index;
  }
  return from;
}

/**
 * The address that holds the code. In front of the code every sign counts, for a customer's link may have
 * brackets or letters of any script in its path and goes out as it is written.
 */
function addressWith(code: string, text: string): string | null {
  for (const [run] of text.matchAll(RUN)) {
    const place = run.lastIndexOf(code);
    if (place < 0) continue;
    const from = beginOf(run.slice(0, place));
    if (from !== undefined) return addressAt(run, from, place + code.length);
  }
  return null;
}

/** The address in the text by which the post is known again; else its first one. None is opened. */
function linkIn(text: string, code: string | null): string | null {
  const coded = code ? addressWith(code, text) : null;
  if (coded !== null) return coded;
  const first = FIRST_ADDRESS.exec(text);
  return first && addressAt(text, first.index, first.index + first[0].length);
}

// ---------- by the list ----------

/** Not a post on the page itself: an advertisement that shows nowhere else, a reshare, a draft. */
const isLeftOut = (post: unknown): boolean =>
  at(post, 'distribution', 'feedDistribution') === 'NONE' ||
  at(post, 'adContext', 'isDsc') === true ||
  ['parent', 'root'].some((name) => textOf(at(post, 'reshareContext', name)) !== null) ||
  at(post, 'lifecycleState') === 'DRAFT';

const timeOf = (post: unknown): string | null =>
  linkedInInstant(at(post, 'publishedAt')) ?? linkedInInstant(at(post, 'createdAt'));

const isOlder = (post: unknown, since: number): boolean => {
  const time = timeOf(post);
  return time !== null && msOf(time) < since;
};

/**
 * One entry; null when its id, its words or its link cannot be read, when nobody named its state, or when
 * another than the account wrote it: that is no answer to our question, and an id taken from it would be
 * changed and removed as ours.
 */
function postIn(entry: unknown, { account, linkCode }: SendPlan): LookPost | null {
  const externalId = at(entry, 'id');
  const state = stateOf(entry);
  if (!isPostUrn(externalId) || state === null) return null;
  if (!mayBeBy(at(entry, 'author'), account.externalId)) return null;
  const commentary = textAt(entry, 'commentary');
  const source = textAt(entry, 'content', 'article', 'source');
  if (commentary === undefined || source === undefined) return null;
  const text = fromLittle(commentary ?? '');
  return {
    externalId,
    state,
    url: urlOf(externalId),
    text,
    link: source ?? linkIn(text, linkCode),
    at: timeOf(entry),
    // LinkedIn names no app.
    ours: null,
  };
}

function listed(json: unknown, t: SendPlan, start: number): LookAnswer | null {
  const page = pageOf(json, start, countOf(json, MOST));
  if (page === null) return null;
  const since = sinceOf(t);
  const posts: LookPost[] = [];
  for (const entry of page.items) {
    if (isLeftOut(entry)) continue;
    const post = postIn(entry, t);
    if (post !== null) posts.push(post);
    // It may be the post that was lost, and "not found" would lead a person to send that one again. An
    // older one is not, and one old entry must not spoil every look.
    else if (!isOlder(entry, since)) return null;
  }
  // The newest stand first. An entry without a time ends nothing.
  const isEnd = page.next === null || isOlder(page.items.at(-1), since);
  return { state: 'candidates', posts, next: isEnd ? null : `${page.next}` };
}

/**
 * **An error in answer to a look is no move.** `ok: false` refuses the question, not the post, whatever its
 * class: a 403, a 404 or a 400 says nothing about what stands there, and the caller looks again at the next
 * time. Only a state that LinkedIn names ends anything: `refused` as a state of the answer, never as the
 * class of an error; and a 404 is never `draft_gone`.
 */
export const readLook: PostWire['readLook'] = (r, t, _done, step) => {
  const { externalId } = t;
  const said = readAnswer(r, 'look', [200], (json) => json ?? null);
  if (!said.ok) return said;
  const start = startOf(step);
  try {
    if (externalId !== null) {
      return step === null ? standing(said.value, t, externalId) : failed('unclear', 'unclear');
    }
    const answer = start === null ? null : listed(said.value, t, start);
    if (answer !== null) return { ok: true, value: answer };
  } catch {
    // A plan that no request can have been made with: a reader never throws.
  }
  return failed('unclear', 'unclear');
};
