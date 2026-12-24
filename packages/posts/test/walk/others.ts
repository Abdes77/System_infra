// YouTube (a session address, parts, a private video, then public), TikTok (the last part makes it public,
// `publish_id` is what a look asks about) and X (a picture in a form, then the post with a key).
import type { LookAnswer, Prepared, SendPlan, WireRequest, WireResponse } from '../../src/wire.ts';
import {
  accountIn,
  at,
  first,
  get,
  keep,
  plainError,
  read,
  type Sample,
  send,
  unclear,
  upload,
  value,
  word,
} from './frame.ts';

const errorOf = (r: WireResponse) =>
  plainError(r, (body) => (at(body, 'error') === undefined ? null : 'not_taken'));
const NOTHING = /(?!)/;

const YT = 'https://www.googleapis.com';
const YT_PART = 19 * 262_144;
export const youtube: Sample = {
  network: 'youtube',
  hosts: ['www.googleapis.com'],
  uploadHosts: ['www.googleapis.com'],
  // 308 is the success of a part.
  errorOf: (r) => (r.status === 308 ? null : errorOf(r)),
  accountOf: (r) => accountIn(r, NOTHING),
  prepare(t, done) {
    if (done.draftId !== null) return null;
    const m = first(t);
    if (done.addresses.video === undefined) {
      const about = {
        snippet: { title: t.title, description: t.text },
        status: { privacyStatus: 'private', containsSyntheticMedia: m.ai },
      };
      return send(
        `${YT}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
        about,
        t.account.externalId,
      );
    }
    const from = Number(done.values.sent ?? 0);
    const to = Math.min(m.bytes, from + YT_PART);
    const range = { 'content-range': `bytes ${from}-${to - 1}/${m.bytes}` };
    return upload(done, 'video', { mediaId: m.mediaId, from, to }, range);
  },
  readPrepare(r, _t, done) {
    if (r.status === 308 && done.addresses.video !== undefined) {
      const last = /^bytes=0-([0-9]+)$/.exec(r.headers.range ?? '')?.[1];
      return last === undefined ? unclear : keep(done, { values: { sent: `${Number(last) + 1}` } });
    }
    const error = errorOf(r);
    if (error) return { ok: false, error };
    if (done.addresses.video === undefined) {
      const address = word(r.headers.location);
      return address === null ? unclear : keep(done, { addresses: { video: address } });
    }
    const id = word(at(read(r), 'id'));
    return id === null ? unclear : keep(done, { draftId: id });
  },
  publish: (t, done) => ({
    ...send(
      `${YT}/youtube/v3/videos?part=status`,
      // A changed part is written whole: what is left out is lost, the mark for AI too.
      {
        id: done.draftId,
        status: { privacyStatus: 'public', containsSyntheticMedia: first(t).ai },
      },
      t.account.externalId,
    ),
    method: 'PUT',
  }),
  readPublish(r, _t, done) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const body = read(r);
    if (at(body, 'id') !== done.draftId || at(body, 'status', 'privacyStatus') !== 'public') {
      return unclear;
    }
    const url = `https://www.youtube.com/watch?v=${done.draftId}`;
    return value({ state: 'published', externalId: done.draftId ?? '', url });
  },
  look: (t, done) =>
    get(`${YT}/youtube/v3/videos?part=status&id=${done.draftId}`, t.account.externalId),
  readLook(r, _t, done) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const list = at(read(r), 'items');
    // An empty list may be a deleted video or another person's token: nobody can say.
    if (!Array.isArray(list) || list.length === 0) return unclear;
    const url = `https://www.youtube.com/watch?v=${done.draftId}`;
    const states: Record<string, LookAnswer> = {
      public: { state: 'published', externalId: done.draftId, url },
      private: { state: 'not_public' },
    };
    const said = word(at(list[0], 'status', 'privacyStatus'));
    return said !== null && Object.hasOwn(states, said)
      ? value(states[said] as LookAnswer)
      : unclear;
  },
};

const TT = 'https://open.tiktokapis.com/v2/post/publish';
/** The fewest equal parts, the rest in the last one. */
const partsOf = (bytes: number) => Math.max(1, Math.floor(bytes / 5_000_000));
function ttPart(t: SendPlan, done: Prepared, i: number): WireRequest {
  const m = first(t);
  const n = partsOf(m.bytes);
  const size = Math.floor(m.bytes / n);
  const to = i === n - 1 ? m.bytes : (i + 1) * size;
  const range = { 'content-range': `bytes ${i * size}-${to - 1}/${m.bytes}` };
  return upload(done, 'video', { mediaId: m.mediaId, from: i * size, to }, range);
}
/** Its refusals come with 200 and a code in the body. */
const ttError = (r: WireResponse) => {
  const code = word(at(read(r), 'error', 'code'));
  if (r.status === 200 && code !== null && code !== 'ok') {
    return { class: 'refused', code: 'not_taken', retryAfterMs: null } as const;
  }
  return errorOf(r);
};
export const tiktok: Sample = {
  network: 'tiktok',
  hosts: ['open.tiktokapis.com'],
  uploadHosts: ['open-upload.tiktokapis.com'],
  errorOf: ttError,
  accountOf: (r) => accountIn(r, NOTHING),
  prepare(t, done) {
    if (done.draftId === null) {
      const about = { title: t.text, privacy_level: t.options.visibility, is_aigc: first(t).ai };
      return send(`${TT}/video/init/`, { post_info: about }, t.account.externalId);
    }
    const sent = Number(done.values.sent ?? 0);
    return sent < partsOf(first(t).bytes) - 1 ? ttPart(t, done, sent) : null;
  },
  readPrepare(r, _t, done) {
    const error = ttError(r);
    if (error) return { ok: false, error };
    if (done.draftId === null) {
      const id = word(at(read(r), 'data', 'publish_id'));
      const address = word(at(read(r), 'data', 'upload_url'));
      if (id === null || address === null) return unclear;
      return keep(done, { draftId: id, addresses: { video: address } });
    }
    if (r.status !== 206) return unclear;
    return keep(done, { values: { sent: `${Number(done.values.sent ?? 0) + 1}` } });
  },
  publish: (t, done) => ttPart(t, done, partsOf(first(t).bytes) - 1),
  readPublish(r, _t, done) {
    const error = ttError(r);
    if (error) return { ok: false, error };
    return r.status === 201 ? value({ state: 'accepted', externalId: done.draftId }) : unclear;
  },
  look: (t, done) =>
    send(`${TT}/status/fetch/`, { publish_id: done.draftId }, t.account.externalId),
  readLook(r) {
    const error = ttError(r);
    if (error) return { ok: false, error };
    const body = read(r);
    const id = at(body, 'data', 'publicaly_available_post_id', 0);
    const states: Record<string, LookAnswer> = {
      // Public, and the id may be missing.
      PUBLISH_COMPLETE: {
        state: 'published',
        externalId: id === undefined ? null : String(id),
        url: null,
      },
      PROCESSING_UPLOAD: { state: 'not_yet' },
      PROCESSING_DOWNLOAD: { state: 'not_yet' },
      FAILED: { state: 'refused', code: 'media' },
    };
    const said = word(at(body, 'data', 'status'));
    return said !== null && Object.hasOwn(states, said)
      ? value(states[said] as LookAnswer)
      : unclear;
  },
};

const X = 'https://api.x.com/2';
export const x: Sample = {
  network: 'x',
  hosts: ['api.x.com'],
  uploadHosts: [],
  errorOf: (r) => plainError(r, (body) => word(at(body, 'title')) && 'not_taken'),
  accountOf: (r) => accountIn(r, /^\/2\/users\/([0-9]+)\/tweets$/),
  prepare(t, done) {
    const i = t.media.findIndex((_, k) => done.values[`media.${k}`] === undefined);
    const m = t.media[i];
    if (m === undefined) return null;
    const { body: _none, ...r } = send(`${X}/media/upload`, null, t.account.externalId);
    return {
      ...r,
      headers: { ...r.headers, 'content-type': 'multipart/form-data; boundary=part' },
      bodyOf: {
        mediaId: m.mediaId,
        from: 0,
        to: m.bytes,
        before: '--part\r\nContent-Disposition: form-data; name="media"; filename="p"\r\n\r\n',
        after: '\r\n--part--\r\n',
      },
      maxRequestBytes: 6_291_456,
    };
  },
  readPrepare(r, t, done) {
    const error = x.errorOf(r);
    if (error) return { ok: false, error };
    const id = word(at(read(r), 'data', 'id'));
    const i = t.media.findIndex((_, k) => done.values[`media.${k}`] === undefined);
    return id === null ? unclear : keep(done, { values: { [`media.${i}`]: id } });
  },
  publish(t, done, key) {
    const ids = t.media.map((_, i) => done.values[`media.${i}`]);
    const body = {
      text: t.text,
      made_with_ai: t.media.some((m) => m.ai),
      ...(ids.length === 0 ? {} : { media: { media_ids: ids } }),
    };
    const r = send(`${X}/tweets`, body, t.account.externalId);
    return { ...r, headers: { ...r.headers, 'idempotency-key': key } };
  },
  readPublish(r) {
    const error = x.errorOf(r);
    if (error) return { ok: false, error };
    const id = word(at(read(r), 'data', 'id'));
    if (r.status !== 201 || id === null) return unclear;
    return value({ state: 'published', externalId: id, url: `https://x.com/i/status/${id}` });
  },
  look: (t, _done, step) =>
    get(
      `${X}/users/${t.account.externalId}/tweets?tweet.fields=created_at,entities${step === null ? '' : `&pagination_token=${encodeURIComponent(step)}`}`,
    ),
  readLook(r) {
    const error = x.errorOf(r);
    if (error) return { ok: false, error };
    const body = read(r);
    const list = at(body, 'data') ?? (at(body, 'meta', 'result_count') === 0 ? [] : null);
    if (!Array.isArray(list)) return unclear;
    const posts = list.flatMap((one) => {
      const externalId = word(at(one, 'id'));
      if (externalId === null) return [];
      return [
        {
          externalId,
          state: 'public' as const,
          url: `https://x.com/i/status/${externalId}`,
          text: word(at(one, 'text')),
          // X shows a short address in the text and names the real one beside it.
          link: word(at(one, 'entities', 'urls', 0, 'expanded_url')),
          at: word(at(one, 'created_at')),
          ours: null,
        },
      ];
    });
    return value({ state: 'candidates', posts, next: word(at(body, 'meta', 'next_token')) });
  },
};
