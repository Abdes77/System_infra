// Pictures and videos at the small LinkedIn (docs/research/posting-linkedin.md, "image.*" and "video.*"). A
// start says only whose file it will be; whose bytes came shows at the upload, and only then is there a file
// at the pretended network. It alone says what is whole and ready: a file without its bytes never is.
import type { MediaPart, SendMedia, WireRequest } from '@erp/posts';
import {
  badField,
  badQuery,
  forbidden,
  no,
  noToken,
  Refused,
  type Said,
  signedOut,
  unknown,
  waiting,
} from './answers.ts';
import { type Asked, bodyOf, idOf, isBag, isSigned, only, UPLOADS, wordsIn } from './asked.ts';
import type { Bag, Turn } from './turn.ts';

const DAY = 86_400_000;
const PART = 4_194_304;
/** "Between 75kb and 500MB". */
const VIDEO_BYTES = [75_000, 500_000_000] as const;

interface Asset {
  kind: 'image' | 'video';
  urn: string;
  owner: string;
  /** One for a picture, one for each part of a video. */
  urls: string[];
  /** Until when the addresses take anything. */
  until: number;
  /** Told at the start of a video; of a picture known from its bytes. */
  bytes: number | null;
  /** Our file, as the first upload named it, and the network's for it. */
  mediaId: string | null;
  file: { id: string; address: string } | null;
  /** The marks handed out for each part. */
  etags: string[][];
  token: string;
  /** From when on a video is put together; null: nobody asked for it. */
  finished: number | null;
  /** When it was first known to be whole. */
  whole: number | null;
  isBroken: boolean;
}
type State = 'WAITING_UPLOAD' | 'PROCESSING' | 'PROCESSING_FAILED' | 'AVAILABLE';

export interface Uploads {
  /** null: no request for a file. */
  answer(turn: Turn, asked: Asked): Said | null;
  /** The bytes that arrive at an address handed out. */
  take(turn: Turn, r: WireRequest): Said;
  /** The network's id of a file a post names, once LinkedIn would show it. */
  fileFor(turn: Turn, urn: string, owner: string): string;
  mediaIdOf(urn: string): string | null;
}

export function uploadsOf(files: readonly SendMedia[], picturesTakeMs: number): Uploads {
  const assets = new Map<string, Asset>();
  let count = 0;

  const start = (turn: Turn, asked: Asked, kind: Asset['kind']): Said => {
    const { initializeUploadRequest: told, ...more } = bodyOf(asked);
    if (!isBag(told) || Object.keys(more).length > 0) throw no(400, 'Bad Request');
    const {
      owner,
      fileSizeBytes: bytes = null,
      uploadCaptions = false,
      uploadThumbnail = false,
      ...others
    } = told;
    if (Object.keys(others).length > 0 || uploadCaptions || uploadThumbnail) {
      throw badField('initializeUploadRequest');
    }
    const account = idOf(owner, 'organization');
    if (account === null) throw badField('owner');
    const [least, most] = VIDEO_BYTES;
    const isSized = typeof bytes === 'number' && bytes >= least && bytes <= most;
    if (kind === 'video' ? !isSized : bytes !== null) throw badField('fileSizeBytes');
    turn.ask('GET', 'facts', { account });
    count += 1;
    const code = `F1LE${count}`;
    const parts = kind === 'video' ? Math.ceil(Number(bytes) / PART) : 1;
    const urls = Array.from({ length: parts }, (_, i) =>
      kind === 'video'
        ? `https://${UPLOADS}/dms-uploads/${code}/uploadedVideo?sau=S1GN${count}x${i}`
        : `https://${UPLOADS}/dms-uploads/${code}/uploaded-image/0?ut=S1GN${count}`,
    );
    // "Typically URLs expire 30 days from the time an upload is initialized"; of pictures no page says it.
    const until = turn.now + (kind === 'video' ? 30 : 1) * DAY;
    const urn = `urn:li:${kind}:${code}`;
    const uploadToken = kind === 'video' ? `T0KEN${count}` : '';
    const asset: Asset = {
      kind,
      urn,
      owner: account,
      urls,
      until,
      bytes: bytes as number | null,
      mediaId: null,
      file: null,
      etags: urls.map(() => []),
      token: uploadToken,
      finished: null,
      whole: null,
      isBroken: false,
    };
    turn.own(() => assets.set(urn, asset));
    if (kind === 'image') {
      const value = { uploadUrlExpiresAt: until, uploadUrl: urls[0], image: urn };
      return { status: 200, body: { value } };
    }
    const uploadInstructions = urls.map((uploadUrl, i) => ({
      uploadUrl,
      // As in the sample of the page: also behind the end of a file that is shorter.
      firstByte: i * PART,
      lastByte: (i + 1) * PART - 1,
    }));
    const value = { uploadUrlsExpireAt: until, video: urn, uploadInstructions, uploadToken };
    return { status: 200, body: { value } };
  };

  /** The network's file for these bytes. What it refuses, LinkedIn's table of uploads names. */
  const fileOf = (turn: Turn, asset: Asset, mediaId: string) => {
    if (asset.file !== null) return asset.file;
    const file = files.find((one) => one.mediaId === mediaId);
    if (file === undefined) throw no(422, 'The file cannot be processed', 'UNPROCESSABLE_ENTITY');
    try {
      const made = turn.ask(
        'POST',
        'files',
        { account: asset.owner },
        {
          // The URN tells the files apart; which of ours it was stands in `mediaId`.
          name: asset.urn,
          kind: file.kind,
          format: file.format,
          codec: file.codec ?? null,
          width: file.width,
          height: file.height,
          bytes: file.bytes,
          seconds: file.seconds,
          // Comes with the post.
          alt: '',
          ai: null,
          url: null,
        },
      );
      asset.mediaId = mediaId;
      asset.file = { id: String(made.id), address: String(made.address) };
      return asset.file;
    } catch (error) {
      if (error instanceof Refused && error.said.status === 400) {
        throw no(422, 'The file cannot be processed', 'UNPROCESSABLE_ENTITY');
      }
      throw error;
    }
  };

  /** Hands the bytes on. Any that are not those of this address are of no use to LinkedIn. */
  const put = (turn: Turn, asset: Asset, part: number, { mediaId, from, to }: MediaPart): void => {
    const file = fileOf(turn, asset, mediaId);
    const kept = files.find((one) => one.mediaId === mediaId);
    const total = asset.bytes ?? kept?.bytes ?? 0;
    const isRight =
      asset.mediaId === mediaId &&
      kept?.bytes === total &&
      kept.kind === (asset.kind === 'video' ? 'video' : 'picture') &&
      from === part * PART &&
      to === (asset.kind === 'video' ? Math.min(total, from + PART) : total);
    if (!isRight) {
      asset.isBroken = true;
      throw no(422, 'The file cannot be processed', 'UNPROCESSABLE_ENTITY');
    }
    turn.actWith({
      method: 'PUT',
      url: file.address,
      headers: { 'content-range': `bytes ${from}-${to - 1}/${total}` },
      bodyOf: { mediaId: asset.urn, from, to },
      secrets: [],
      uploadOf: 'file',
    });
  };

  const take = (turn: Turn, r: WireRequest): Said => {
    const asset = [...assets.values()].find(({ urls }) => urls.includes(r.url));
    if (asset === undefined || r.method !== 'PUT') throw unknown('an address nobody handed out');
    const { bodyOf: bytes } = r;
    if (bytes === undefined || r.body !== undefined || bytes.before || bytes.after) {
      throw no(400, 'The request is malformed', 'INVALID_REQUEST');
    }
    if (asset.kind === 'image') {
      // "The upload call requires a valid OAuth token … different than the upload video call".
      if (!isSigned(r)) throw noToken();
      turn.ask('GET', 'facts', { account: asset.owner });
      if (turn.now >= asset.until) throw signedOut();
      put(turn, asset, 0, bytes);
      return { status: 201 };
    }
    const names = Object.keys(r.headers).map((name) => name.toLowerCase());
    if (names.includes('authorization')) throw no(400, 'No token is taken', 'INVALID_REQUEST');
    if (r.headers['content-type'] !== 'application/octet-stream') {
      throw no(415, 'Unsupported media type', 'UNSUPPORTED_MEDIA_TYPE');
    }
    if (turn.now >= asset.until) throw no(401, 'The upload URL is expired');
    const part = asset.urls.indexOf(r.url);
    put(turn, asset, part, bytes);
    const marks = asset.etags[part] ?? [];
    const etag = `/ambry-videoei/signedId/${idOf(asset.urn, 'video')}p${part}t${marks.length}.bin`;
    marks.push(etag);
    return { status: 200, headers: { etag } };
  };

  const finish = (turn: Turn, asked: Asked): Said => {
    const { finalizeUploadRequest: told, ...more } = bodyOf(asked);
    if (!isBag(told) || Object.keys(more).length > 0) throw no(400, 'Bad Request');
    const asset = assets.get(String(told.video));
    if (asset?.kind !== 'video') throw no(400, 'This Video ID is invalid', 'INVALID_VIDEO_ID');
    turn.ask('GET', 'facts', { account: asset.owner });
    const marks = told.uploadedPartIds;
    // "The order needs to be the same as the order of parts in the upload instructions."
    const isWhole =
      Array.isArray(marks) &&
      marks.length === asset.etags.length &&
      asset.etags.every((own, i) => own.includes(String(marks[i])));
    if (!isWhole || told.uploadToken !== asset.token) throw waiting();
    turn.own((at) => {
      asset.finished ??= at;
    });
    return { status: 200 };
  };

  const stateOf = (turn: Turn, asset: Asset): State => {
    if (asset.isBroken) return 'PROCESSING_FAILED';
    const isFinished = asset.kind === 'image' || (asset.finished ?? Infinity) <= turn.now;
    if (asset.file === null || !isFinished) return 'WAITING_UPLOAD';
    const { state } = turn.act('GET', `files/${asset.file.id}/ready`, { account: asset.owner });
    if (state === 'uploading') return 'WAITING_UPLOAD';
    asset.whole ??= turn.now;
    const isAtWork = asset.kind === 'image' && turn.now < asset.whole + picturesTakeMs;
    return state === 'ready' && !isAtWork ? 'AVAILABLE' : 'PROCESSING';
  };
  const shown = (turn: Turn, asset: Asset): Bag => {
    turn.ask('GET', 'facts', { account: asset.owner });
    const { urn, owner, kind } = asset;
    const status = stateOf(turn, asset);
    const film = { duration: 20_000, aspectRatioWidth: 9, aspectRatioHeight: 16 };
    const told = kind === 'video' && status === 'AVAILABLE' ? film : {};
    return { id: urn, owner: `urn:li:organization:${owner}`, status, ...told };
  };

  const one = (turn: Turn, urn: string, kind: Asset['kind']): Said => {
    const asset = assets.get(urn);
    if (idOf(urn, kind) === null) throw no(400, `${urn} is no ${kind}`, 'INVALID_URN_TYPE');
    // The images page tells a missing picture by 400, the videos page a missing video by 404.
    if (asset === undefined) {
      turn.ask('GET', 'accounts', {});
      throw no(kind === 'image' ? 400 : 404, 'Could not find entity', 'NOT_FOUND');
    }
    return { status: 200, body: shown(turn, asset) };
  };
  const many = (turn: Turn, asked: Asked, kind: Asset['kind']): Said => {
    only(asked, ['ids']);
    const results: Bag = {};
    const statuses: Bag = {};
    const errors: Bag = {};
    const urns = wordsIn(asked, 'ids');
    if (urns.length === 0) throw badQuery();
    turn.ask('GET', 'accounts', {});
    for (const urn of urns) {
      const asset = assets.get(urn);
      statuses[urn] = asset?.kind === kind ? 200 : 404;
      if (asset?.kind === kind) results[urn] = shown(turn, asset);
      else errors[urn] = { message: 'Could not find entity', status: 404, code: 'NOT_FOUND' };
    }
    return { status: 200, body: { results, statuses, errors } };
  };

  return {
    take,
    mediaIdOf: (urn) => assets.get(urn)?.mediaId ?? null,
    answer(turn, asked) {
      const { method, resource, keys, query, header } = asked;
      if (resource !== 'images' && resource !== 'videos') return null;
      const kind = resource === 'images' ? 'image' : 'video';
      const [urn, ...rest] = keys;
      if (rest.length > 0) throw unknown('a longer path');
      if (method === 'POST' && urn === undefined) {
        only(asked, ['action']);
        const action = query.get('action');
        if (action === 'initializeUpload') return start(turn, asked, kind);
        if (action === 'finalizeUpload' && kind === 'video') return finish(turn, asked);
      }
      if (method !== 'GET') throw unknown(`${method} ${resource}`);
      const way = header('x-restli-method');
      if (way !== null && way !== (urn === undefined ? 'BATCH_GET' : 'GET')) throw badQuery();
      if (urn === undefined) return many(turn, asked, kind);
      only(asked, []);
      return one(turn, urn, kind);
    },
    fileFor(turn, urn, owner) {
      const asset = assets.get(urn);
      if (asset === undefined) throw badField('content');
      if (asset.owner !== owner) throw forbidden(asset.kind);
      // Asked beside the post, for the fault is for the post.
      if (asset.file === null) throw waiting();
      const { state } = turn.ask('GET', `files/${asset.file.id}/ready`, { account: owner });
      const isFinished = asset.kind === 'image' || (asset.finished ?? Infinity) <= turn.now;
      const isAtWork =
        asset.kind === 'image' && turn.now < (asset.whole ?? Infinity) + picturesTakeMs;
      if (state !== 'ready' || !isFinished || isAtWork || asset.isBroken) throw waiting();
      return asset.file.id;
    },
  };
}
