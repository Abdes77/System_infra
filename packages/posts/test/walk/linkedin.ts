// LinkedIn: an address for the picture, its bytes, then the article with our own title and that picture. A post
// can be taken (PUBLISH_REQUESTED) and fail later (PUBLISH_FAILED), so a look asks for it by its id.
import type { LookAnswer, LookPost, SendPlan, WireResponse } from '../../src/wire.ts';
import {
  at,
  failed,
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

const API = 'https://api.linkedin.com/rest';
const urnOf = (t: SendPlan) => `urn:li:organization:${t.account.externalId}`;
const errorOf = (r: WireResponse) =>
  plainError(r, (body) => (at(body, 'message') === undefined ? null : 'not_taken'));
/** The reserved signs of the `little` format, and back. */
const escaped = (text: string) => text.replace(/[\\|{}@[\]()<>#*_~]/g, '\\$&');
const plain = (text: string) => text.replace(/\\([\\|{}@[\]()<>#*_~])/g, '$1');

const STATES: Readonly<Record<string, LookPost['state']>> = {
  PUBLISHED: 'public',
  PUBLISH_REQUESTED: 'working',
  PUBLISH_FAILED: 'refused',
};
function postIn(x: unknown): LookPost | null {
  const externalId = word(at(x, 'id'));
  const said = word(at(x, 'lifecycleState'));
  if (externalId === null || said === null || !Object.hasOwn(STATES, said)) return null;
  const when = at(x, 'createdAt');
  return {
    externalId,
    state: STATES[said] as LookPost['state'],
    url: `https://www.linkedin.com/feed/update/${externalId}/`,
    text: plain(word(at(x, 'commentary')) ?? ''),
    link: word(at(x, 'content', 'article', 'source')),
    at: typeof when === 'number' ? new Date(when).toISOString() : null,
    ours: null,
  };
}

export const linkedin: Sample = {
  network: 'linkedin',
  hosts: ['api.linkedin.com'],
  uploadHosts: ['www.linkedin.com'],
  errorOf,
  accountOf(r) {
    const { searchParams } = new URL(r.url);
    const body = typeof r.body === 'string' ? JSON.parse(r.body) : null;
    const owners = [
      searchParams.get('author'),
      word(at(body, 'author')),
      word(at(body, 'initializeUploadRequest', 'owner')),
    ].flatMap((owner) => /^urn:li:organization:([0-9]+)$/.exec(owner ?? '')?.[1] ?? []);
    const named = new Set(r.account === undefined ? owners : [...owners, r.account]);
    if (named.size > 1) throw new TypeError('the request names two accounts');
    return [...named][0] ?? null;
  },
  prepare(t, done) {
    if (t.media.length === 0 || done.values.sent !== undefined) return null;
    if (done.addresses.image === undefined) {
      const owner = { initializeUploadRequest: { owner: urnOf(t) } };
      return send(`${API}/images?action=initializeUpload`, owner);
    }
    const m = first(t);
    // Here the address wants the token as well.
    return {
      ...upload(done, 'image', { mediaId: m.mediaId, from: 0, to: m.bytes }),
      headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
      secrets: ['oauthAccessToken'],
    };
  },
  readPrepare(r, _t, done) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    if (done.addresses.image !== undefined) {
      return r.status === 201 ? keep(done, { values: { sent: '1' } }) : unclear;
    }
    const image = word(at(read(r), 'value', 'image'));
    const address = word(at(read(r), 'value', 'uploadUrl'));
    if (image === null || address === null) return unclear;
    if (new URL(address).host !== 'www.linkedin.com') return failed('unclear', 'strange_address');
    return keep(done, { values: { image }, addresses: { image: address } });
  },
  publish(t, done) {
    const image = done.values.image;
    const article = t.link && {
      article: { source: t.link.url, title: t.link.title, ...(image ? { thumbnail: image } : {}) },
    };
    const media = image ? { media: { id: image, altText: first(t).alt } } : null;
    return send(`${API}/posts`, {
      author: urnOf(t),
      commentary: escaped(t.text),
      visibility: 'PUBLIC',
      lifecycleState: 'PUBLISHED',
      ...(article || media ? { content: article ?? media } : {}),
    });
  },
  readPublish(r, t) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const id = word(r.headers['x-restli-id']);
    if (r.status !== 201 || id === null) return unclear;
    // The answer does not say whether a video is ready yet.
    if (t.media[0]?.kind === 'video') return value({ state: 'accepted', externalId: id });
    const url = `https://www.linkedin.com/feed/update/${id}/`;
    return value({ state: 'published', externalId: id, url });
  },
  look: (t, _done, step) =>
    t.externalId === null
      ? get(
          `${API}/posts?q=author&author=${encodeURIComponent(urnOf(t))}&sortBy=CREATED&viewContext=AUTHOR&start=${step ?? 0}`,
        )
      : get(
          `${API}/posts/${encodeURIComponent(t.externalId)}?viewContext=AUTHOR`,
          t.account.externalId,
        ),
  readLook(r, t, _done, step) {
    const error = errorOf(r);
    if (error) return { ok: false, error };
    const body = read(r);
    if (t.externalId !== null) {
      const post = postIn(body);
      if (post === null) return unclear;
      const answers: Record<LookPost['state'], LookAnswer> = {
        public: { state: 'published', externalId: post.externalId, url: post.url },
        working: { state: 'not_yet' },
        refused: { state: 'refused', code: 'not_processed' },
      };
      return value(answers[post.state]);
    }
    const list = at(body, 'elements');
    if (!Array.isArray(list)) return unclear;
    const posts = list.map(postIn);
    // One of a state nobody knows may be ours: then nobody can say "not found".
    if (posts.includes(null)) return unclear;
    const next = list.length < 10 ? null : `${Number(step ?? 0) + list.length}`;
    return value({ state: 'candidates', posts: posts as LookPost[], next });
  },
};
