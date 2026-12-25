// A Reel on a Page in four requests: `fb.reel.start`, `.upload`, `.status` and `.finish` of
// docs/research/posting-meta.md. Meta fetches the file itself from our signed address. Nothing is public
// before the finish, which is sent as `PUBLISHED` only: no page shows a `DRAFT` finished a second time.
// The video id is what a look asks about afterwards (track step TPO10S08, with `reelState`).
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
import { UPLOAD_HOST } from '../constants.ts';
import { failed, readAnswer } from '../errors.ts';
import { at, idOf, objectIdOf } from '../read.ts';
import { get, post } from '../request.ts';
import { pageOfPlan } from './post.ts';

const TOKEN = 'OAuth {{secret:oauthAccessToken}}';
/** Meta names no rhythm for a Reel; Instagram's is taken. */
const WAIT: WireWait = Object.freeze({ kind: 'wait', ms: 60_000, most: 5 });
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

function videoId(done: Prepared): string {
  const id = idOf(done.draftId);
  if (id === null) throw new TypeError('a video id must be 1 to 20 digits');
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

/** The next step before the finish; null: the video is ready. */
export function prepareReel(t: SendPlan, done: Prepared): WireRequest | null {
  const page = pageOfPlan(t);
  const video = videoOf(t);
  if (done.draftId === null) return post(`/${page}/video_reels`, { upload_phase: 'start' });
  const id = videoId(done);
  if (done.values.sent === undefined) return upload(done.addresses.reel, video.url);
  if (done.values.ready === undefined) return get(`/${id}`, { fields: 'status' }, page);
  return null;
}

export type ReelState = {
  /** `unseen`: not public; `working`: Meta is at it; `failed` and `gone`: it will never be public. */
  state: 'public' | 'working' | 'unseen' | 'failed' | 'gone';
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
  // `gone` and `failed` let the caller begin anew, so neither is said of a Reel that is on its way to the
  // Page, or whose publishing is done without a word on how it ended: it may stand there.
  const publishing = phase('publishing_phase', 'status');
  if (publishing === 'in_progress') return is('working');
  if (isComplete(publishing) && published === undefined) return null;
  if (video === 'expired') return is('gone');
  const hasFailed = PHASES.some(
    (name) =>
      phase(name, 'status') === 'error' ||
      saysSomething(phase(name, 'error')) ||
      saysSomething(phase(name, 'errors')),
  );
  if (video === 'error' || video === 'upload_failed' || hasFailed || published === 'error') {
    return is('failed');
  }
  if (published === 'draft' || published === 'scheduled') return is('unseen');
  if (phase('processing_phase', 'status') === 'in_progress') return is('working');
  if (publishing === 'not_started') return is('unseen');
  return null;
}

/** The answer to the question for the state, before the finish. */
function readStatus(r: WireResponse, done: Prepared): WireAnswer<Prepared | WireWait> {
  const read = readAnswer<{ found: ReelState; isPublishing: boolean }>(r, (json) => ({
    found: reelState(json),
    isPublishing: at(json, 'status', 'publishing_phase', 'status') === 'in_progress',
  }));
  if (!read.ok) return read;
  const { found, isPublishing } = read.value;
  if (found?.state === 'gone') return failed('not_found', 'draft_gone');
  if (found?.state === 'failed') return failed('refused', 'media');
  // Public already, or on the way: "ready" would lead to a second finish.
  if (found === null || found.state === 'public' || (found.state === 'working' && isPublishing)) {
    return failed('unclear', 'unknown');
  }
  if (!found.uploaded) return { ok: true, value: WAIT };
  return { ok: true, value: { ...done, values: { ...done.values, ready: '1' } } };
}

/** The answer to exactly `prepareReel(t, done)`. */
export function readPrepareReel(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
): WireAnswer<Prepared | WireWait> {
  if (done.draftId === null) {
    return readAnswer<Prepared>(r, (json) => {
      const id = idOf(at(json, 'video_id'));
      const address = at(json, 'upload_url');
      if (id === null || id === pageOfPlan(t) || !isUploadAddress(address)) return null;
      // No page names how long it is kept; `video_status` `expired` tells the end.
      return { ...done, draftId: id, addresses: { reel: address }, keptUntil: null };
    });
  }
  if (done.values.sent === undefined) {
    return readAnswer<Prepared>(r, (json) =>
      at(json, 'success') === true ? { ...done, values: { ...done.values, sent: '1' } } : null,
    );
  }
  return readStatus(r, done);
}

export function publishReel(t: SendPlan, done: Prepared): WireRequest {
  const page = pageOfPlan(t);
  const video = videoOf(t);
  return post(`/${page}/video_reels`, {
    upload_phase: 'finish',
    video_id: videoId(done),
    video_state: 'PUBLISHED',
    ...(t.text === '' ? {} : { description: t.text }),
    ...(video.ai ? { is_ai_generated: true } : {}),
  });
}

/** Meta still works on a Reel it has taken: the look finds out. */
export function readPublishReel(r: WireResponse, done: Prepared): WireAnswer<PublishAnswer> {
  return readAnswer<PublishAnswer>(r, (json) => {
    const id = idOf(done.draftId);
    if (id === null || at(json, 'success') !== true) return null;
    const postId = objectIdOf(at(json, 'post_id'));
    const others = postId === null || postId === id ? {} : { otherIds: [postId] };
    return { state: 'accepted', externalId: id, ...others };
  });
}
