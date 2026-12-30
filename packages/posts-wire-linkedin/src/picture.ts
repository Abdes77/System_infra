// The pictures of a post on their way to LinkedIn, before anything is public (docs/research/
// posting-linkedin.md, `image.*`): for each picture in the order shown an address and its bytes, then one
// question for all of them until every one is ready. What was done stands in `done` alone, so a run that
// stopped goes on from it and uploads nothing twice.
import {
  type PostWire,
  type Prepared,
  rulesOf,
  type SendMedia,
  type SendPlan,
  type WireAnswer,
  type WireRequest,
  type WireResponse,
  type WireWait,
} from '@erp/posts';
import { MAX_ADDRESS, UPLOAD_HOST } from './constants.ts';
import { classify, failed, readAnswer } from './errors.ts';
import { imageUrn, organizationUrn } from './ids.ts';
import { at } from './read.ts';
import { batchGet, list, post, TOKEN, value } from './request.ts';
import { instantOf, linkedInInstant, msOf } from './time.ts';

/** The most bytes of a file in one request, as `wire.ts` allows. */
const MAX_UPLOAD = 6_291_456;
export const DAY = 86_400_000;
/** LinkedIn names no rhythm: two minutes in all. */
const WAIT: WireWait = { kind: 'wait', ms: 5_000, most: 24 };

/** The pictures of a plan, in the order shown; a TypeError for a plan that the rules do not allow. */
export function picturesOf(t: SendPlan): readonly SendMedia[] {
  const rules = rulesOf('linkedin').pictures;
  const formats: readonly string[] = rules?.formats ?? [];
  if (t.media.length > (rules?.max ?? 0)) throw new TypeError('too many files for a post');
  if (t.link !== null && t.media.length > 1) {
    throw new TypeError('a post with a link takes one picture at most');
  }
  for (const { kind, format, bytes } of t.media) {
    if (kind !== 'picture' || !formats.includes(format)) {
      throw new TypeError('a file of a kind or format that cannot be posted');
    }
    if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > MAX_UPLOAD) {
      throw new TypeError(`a file must have 1 to ${MAX_UPLOAD} bytes`);
    }
  }
  return t.media;
}

/** The URN of each picture, as its start told it. */
export function imagesOf(t: SendPlan, done: Prepared): string[] {
  return picturesOf(t).map((_, i) => {
    const urn = imageUrn(done.values[`image.${i}`]);
    if (urn === null) throw new TypeError('a picture has not been uploaded');
    return urn;
  });
}

type Step = { do: 'start' | 'upload'; i: number; picture: SendMedia } | { do: 'status' } | null;

/** What comes next, from the plan and `done` alone. */
function stepOf(t: SendPlan, done: Prepared): Step {
  const pictures = picturesOf(t);
  for (const [i, picture] of pictures.entries()) {
    if (done.values[`sent.${i}`] === '1') continue;
    const hasAddress = done.addresses[`image.${i}`] !== undefined;
    return { do: hasAddress ? 'upload' : 'start', i, picture };
  }
  return pictures.length === 0 || done.values.ready === '1' ? null : { do: 'status' };
}

export const prepare: PostWire['prepare'] = (t, done): WireRequest | null => {
  const step = stepOf(t, done);
  if (step === null) return null;
  if (step.do === 'status') {
    const ids = list(imagesOf(t, done).map(value));
    return batchGet(['rest', 'images'], { ids }, t.account.externalId);
  }
  if (step.do === 'start') {
    const owner = organizationUrn(t.account.externalId);
    return post(
      ['rest', 'images'],
      { initializeUploadRequest: { owner } },
      { query: { action: value('initializeUpload') } },
    );
  }
  const key = `image.${step.i}`;
  return {
    method: 'PUT',
    url: done.addresses[key] as string,
    // The page of the images sends the reader to that of the assets, which asks for the token.
    headers: { authorization: TOKEN },
    bodyOf: { mediaId: step.picture.mediaId, from: 0, to: step.picture.bytes },
    secrets: ['oauthAccessToken'],
    maxRequestBytes: MAX_UPLOAD,
    uploadOf: key,
  };
};

/** `done` with more in it; what stood there stays. */
export const keep = (
  done: Prepared,
  values: Readonly<Record<string, string>>,
  more: Partial<Pick<Prepared, 'addresses' | 'keptUntil'>> = {},
): Prepared => ({ ...done, ...more, values: { ...done.values, ...values } });

/**
 * Whether an address handed out is one of LinkedIn's own for uploads: `https`, its host without user or
 * port, below `/dms-uploads/`. The gate fills placeholders in an address, so it may hold none.
 */
export function isUploadAddress(url: string): boolean {
  const start = `https://${UPLOAD_HOST}/dms-uploads/`;
  if (url.length > MAX_ADDRESS || !url.startsWith(start) || url.length === start.length) {
    return false;
  }
  if (!/^[\x21-\x7e]+$/.test(url) || /[#\\]|\{\{/.test(url)) return false;
  try {
    // `..` in the path, also encoded, would lead out of it.
    return new URL(url).pathname.startsWith('/dms-uploads/');
  } catch {
    return false;
  }
}

function started(r: WireResponse, t: SendPlan, done: Prepared, i: number): WireAnswer<Prepared> {
  const answer = readAnswer(r, 'start', [200], (json) => {
    const image = imageUrn(at(json, 'value', 'image'));
    const url = at(json, 'value', 'uploadUrl');
    if (image === null || typeof url !== 'string' || url === '') return null;
    return { image, url, expires: linkedInInstant(at(json, 'value', 'uploadUrlExpiresAt')) };
  });
  if (!answer.ok) return answer;
  const { image, url, expires } = answer.value;
  if (!isUploadAddress(url)) return failed('unclear', 'strange_address');
  // One picture in two places of the post would stand for a file that is lost.
  if (picturesOf(t).some((_, other) => other !== i && done.values[`image.${other}`] === image)) {
    return failed('unclear', 'strange_answer');
  }
  const until = expires ?? instantOf(msOf(t.now) + DAY);
  // The earliest of the addresses that were handed out, and it stays once set.
  const keptUntil =
    done.keptUntil === null || msOf(until) < msOf(done.keptUntil) ? until : done.keptUntil;
  return {
    ok: true,
    value: keep(
      done,
      { [`image.${i}`]: image },
      { addresses: { ...done.addresses, [`image.${i}`]: url }, keptUntil },
    ),
  };
}

type State = 'ready' | 'waiting' | 'failed' | 'unknown';

/** What LinkedIn says of the picture or the video `urn`; about another one, or in a state nobody named, `unknown`. */
export function stateOf(found: unknown, urn: string): State {
  switch (at(found, 'id') === urn ? at(found, 'status') : undefined) {
    case 'AVAILABLE':
      return 'ready';
    case 'PROCESSING':
    case 'WAITING_UPLOAD':
      return 'waiting';
    case 'PROCESSING_FAILED':
      return 'failed';
    default:
      return 'unknown';
  }
}

/** The answer to the question whether the files of a post are ready: `states` finds what it says of each. */
export function readStates(
  r: WireResponse,
  done: Prepared,
  wait: WireWait,
  states: (json: unknown) => readonly State[],
): WireAnswer<Prepared | WireWait> {
  const answer = readAnswer(r, 'file_state', [200], states);
  if (!answer.ok) return answer;
  if (answer.value.includes('unknown')) return failed('unclear', 'strange_answer');
  if (answer.value.includes('failed')) return failed('refused', 'media');
  if (answer.value.includes('waiting')) return { ok: true, value: wait };
  return { ok: true, value: keep(done, { ready: '1' }) };
}

const asked = (r: WireResponse, t: SendPlan, done: Prepared) =>
  readStates(r, done, WAIT, (json) =>
    imagesOf(t, done).map((urn) =>
      // An entry among the errors is no state, also beside one among the results.
      at(json, 'errors', urn) === undefined ? stateOf(at(json, 'results', urn), urn) : 'unknown',
    ),
  );

export const readPrepare: PostWire['readPrepare'] = (r, t, done) => {
  try {
    const step = stepOf(t, done);
    if (step?.do === 'start') return started(r, t, done, step.i);
    if (step?.do === 'status') return asked(r, t, done);
    if (step?.do === 'upload') {
      const error = classify(r, 'picture_upload');
      if (error !== null) return { ok: false, error };
      return r.status === 201
        ? { ok: true, value: keep(done, { [`sent.${step.i}`]: '1' }) }
        : failed('unclear', 'unclear');
    }
  } catch {
    // A plan or a `done` that no request can have been made with: a reader never throws.
  }
  return failed('unclear', 'unclear');
};
