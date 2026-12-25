// A picture, a row of up to ten pictures, or a Reel on Instagram: `ig.child`, `ig.container`, `ig.reel`,
// `ig.status`, `ig.limit` and `ig.publish` of docs/research/posting-meta.md. Meta fetches the files itself
// from our signed addresses into a container that nobody sees; the one call that makes anything public is
// `publish`. The look is in `look.ts`.
//
// What stands in `Prepared.values`:
//   files      the `mediaId`s the containers were made from, in order, as JSON
//   child.<i>  the container of picture i of a row
//   ready      when the container last said `FINISHED`; asked again after a minute
//   room       when the day's limit last had room; asked again after ten minutes
//   again      '1' once everything was made anew after a failure that may pass
import type {
  Prepared,
  PublishAnswer,
  SendMedia,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
  WireWait,
} from '@erp/posts';
import { rulesOf } from '@erp/posts';
import { FIELDS } from '../account-of.ts';
import { facts, readFacts } from '../accounts.ts';
import { failed, notFoundAs, questionAs, readAnswer } from '../errors.ts';
import { at, idOf, wholeOf } from '../read.ts';
import { get, post } from '../request.ts';
import { ageOf, instantOf, msOf } from '../time.ts';

const MINUTE = 60_000;
/** "Containers expire after 24 hours". */
const KEPT_MS = 24 * 60 * MINUTE;
/** From this age on the state is asked again: the container may be public or gone by now. */
const READY_MS = MINUTE;
/** Beyond this age the limit is asked again. */
const ROOM_MS = 10 * MINUTE;
/** "once per minute, for no more than 5 minutes" */
const WAIT: WireWait = Object.freeze({ kind: 'wait', ms: MINUTE, most: 5 });
/**
 * The subcodes beside `ERROR` after which everything is made anew once: those for which Meta says to try
 * again, and 2207042. A container that failed by the day's limit never becomes public, and the new one is
 * held back by the limit itself, which is asked before the publishing.
 */
const MAY_PASS: ReadonlySet<number | null> = new Set([2207001, 2207003, 2207032, 2207042, 2207053]);

/** Why a container failed: the `status` beside `ERROR`, by the subcodes of the error page. */
export function codeOfError(status: unknown): string {
  switch (wholeOf(status)) {
    case 2207050:
      return 'account_restricted';
    case 2207051:
      return 'blocked';
    case 2207010:
    case 2207040:
      return 'text';
    case 2207042:
      return 'quota';
    default:
      return 'media';
  }
}

export function accountIdOf(t: SendPlan): string {
  const id = idOf(t.account.externalId);
  if (id === null) throw new TypeError('the account must be 1 to 20 digits');
  return id;
}

/** What no caller may give; the files of the plan, at least one. */
function filesOf(t: SendPlan): readonly [SendMedia, ...SendMedia[]] {
  const { pictures, video } = rulesOf('instagram');
  const [first, ...more] = t.media;
  if (first === undefined) throw new TypeError('a post on Instagram needs a file');
  if (t.media.length > (pictures?.max ?? 0)) throw new TypeError('too many files');
  if (t.link !== null) throw new TypeError('a post on Instagram has no link');
  for (const m of t.media) {
    if (typeof m.url !== 'string' || m.url === '') throw new TypeError('a file without an address');
    if (m.kind === 'video') {
      if (more.length > 0) throw new TypeError('a video stands alone');
      if (!(video?.formats as readonly string[] | undefined)?.includes(m.format)) {
        throw new TypeError('a video in a format that the network does not take');
      }
      // A Reel has no alt text, so its length does not matter.
      continue;
    }
    if (m.kind !== 'picture' || m.format !== 'jpeg') {
      throw new TypeError('a picture of a kind or format that the network does not take');
    }
    if (m.alt.length > (pictures?.altMax ?? 1_000)) throw new TypeError('an alt text is too long');
  }
  return [first, ...more];
}

const namesOfFiles = (t: SendPlan): string => JSON.stringify(t.media.map((m) => m.mediaId));

/**
 * The containers of a row's pictures, in the order shown. Refuses a `done` that is not one of ours or was
 * made from other files: an old container would go out under new pictures.
 */
function childrenOf(t: SendPlan, done: Prepared): string[] {
  const { values, draftId } = done;
  const ids: string[] = [];
  while (Object.hasOwn(values, `child.${ids.length}`)) {
    const id = idOf(values[`child.${ids.length}`]);
    if (id === null) throw new TypeError('the id of a child must be 1 to 20 digits');
    ids.push(id);
  }
  const kept = Object.keys(values).filter((name) => name.startsWith('child.')).length;
  const needed = t.media.length > 1 ? t.media.length : 0;
  if (kept !== ids.length || kept > needed || (draftId !== null && kept < needed)) {
    throw new TypeError('the children do not form the row of the plan');
  }
  if (draftId !== null && idOf(draftId) === null) {
    throw new TypeError('the id of a container must be 1 to 20 digits');
  }
  if ((kept > 0 || draftId !== null) && values.files !== namesOfFiles(t)) {
    throw new TypeError('the containers were made from other files');
  }
  return ids;
}

/** What `prepare` asks for next. */
type Step =
  | { ask: 'child'; picture: SendMedia; children: readonly string[] }
  | { ask: 'container'; files: readonly SendMedia[]; children: readonly string[] }
  | { ask: 'state'; draftId: string }
  | { ask: 'limit' }
  | null;

function stepOf(t: SendPlan, done: Prepared): Step {
  const files = filesOf(t);
  const children = childrenOf(t, done);
  const { draftId, values } = done;
  if (draftId === null) {
    const picture = files.length > 1 ? files[children.length] : undefined;
    if (picture !== undefined) return { ask: 'child', picture, children };
    return { ask: 'container', files, children };
  }
  if (ageOf(values.ready, t.now) >= READY_MS) return { ask: 'state', draftId };
  if (ageOf(values.room, t.now) > ROOM_MS) return { ask: 'limit' };
  return null;
}

const altOf = (m: SendMedia) => (m.alt === '' ? {} : { alt_text: m.alt });

/** The container that is made public. The mark for AI stands here alone: Meta refuses it on a child. */
function containerBody(
  t: SendPlan,
  files: readonly SendMedia[],
  children: readonly string[],
): object {
  const [first] = files as [SendMedia];
  const caption = t.text === '' ? {} : { caption: t.text };
  const mark = files.some((m) => m.ai) ? { is_ai_generated: true } : {};
  if (children.length > 0) {
    return { media_type: 'CAROUSEL', children: children.join(','), ...caption, ...mark };
  }
  // Never `alt_text`: "Reels and stories are not supported."
  if (first.kind === 'video') {
    return { media_type: 'REELS', video_url: first.url, ...caption, ...mark };
  }
  return { image_url: first.url, ...caption, ...altOf(first), ...mark };
}

/** `ig.status`, asked before the publishing and by a look. */
export const askState = (account: string, draftId: string): WireRequest =>
  get(`/${draftId}`, { fields: FIELDS.instagram[''].container }, account);

/** What an answer says of the container asked about; null: it speaks of another one. */
export function stateIn(
  json: unknown,
  draftId: string,
): { state: unknown; status: unknown } | null {
  const id = at(json, 'id');
  if (id !== undefined && idOf(id) !== draftId) return null;
  return { state: at(json, 'status_code'), status: at(json, 'status') };
}

/** The next container, question for its state or for the day's limit; null: ready to publish. */
export function prepare(t: SendPlan, done: Prepared): WireRequest | null {
  // First: with a time that `readPrepare` cannot read, each call would make another container.
  msOf(t.now);
  const account = accountIdOf(t);
  const step = stepOf(t, done);
  switch (step?.ask) {
    case 'child':
      return post(`/${account}/media`, {
        image_url: step.picture.url,
        ...altOf(step.picture),
        is_carousel_item: true,
      });
    case 'container':
      return post(`/${account}/media`, containerBody(t, step.files, step.children));
    case 'state':
      return askState(account, step.draftId);
    case 'limit':
      return facts(t.account);
    default:
      return null;
  }
}

/** The ids of the account and of the Page behind it, which no container and no post has. */
export const idsOf = (t: SendPlan): (string | null)[] => [
  accountIdOf(t),
  t.account.parentExternalId,
];

/**
 * A container that was just made; an id that is already another thing's is no new container. The request
 * names the account alone, so `not_found` is a missing right and would else begin anew for ever. Only for a
 * row does Meta name something of ours: with -2/2207020 its children expired.
 */
function readMade(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
  children: readonly string[],
  isChild: boolean,
): WireAnswer<Prepared> {
  const read = readAnswer<Prepared>(r, (json) => {
    const id = idOf(at(json, 'id'));
    if (id === null || [...idsOf(t), ...children].includes(id)) return null;
    const values = { ...done.values, files: namesOfFiles(t) };
    return {
      ...done,
      values: isChild ? { ...values, [`child.${children.length}`]: id } : values,
      draftId: isChild ? null : id,
      // Counted from the first container: that one is the first to go.
      keptUntil: done.keptUntil ?? instantOf(msOf(t.now) + KEPT_MS),
    };
  });
  const isRow = !isChild && children.length > 0;
  if (isRow && !read.ok && read.error.code === 'draft_gone') return read;
  return notFoundAs('refused', read);
}

/**
 * The state of the container before it is made public. Only `EXPIRED` says that the container is gone, never
 * an error: a second one would be made for a post that stands there.
 */
function readState(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
  draftId: string,
): WireAnswer<Prepared | WireWait> {
  const read = readAnswer(r, (json) => stateIn(json, draftId));
  if (!read.ok) return questionAs(t.sentAt, read);
  const { state, status } = read.value;
  switch (state) {
    case 'FINISHED':
      return { ok: true, value: { ...done, values: { ...done.values, ready: t.now } } };
    case 'IN_PROGRESS':
      return { ok: true, value: WAIT };
    case 'EXPIRED':
      return failed('not_found', 'draft_gone');
    case 'PUBLISHED':
      // "Ready" would lead to a second publishing.
      return failed('unclear', 'already_public');
    case 'ERROR':
      // Made anew by itself once, and never after a sending has begun.
      if (MAY_PASS.has(wholeOf(status)) && t.sentAt === null && done.values.again === undefined) {
        const anew = { values: { again: '1' }, draftId: null, addresses: {}, keptUntil: null };
        return { ok: true, value: { kind: 'prepared', ...anew } };
      }
      return failed('refused', codeOfError(status));
    default:
      return failed('unclear', 'unknown');
  }
}

function readLimit(r: WireResponse, t: SendPlan, done: Prepared): WireAnswer<Prepared> {
  const read = readFacts(r, t.account);
  // Asked about the account: no error here speaks of the container.
  if (!read.ok) return questionAs(t.sentAt, read);
  const { perDay, postedToday } = read.value;
  if (perDay === null || postedToday === null) return failed('unclear', 'unknown');
  if (postedToday >= perDay) return failed('later', 'quota');
  return { ok: true, value: { ...done, values: { ...done.values, room: t.now } } };
}

/** The answer to exactly `prepare(t, done)`. */
export function readPrepare(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
): WireAnswer<Prepared | WireWait> {
  let step: Step;
  try {
    step = stepOf(t, done);
  } catch {
    // `prepare` refuses such a pair, so nothing was asked with it.
    return failed('unclear', 'unknown');
  }
  switch (step?.ask) {
    case 'child':
    case 'container':
      return readMade(r, t, done, step.children, step.ask === 'child');
    case 'state':
      return readState(r, t, done, step.draftId);
    case 'limit':
      return readLimit(r, t, done);
    default:
      // Nothing was asked.
      return failed('unclear', 'unknown');
  }
}

/** The container a plan makes public; a TypeError without one. */
function draftOf(t: SendPlan, done: Prepared): string {
  filesOf(t);
  childrenOf(t, done);
  if (done.draftId === null) throw new TypeError('there is no container to publish');
  return done.draftId;
}

export const publish = (t: SendPlan, done: Prepared): WireRequest =>
  post(`/${accountIdOf(t)}/media_publish`, { creation_id: draftOf(t, done) });

/**
 * `config_issue` beside an id names a part that was dropped: "The publish itself succeeded". The answer
 * has no address of the post. `not_found` is `unclear`: it can answer a second publishing whose first one
 * went through, and the state tells a container that expired.
 */
export function readPublish(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
): WireAnswer<PublishAnswer> {
  const read = readAnswer<PublishAnswer>(r, (json) => {
    const id = idOf(at(json, 'id'));
    const known = [...idsOf(t), done.draftId, ...childrenOf(t, done)];
    if (id === null || known.includes(id)) return null;
    return { state: 'published', externalId: id, url: null };
  });
  if (read.ok) return read;
  if (read.error.code !== 'not_ready') return notFoundAs('unclear', read);
  // Whatever wait a header names: after a minute `prepare` asks the state before anything is published.
  const wait = Math.max(read.error.retryAfterMs ?? 0, READY_MS);
  return failed(read.error.class, 'not_ready', wait);
}
