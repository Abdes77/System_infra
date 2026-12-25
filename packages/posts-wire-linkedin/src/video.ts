// A video on its way to LinkedIn, before anything is public (docs/research/posting-linkedin.md,
// `video.*`): one address for each part, the parts one after the other, then they are put together and
// LinkedIn is asked until the video is ready. What was done stands in `done` alone, so a run that stopped
// goes on from it and uploads no part twice. The ends of a part are counted as `MediaPart` counts them:
// the first byte, and the one after the last; LinkedIn's `lastByte` is the last one itself.
import type {
  PostWire,
  Prepared,
  SendMedia,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
  WireWait,
} from '@erp/posts';
import { classify, failed, readAnswer } from './errors.ts';
import { organizationUrn, videoUrn } from './ids.ts';
import { readJson } from './json.ts';
import { DAY, isUploadAddress, keep } from './picture.ts';
import { at, textOf, wholeOf } from './read.ts';
import { get, post, value } from './request.ts';
import { instantOf, linkedInInstant, msOf } from './time.ts';

/** The most bytes LinkedIn puts in one part. */
const MAX_PART = 4_194_304;
/** Our care: 64 parts are 256 MB, far over a file we store, and their ids fit one body. */
const MAX_PARTS = 64;
const MAX_ETAG = 2_000;
const MAX_TOKEN = 8_000;
const WAIT: WireWait = { kind: 'wait', ms: 15_000, most: 40 };

export const isVideo = (t: SendPlan): boolean => t.media[0]?.kind === 'video';

/** The one video of a plan; a TypeError for a plan that no caller may give. */
export function videoOf(t: SendPlan): SendMedia {
  const [video, ...more] = t.media;
  if (video === undefined || more.length > 0 || video.kind !== 'video' || video.format !== 'mp4') {
    throw new TypeError('a video is posted alone and as mp4');
  }
  if (!Number.isSafeInteger(video.bytes) || video.bytes < 1) {
    throw new TypeError('a video must have bytes');
  }
  // Rule `in_text`; asked here, so that no byte is sent for a post that cannot go out.
  if (t.link !== null) throw new TypeError('the link of a post with a video stands in its text');
  return video;
}

type Step = { do: 'start' } | { do: 'part'; i: number } | { do: 'finish' | 'status' } | null;

/** How many parts the start named. */
function partsIn(done: Prepared): number {
  let count = 0;
  while (done.values[`from.${count}`] !== undefined) count += 1;
  return count;
}

/** What comes next, from `done` alone. */
function stepOf(done: Prepared): Step {
  if (done.values.video === undefined) return { do: 'start' };
  for (let i = 0; i < partsIn(done); i += 1) {
    if (done.values[`etag.${i}`] === undefined) return { do: 'part', i };
  }
  if (done.values.whole !== '1') return { do: 'finish' };
  return done.values.ready === '1' ? null : { do: 'status' };
}

/** The URN of the video, as the start told it. */
function urnOf(done: Prepared): string {
  const urn = videoUrn(done.values.video);
  if (urn === null || partsIn(done) === 0) throw new TypeError('the video has not been started');
  return urn;
}

function partRequest(video: SendMedia, done: Prepared, i: number): WireRequest {
  const key = `part.${i}`;
  const url = done.addresses[key];
  const from = wholeOf(done.values[`from.${i}`]);
  const to = wholeOf(done.values[`to.${i}`]);
  if (url === undefined || from === null || to === null) {
    throw new TypeError('a part of the video has no address or ends');
  }
  return {
    method: 'PUT',
    url,
    // No token: the address alone lets the part in.
    headers: { 'content-type': 'application/octet-stream' },
    bodyOf: { mediaId: video.mediaId, from, to },
    secrets: [],
    maxRequestBytes: MAX_PART,
    uploadOf: key,
  };
}

export const prepareVideo: PostWire['prepare'] = (t, done): WireRequest | null => {
  const video = videoOf(t);
  const step = stepOf(done);
  if (step === null) return null;
  const account = t.account.externalId;
  if (step.do === 'start') {
    return post(
      ['rest', 'videos'],
      {
        initializeUploadRequest: {
          owner: organizationUrn(account),
          fileSizeBytes: video.bytes,
          uploadCaptions: false,
          uploadThumbnail: false,
        },
      },
      { query: { action: value('initializeUpload') } },
    );
  }
  if (step.do === 'part') return partRequest(video, done, step.i);
  const urn = urnOf(done);
  if (step.do === 'status') return get(['rest', 'videos', value(urn)], {}, account);
  const uploadedPartIds = Array.from({ length: partsIn(done) }, (_, i) => done.values[`etag.${i}`]);
  return post(
    ['rest', 'videos'],
    { finalizeUploadRequest: { video: urn, uploadToken: done.values.token, uploadedPartIds } },
    { account, query: { action: value('finalizeUpload') } },
  );
};

interface Part {
  url: string;
  from: number;
  to: number;
}

/**
 * The parts of a file of `bytes` bytes: from 0, without gap or overlap, to its end. LinkedIn's own sample
 * names a `lastByte` behind the end of a small file. A string is the code of what is wrong.
 */
function partsOf(
  instructions: unknown,
  bytes: number,
): Part[] | 'strange_answer' | 'strange_address' {
  if (!Array.isArray(instructions) || instructions.length > MAX_PARTS) return 'strange_answer';
  const parts: Part[] = [];
  let end = 0;
  for (const instruction of instructions) {
    const url = at(instruction, 'uploadUrl');
    const first = wholeOf(at(instruction, 'firstByte'));
    const last = wholeOf(at(instruction, 'lastByte'));
    if (typeof url !== 'string' || url === '' || first !== end || last === null) {
      return 'strange_answer';
    }
    const to = Math.min(last + 1, bytes);
    if (to <= first || to - first > MAX_PART) return 'strange_answer';
    if (!isUploadAddress(url)) return 'strange_address';
    parts.push({ url, from: first, to });
    end = to;
  }
  // No part at all ends at 0.
  return end === bytes ? parts : 'strange_answer';
}

function started(r: WireResponse, t: SendPlan, done: Prepared): WireAnswer<Prepared> {
  const answer = readAnswer(r, 'start', [200], (json) => {
    const video = videoUrn(at(json, 'value', 'video'));
    const token = at(json, 'value', 'uploadToken');
    // It may be empty, which is a value.
    if (video === null || typeof token !== 'string' || token.length > MAX_TOKEN) return null;
    return {
      video,
      token: textOf(token) ?? '',
      instructions: at(json, 'value', 'uploadInstructions'),
      expires: linkedInInstant(at(json, 'value', 'uploadUrlsExpireAt')),
    };
  });
  if (!answer.ok) return answer;
  const { video, token, instructions, expires } = answer.value;
  const parts = partsOf(instructions, videoOf(t).bytes);
  if (typeof parts === 'string') return failed('unclear', parts);
  const values: Record<string, string> = { video, token };
  const addresses: Record<string, string> = { ...done.addresses };
  parts.forEach(({ url, from, to }, i) => {
    values[`from.${i}`] = String(from);
    values[`to.${i}`] = String(to);
    addresses[`part.${i}`] = url;
  });
  const keptUntil = expires ?? instantOf(msOf(t.now) + DAY);
  return { ok: true, value: keep(done, values, { addresses, keptUntil }) };
}

function uploaded(r: WireResponse, done: Prepared, i: number): WireAnswer<Prepared> {
  const error = classify(r, 'part_upload');
  if (error !== null) return { ok: false, error };
  const sent = r.headers.etag ?? '';
  const bare = /^"(.*)"$/s.exec(sent)?.[1] ?? sent;
  const etag = bare.length > MAX_ETAG ? null : textOf(bare);
  return r.status === 200 && etag !== null
    ? { ok: true, value: keep(done, { [`etag.${i}`]: etag }) }
    : failed('unclear', 'unclear');
}

/** The page promises a status and shows no body; the question after it is the proof. */
function finished(r: WireResponse, done: Prepared): WireAnswer<Prepared> {
  const error = classify(r, 'part_finish');
  if (error !== null) return { ok: false, error };
  const whole = r.status === 200 && (r.body.length === 0 || readJson(r.body) !== undefined);
  return whole ? { ok: true, value: keep(done, { whole: '1' }) } : failed('unclear', 'unclear');
}

function asked(r: WireResponse, done: Prepared): WireAnswer<Prepared | WireWait> {
  const urn = urnOf(done);
  const answer = readAnswer(r, 'file_state', [200], (json) => ({
    state: at(json, 'id') === urn ? at(json, 'status') : undefined,
  }));
  if (!answer.ok) return answer;
  switch (answer.value.state) {
    case 'AVAILABLE':
      return { ok: true, value: keep(done, { ready: '1' }) };
    case 'PROCESSING':
    case 'WAITING_UPLOAD':
      return { ok: true, value: WAIT };
    case 'PROCESSING_FAILED':
      return failed('refused', 'media');
    default:
      return failed('unclear', 'strange_answer');
  }
}

export const readVideo: PostWire['readPrepare'] = (r, t, done) => {
  try {
    videoOf(t);
    const step = stepOf(done);
    if (step?.do === 'start') return started(r, t, done);
    if (step?.do === 'part') return uploaded(r, done, step.i);
    if (step?.do === 'finish') return finished(r, done);
    if (step?.do === 'status') return asked(r, done);
  } catch {
    // A plan or a `done` that no request can have been made with: a reader never throws.
  }
  return failed('unclear', 'unclear');
};
