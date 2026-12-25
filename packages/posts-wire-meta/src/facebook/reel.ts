// A Reel on a Page in four requests: `fb.reel.start`, `.upload`, `.status` and `.finish` of
// docs/research/posting-meta.md. Meta fetches the file itself from our signed address. Nothing is public
// before the finish, which is sent as `PUBLISHED` only: no page shows a `DRAFT` finished a second time.
// The video id is what a look asks about afterwards (`look.ts`, with `reelState`).
//
// What stands in `Prepared.values`:
//   files  the `mediaId` of the file, as JSON
//   begun  when the upload could last begin; from a minute on the state is asked before it goes out again
//   sent   '1' once Meta took the upload
//   ready  when the upload was last seen complete and nothing public; asked again after a minute
//   again  '1' once everything was made anew after a failed upload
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
import { accountId, FIELDS } from '../account-of.ts';
import { UPLOAD_HOST } from '../constants.ts';
import { failed, notFoundAs, questionAs, readAnswer } from '../errors.ts';
import { at, idOf, objectIdOf } from '../read.ts';
import { get, post } from '../request.ts';
import { ageOf, msOf } from '../time.ts';
import { checkFiles, namesOfFiles } from './post.ts';

const TOKEN = 'OAuth {{secret:oauthAccessToken}}';
const MINUTE = 60_000;
/** Meta names no rhythm for a Reel; Instagram's is taken. */
const WAIT: WireWait = Object.freeze({ kind: 'wait', ms: MINUTE, most: 5 });
/** From this age on the state is asked again, before the finish and before a repeated upload. */
const ASK_MS = MINUTE;
/** Visible ASCII only, and no user info: the host stands right before the path. */
const UPLOAD_PATH = /^\/[\x21-\x7e]*$/;

/** The one video of a Reel; what no caller may give is refused. */
function videoOf(t: SendPlan): SendMedia & { url: string } {
  const [m, ...more] = t.media;
  const formats: readonly string[] = rulesOf('facebook').video?.formats ?? [];
  if (m === undefined || more.length > 0) throw new TypeError('a Reel is one file');
  if (m.kind !== 'video' || !formats.includes(m.format)) {
    throw new TypeError('a Reel is a video in a format that the network takes');
  }
  if (t.link !== null) throw new TypeError('a Reel has no link');
  if (typeof m.url !== 'string' || m.url === '') throw new TypeError('a video without an address');
  return m as SendMedia & { url: string };
}

/** The video that was begun for this very file. */
function videoId(t: SendPlan, done: Prepared): string {
  const id = idOf(done.draftId);
  if (id === null) throw new TypeError('a video id must be 1 to 20 digits');
  checkFiles(t, done);
  return id;
}

/** An address of the upload host, as Meta hands it out; it is used sign for sign. */
function isUploadAddress(address: unknown): address is string {
  const start = `https://${UPLOAD_HOST}`;
  if (typeof address !== 'string' || !address.startsWith(`${start}/`)) return false;
  return UPLOAD_PATH.test(address.slice(start.length)) && !/\{\{|[\\#]/.test(address);
}

/**
 * The upload of the file by its address. Meta refuses a host whose `robots.txt` keeps
 * `facebookexternalhit/1.1` out (for TPO1 and TPO2). The server fills placeholders in headers, so an
 * address that holds one would hand the token to the file's host.
 */
function upload(address: unknown, file: string): WireRequest {
  if (!isUploadAddress(address)) throw new TypeError('no address of the upload host');
  if (!/^[\x21-\x7e]+$/.test(file) || file.includes('{{')) {
    throw new TypeError('the address of the file cannot stand in a header');
  }
  return {
    method: 'POST',
    url: address,
    headers: { authorization: TOKEN, file_url: file },
    secrets: ['oauthAccessToken'],
    uploadOf: 'reel',
  };
}

/** What `prepareReel` asks for next. */
type Step = { ask: 'begin' } | { ask: 'upload' } | { ask: 'state'; id: string } | null;

function stepOf(t: SendPlan, done: Prepared): Step {
  if (done.draftId === null) return { ask: 'begin' };
  const id = videoId(t, done);
  const { sent, begun, ready } = done.values;
  // A lost upload may have arrived, and a lost finish may have made the Reel public.
  const kept = sent === undefined ? begun : ready;
  if (ageOf(kept, t.now) >= ASK_MS) return { ask: 'state', id };
  return sent === undefined ? { ask: 'upload' } : null;
}

/** `fb.reel.status`, asked before the finish and by a look. */
export const askStatus = (page: string, video: string): WireRequest =>
  get(`/${video}`, { fields: FIELDS.facebook[''].reel }, page);

/** Whether an answer speaks of the video asked about; the state of another one says nothing of ours. */
export function isAbout(json: unknown, video: string): boolean {
  const id = at(json, 'id');
  return id === undefined || idOf(id) === video;
}

/** The next step before the finish; null: the video is ready. */
export function prepareReel(t: SendPlan, done: Prepared): WireRequest | null {
  // First: with a time that `readPrepareReel` cannot read, each call would begin another video.
  msOf(t.now);
  const page = accountId(t.account);
  const video = videoOf(t);
  const step = stepOf(t, done);
  switch (step?.ask) {
    case 'begin':
      return post(`/${page}/video_reels`, { upload_phase: 'start' });
    case 'upload':
      return upload(done.addresses.reel, video.url);
    case 'state':
      return askStatus(page, step.id);
    default:
      return null;
  }
}

type ReelState = {
  /**
   * `unseen`: not public; `working`: Meta is at it; `failed`, `upload_failed` (nothing but the upload
   * failed) and `gone`: it will never be public.
   */
  state: 'public' | 'working' | 'unseen' | 'failed' | 'upload_failed' | 'gone';
  /** Meta has the whole file. */
  uploaded: boolean;
} | null;

const VIDEO_STATUS: ReadonlySet<unknown> = new Set([
  'error',
  'expired',
  'processing',
  'ready',
  'uploading',
  'upload_failed',
  'upload_complete',
]);
/** The table of the page says `completed`, its samples `complete`. */
const PHASE_STATUS: ReadonlySet<unknown> = new Set([
  'completed',
  'complete',
  'error',
  'not_started',
  'in_progress',
]);
const PUBLISH_STATUS: ReadonlySet<unknown> = new Set(['draft', 'error', 'published', 'scheduled']);
const PHASES = ['uploading_phase', 'processing_phase', 'publishing_phase'] as const;

const isComplete = (status: unknown) => status === 'complete' || status === 'completed';

/** Whether an `error` or `errors` of a phase says something. */
function saysSomething(x: unknown): boolean {
  if (typeof x === 'string') return x !== '';
  return typeof x === 'object' && x !== null && Object.keys(x).length > 0;
}

/** What the answer to `?fields=status` says of a Reel; null: nothing that can be relied on. */
export function reelState(json: unknown): ReelState {
  const status = at(json, 'status');
  const video = at(status, 'video_status');
  const phase = (name: (typeof PHASES)[number], member: string) => at(status, name, member);
  const published = phase('publishing_phase', 'publish_status');
  const uploaded =
    isComplete(phase('uploading_phase', 'status')) ||
    video === 'upload_complete' ||
    video === 'ready';
  const is = (state: NonNullable<ReelState>['state']): ReelState => ({ state, uploaded });

  // The order is what counts: the first row that fits.
  if (published === 'published') return is('public');
  const isNamed = (x: unknown, names: ReadonlySet<unknown>) => x === undefined || names.has(x);
  if (!VIDEO_STATUS.has(video)) return null;
  if (!PHASES.every((name) => isNamed(phase(name, 'status'), PHASE_STATUS))) return null;
  if (!isNamed(published, PUBLISH_STATUS)) return null;
  // `gone` and both failures let the caller begin anew, so none is said of a Reel that is on its way to the
  // Page, or of which the answer does not say that nothing was published: it may stand there.
  const publishing = phase('publishing_phase', 'status');
  if (publishing === 'in_progress') return is('working');
  if (isComplete(publishing) && published === undefined) return null;
  const isInError = (name: (typeof PHASES)[number]) =>
    phase(name, 'status') === 'error' ||
    saysSomething(phase(name, 'error')) ||
    saysSomething(phase(name, 'errors'));
  const hasFailed =
    video === 'error' ||
    published === 'error' ||
    isInError('processing_phase') ||
    isInError('publishing_phase');
  if (
    video === 'expired' ||
    hasFailed ||
    video === 'upload_failed' ||
    isInError('uploading_phase')
  ) {
    const isUnpublished =
      publishing === 'not_started' || publishing === 'error' || published === 'error';
    if (!isUnpublished) return null;
    if (video === 'expired') return is('gone');
    return is(hasFailed ? 'failed' : 'upload_failed');
  }
  if (published === 'draft' || published === 'scheduled') return is('unseen');
  if (phase('processing_phase', 'status') === 'in_progress') return is('working');
  if (publishing === 'not_started') return is('unseen');
  return null;
}

const withValues = (done: Prepared, more: Record<string, string>): Prepared => ({
  ...done,
  values: { ...done.values, ...more },
});

/** The video that was just begun. The request names the Page alone, so `not_found` is a missing right. */
function readBegin(r: WireResponse, t: SendPlan, done: Prepared): WireAnswer<Prepared> {
  const read = readAnswer<Prepared>(r, (json) => {
    const id = idOf(at(json, 'video_id'));
    const address = at(json, 'upload_url');
    if (id === null || id === accountId(t.account) || !isUploadAddress(address)) return null;
    // Of an earlier video nothing holds but that it was the one to be made anew.
    const { again } = done.values;
    return {
      ...done,
      values: { ...(again === undefined ? {} : { again }), files: namesOfFiles(t), begun: t.now },
      draftId: id,
      addresses: { reel: address },
      // No page names how long it is kept; `video_status` `expired` tells the end.
      keptUntil: null,
    };
  });
  return notFoundAs('refused', read);
}

/** An unclear upload may have arrived: after a minute `prepareReel` asks the state before the next one. */
function readUpload(r: WireResponse, done: Prepared): WireAnswer<Prepared> {
  const read = notFoundAs(
    'unclear',
    readAnswer<Prepared>(r, (json) =>
      at(json, 'success') === true ? withValues(done, { sent: '1' }) : null,
    ),
  );
  if (read.ok || read.error.class !== 'unclear') return read;
  return failed('unclear', read.error.code, Math.max(read.error.retryAfterMs ?? 0, ASK_MS));
}

/**
 * The answer to the question for the state, before the finish or a repeated upload. An error here never says
 * that the video is gone: it can be a missing right, and a second Reel would stand beside the first.
 */
function readStatus(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
  asked: string,
): WireAnswer<Prepared | WireWait> {
  interface Found {
    found: NonNullable<ReelState>;
    uploading: unknown;
    publishing: unknown;
  }
  const read = readAnswer<Found>(r, (json) => {
    if (!isAbout(json, asked)) return null;
    const found = reelState(json);
    return found === null
      ? null
      : {
          found,
          uploading: at(json, 'status', 'uploading_phase', 'status'),
          publishing: at(json, 'status', 'publishing_phase', 'status'),
        };
  });
  if (!read.ok) return questionAs(t.sentAt, read);
  const { found, uploading, publishing } = read.value;
  switch (found.state) {
    case 'public':
      // "Ready" would lead to a second finish.
      return failed('unclear', 'already_public');
    case 'gone':
      return failed('not_found', 'draft_gone');
    case 'failed':
      return failed('refused', 'media');
    case 'upload_failed':
      // Made anew by itself once, and never after a sending has begun.
      if (t.sentAt === null && done.values.again === undefined) {
        const anew = { values: { again: '1' }, draftId: null, addresses: {}, keptUntil: null };
        return { ok: true, value: { kind: 'prepared', ...anew } };
      }
      return failed('refused', 'upload');
    default:
      // On its way to the Page.
      if (publishing === 'in_progress') return failed('unclear', 'unknown');
      // Once a sending has begun, `working` is no more than `not_yet`, as for the look: the file may be
      // worked on for a finish that was taken, and the answer need not say so.
      if (found.state === 'working' && t.sentAt !== null) return { ok: true, value: WAIT };
      if (found.uploaded) return { ok: true, value: withValues(done, { sent: '1', ready: t.now }) };
      // Meta has nothing of the upload: it goes out once more.
      if (
        done.values.sent === undefined &&
        found.state === 'unseen' &&
        uploading === 'not_started'
      ) {
        return { ok: true, value: withValues(done, { begun: t.now }) };
      }
      return { ok: true, value: WAIT };
  }
}

/** The answer to exactly `prepareReel(t, done)`. */
export function readPrepareReel(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
): WireAnswer<Prepared | WireWait> {
  let step: Step;
  try {
    step = stepOf(t, done);
  } catch {
    // `prepareReel` refuses such a pair, so nothing was asked with it.
    return failed('unclear', 'unknown');
  }
  switch (step?.ask) {
    case 'begin':
      return readBegin(r, t, done);
    case 'upload':
      return readUpload(r, done);
    case 'state':
      return readStatus(r, t, done, step.id);
    default:
      // Nothing was asked.
      return failed('unclear', 'unknown');
  }
}

/**
 * `post_id` as `otherIds`, for the finish and for a look. Without the video's own id and the Page's:
 * comments of the whole Page would else count as those of this Reel.
 */
export function otherIdsIn(json: unknown, video: string, page: string): { otherIds?: string[] } {
  const id = objectIdOf(at(json, 'post_id'));
  return id === null || id === video || id === page ? {} : { otherIds: [id] };
}

export function publishReel(t: SendPlan, done: Prepared): WireRequest {
  const page = accountId(t.account);
  const video = videoOf(t);
  const id = videoId(t, done);
  if (done.values.sent === undefined || done.values.ready === undefined) {
    throw new TypeError('the upload was not seen complete');
  }
  return post(`/${page}/video_reels`, {
    upload_phase: 'finish',
    video_id: id,
    video_state: 'PUBLISHED',
    ...(t.text === '' ? {} : { description: t.text }),
    ...(video.ai ? { is_ai_generated: true } : {}),
  });
}

/**
 * Meta still works on a Reel it has taken: the look finds out. `not_found` is `unclear`: it can answer a
 * second finish whose first one went through.
 */
export function readPublishReel(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
): WireAnswer<PublishAnswer> {
  const read = readAnswer<PublishAnswer>(r, (json) => {
    const id = idOf(done.draftId);
    if (id === null || at(json, 'success') !== true) return null;
    return { state: 'accepted', externalId: id, ...otherIdsIn(json, id, accountId(t.account)) };
  });
  return notFoundAs('unclear', read);
}
