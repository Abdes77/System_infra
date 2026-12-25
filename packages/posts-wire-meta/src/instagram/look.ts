// What stands on the Instagram account: `ig.look.container` for the state of the container, then
// `ig.look.media` for the id of the post, of docs/research/posting-meta.md.
//
// The steps:
//   null             the state of the container; without a container the same as `media`
//   media            the newest posts
//   media:<cursor>   older ones
import type {
  LookAnswer,
  Prepared,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { accountId, FIELDS } from '../account-of.ts';
import { readAnswer } from '../errors.ts';
import { addressesIn, type Entry, readList, sinceOf, withCode } from '../facebook/look.ts';
import { at, idOf, textOf } from '../read.ts';
import { get } from '../request.ts';
import { metaInstant } from '../time.ts';
import { askState, codeOfError, idsOf, stateIn } from './post.ts';

const MEDIA = 'media';

/** What a step asks for; a TypeError for a step that no answer named. */
type Asked = { ask: 'state'; draftId: string } | { ask: 'list'; after: string | null };

function askedBy(t: SendPlan, done: Prepared, step: string | null): Asked {
  if (step === null && done.draftId !== null) {
    const draftId = idOf(done.draftId);
    if (draftId === null) throw new TypeError('the id of a container must be 1 to 20 digits');
    return { ask: 'state', draftId };
  }
  if (step === null && t.sentAt === null) throw new TypeError('nothing was sent to look for');
  if (step === null || step === MEDIA) return { ask: 'list', after: null };
  const after = step.startsWith(`${MEDIA}:`) ? step.slice(MEDIA.length + 1) : '';
  if (after === '') throw new TypeError('no step of a look');
  return { ask: 'list', after };
}

export function look(t: SendPlan, done: Prepared, step: string | null): WireRequest {
  const account = accountId(t.account);
  const asked = askedBy(t, done, step);
  if (asked.ask === 'state') return askState(account, asked.draftId);
  // With a time that the reader cannot read, no answer would ever say anything.
  sinceOf(t);
  return get(`/${account}/media`, {
    fields: FIELDS.instagram.media.look,
    limit: 50,
    after: asked.after,
  });
}

/** `PUBLISHED` must never be read as anything that lets the second step run again. */
function stateOf(json: unknown, draftId: string): LookAnswer | null {
  const said = stateIn(json, draftId);
  switch (said?.state) {
    case 'PUBLISHED':
      return { state: 'more', step: MEDIA, isPublic: true };
    case 'FINISHED':
      return { state: 'not_public' };
    case 'IN_PROGRESS':
      return { state: 'not_yet' };
    case 'EXPIRED':
      return { state: 'draft_gone' };
    case 'ERROR':
      return { state: 'refused', code: codeOfError(said.status) };
    default:
      return null;
  }
}

/** Asked only where a run begins: from each mark on it takes seconds for a text of shorter runs. */
const MANY_MARKS = /(?:^|\P{M})\p{M}{256}/u;

/**
 * The text in NFC, as `composed` of packages/posts/src/text.ts makes it, which its entry does not hand out.
 * A run of marks longer than any language writes is normalized in pieces: the time of `normalize` grows
 * with the square of such a run, and other people write captions too.
 */
function composed(text: string): string {
  if (!MANY_MARKS.test(text)) return text.normalize('NFC');
  return text.replace(/\P{M}*\p{M}{0,256}/gu, (part) => part.normalize('NFC'));
}

/** White space alone makes no other text; the caller compares so too. */
const plain = (text: string): string => composed(text).replace(/\s+/g, ' ').trim();

/** Our text without its `@` signs, in its plain form; null: it has none. Made once for each answer. */
const withoutSigns = (t: SendPlan): string | null =>
  t.text.includes('@') ? plain(t.text.replaceAll('@', '')) : null;

/** The caption as it was sent: for some people Meta leaves its `@` signs out. */
function captionOf(entry: unknown, t: SendPlan, unsigned: string | null): string | null {
  const caption = textOf(at(entry, 'caption'));
  if (caption === null || unsigned === null) return caption;
  return plain(caption) === unsigned ? t.text : caption;
}

function entryOf(entry: unknown, t: SendPlan, unsigned: string | null): Entry | null {
  const id = idOf(at(entry, 'id'));
  if (id === null || idsOf(t).includes(id)) return null;
  const text = captionOf(entry, t, unsigned);
  const url = textOf(at(entry, 'permalink'));
  const written = metaInstant(at(entry, 'timestamp'));
  return {
    at: written,
    post: {
      externalId: id,
      state: 'public',
      url: url?.startsWith('https://') ? url : null,
      text,
      link: withCode(t, addressesIn(text)),
      at: written,
      // The list names no app.
      ours: null,
    },
  };
}

/**
 * The answer to exactly `look(t, done, step)`. For the caller:
 *
 * - An error in answer to a look is no move, whatever its class. It refuses the question, not the post:
 *   `refused` is never the state `refused`, and `not_found` never `draft_gone`.
 * - After `isPublic` a list without the post is not the last word: a new post may not stand there yet. The
 *   list is asked again at the later looks; only after the last one does the target end as `published`
 *   without an id. Nothing is published again.
 */
export function readLook(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
  step: string | null,
): WireAnswer<LookAnswer> {
  return readAnswer<LookAnswer>(r, (json) => {
    const asked = askedBy(t, done, step);
    if (asked.ask === 'state') return stateOf(json, asked.draftId);
    const unsigned = withoutSigns(t);
    const list = readList(json, t, asked.after, (entry) => entryOf(entry, t, unsigned));
    if (list === null) return null;
    const next = list.after === null ? null : `${MEDIA}:${list.after}`;
    return { state: 'candidates', posts: list.posts, next };
  });
}
