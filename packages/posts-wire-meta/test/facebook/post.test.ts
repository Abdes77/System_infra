// @vitest-environment node
// `src/facebook/post.ts`: words, a link and pictures on a Page, from the plan to the post.
import {
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type Prepared,
  type SendMedia,
  type SendPlan,
  type WireRequest,
  type WireResponse,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { json, mediaOf, planOf, walk } from '../../../posts/test/walk/run.ts';
import { accountOfFacebook } from '../../src/account-of.ts';
import { errorOf, failed } from '../../src/errors.ts';
import {
  preparePost,
  publishPost,
  readPreparePost,
  readPublishPost,
} from '../../src/facebook/post.ts';
import { get } from '../../src/request.ts';

const G = 'https://graph.facebook.com/v27.0';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const HEADERS = {
  authorization: 'Bearer {{secret:oauthAccessToken}}',
  'content-type': 'application/json',
};
const SECRETS = ['oauthAccessToken', 'appSecretProof'];
const UNCLEAR = { ok: false, error: { class: 'unclear', code: 'unknown', retryAfterMs: null } };
const PAGE = '3001';

/** One POST as it must be written, whole. */
const sent = (path: string, body: object) => ({
  method: 'POST',
  url: `${G}${path}?${PROOF}`,
  headers: HEADERS,
  body: JSON.stringify(body),
  secrets: SECRETS,
});

const picture = (n: number, more: Partial<SendMedia> = {}) =>
  mediaOf({
    mediaId: `m${n}`,
    url: `https://files.example/${n}?signature=s`,
    alt: `Alt ${n}`,
    ...more,
  });
const pictures = (count: number) => Array.from({ length: count }, (_, i) => picture(i + 1));
const plan = (more: Partial<SendPlan> = {}) => planOf(PAGE, more);
const idAnswer = (id: unknown) => json(200, { id });

/** The wire as the sender sees it, keeping every request; the looks stand in for TPO10S08. */
function wireKeeping(seen: WireRequest[]) {
  const keep = <T extends WireRequest | null>(r: T): T => {
    if (r !== null) seen.push(r);
    return r;
  };
  return {
    network: 'facebook' as const,
    hosts: ['graph.facebook.com'],
    uploadHosts: ['rupload.facebook.com'],
    errorOf,
    accountOf: accountOfFacebook,
    prepare: (t: SendPlan, done: Prepared) => keep(preparePost(t, done)),
    readPrepare: readPreparePost,
    publish: (t: SendPlan, done: Prepared) => keep(publishPost(t, done)) as WireRequest,
    readPublish: (r: WireResponse) => readPublishPost(r),
    look: (t: SendPlan) => get(`/${t.account.externalId}/feed`, { fields: 'id' }),
    readLook: () => failed('unclear', 'unknown'),
  };
}

function walked(t: SendPlan, answers: WireResponse[]) {
  const seen: WireRequest[] = [];
  const w = walk(wireKeeping(seen), t, answers);
  return { w, seen };
}
const PUBLISHED = {
  state: 'published',
  externalId: '3001_9001',
  url: 'https://www.facebook.com/3001_9001',
};

/** Goes as the sender does, from `start`, for at most `most` calls; `done` passes through JSON. */
function run(t: SendPlan, start: Prepared, most: number, now = t.now) {
  let done = start;
  const calls: WireRequest[] = [];
  while (calls.length < most) {
    const plain = { ...t, now };
    const r = preparePost(plain, done);
    if (r === null) break;
    calls.push(r);
    const id = String(7000 + Object.keys(done.values).length + 1);
    const read = readPreparePost(idAnswer(id), plain, done);
    if (!read.ok || read.value.kind !== 'prepared') throw new Error('not prepared');
    done = JSON.parse(JSON.stringify(read.value)) as Prepared;
    now = new Date(Date.parse(now) + 3_600_000).toISOString();
  }
  return { done, calls };
}

describe('words and a link', () => {
  it('words alone are one call, compared whole', () => {
    const t = plan({ text: 'Open on Saturday.' });
    expect(preparePost(t, NOTHING_PREPARED)).toBeNull();
    const { w, seen } = walked(t, [idAnswer('3001_9001')]);
    expect(seen).toStrictEqual([sent('/3001/feed', { message: 'Open on Saturday.' })]);
    expect(w.published).toStrictEqual(PUBLISHED);
  });

  it('words with a link are compared whole', () => {
    const t = plan({ text: 'Read this', link: { url: 'https://example.com/a', title: 'A' } });
    const { w, seen } = walked(t, [idAnswer('3001_9001')]);
    expect(seen).toStrictEqual([
      sent('/3001/feed', { message: 'Read this', link: 'https://example.com/a' }),
    ]);
    expect(w.published).toStrictEqual(PUBLISHED);
  });

  it('a link without words has no message', () => {
    const t = plan({ text: '', link: { url: 'https://example.com/a', title: null } });
    expect(publishPost(t, NOTHING_PREPARED)).toStrictEqual(
      sent('/3001/feed', { link: 'https://example.com/a' }),
    );
  });
});

describe('pictures', () => {
  it('three pictures: three unseen uploads, then the post with them in order', () => {
    const t = plan({ text: 'Three', media: pictures(3) });
    const { w, seen } = walked(t, [
      idAnswer('7001'),
      idAnswer('7002'),
      idAnswer('7003'),
      idAnswer('3001_9001'),
    ]);
    const upload = (n: number) =>
      sent('/3001/photos', {
        url: `https://files.example/${n}?signature=s`,
        published: false,
        alt_text_custom: `Alt ${n}`,
      });
    expect(seen).toStrictEqual([
      upload(1),
      upload(2),
      upload(3),
      sent('/3001/feed', {
        message: 'Three',
        attached_media: [{ media_fbid: '7001' }, { media_fbid: '7002' }, { media_fbid: '7003' }],
      }),
      // The walk checks the request of the look and finds no answer left for it.
    ]);
    expect(w.published).toStrictEqual(PUBLISHED);
    expect(w.calls).toHaveLength(4);
  });

  it('one picture without alt text and words', () => {
    const t = plan({ text: '', media: [picture(1, { alt: '' })] });
    const { w, seen } = walked(t, [idAnswer(7001), idAnswer('3001_9001')]);
    expect(seen.slice(0, 2)).toStrictEqual([
      sent('/3001/photos', { url: 'https://files.example/1?signature=s', published: false }),
      sent('/3001/feed', { attached_media: [{ media_fbid: '7001' }] }),
    ]);
    expect(w.published).toStrictEqual(PUBLISHED);
  });

  it('ten pictures are eleven calls', () => {
    const t = plan({ media: pictures(10) });
    const answers = [...Array.from({ length: 10 }, (_, i) => idAnswer(String(7001 + i)))];
    const { w } = walked(t, [...answers, idAnswer('3001_9001')]);
    expect(w.calls).toHaveLength(11);
    expect(w.published).toStrictEqual(PUBLISHED);
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])(
    'stopped after %i calls it goes on from done alone and uploads nothing twice',
    (stop) => {
      const t = plan({ media: pictures(10) });
      const first = run(t, NOTHING_PREPARED, stop);
      const second = run(t, first.done, 99, '2027-01-04T20:00:00.000Z');
      const all = [...first.calls, ...second.calls].map((r) => JSON.parse(r.body as string).url);
      expect(all).toStrictEqual(t.media.map((m) => m.url));
      const [keptFrom] = stop === 0 ? ['2027-01-05T20:00:00.000Z'] : ['2027-01-05T08:00:00.000Z'];
      expect(second.done.keptUntil).toBe(keptFrom);
      expect(JSON.parse(publishPost(t, second.done).body as string).attached_media).toHaveLength(
        10,
      );
    },
  );

  it('keeps the pictures 24 hours from the first upload', () => {
    const t = plan({ media: pictures(2) });
    const { done } = run(t, NOTHING_PREPARED, 1);
    expect(done.keptUntil).toBe('2027-01-05T08:00:00.000Z');
    expect(done.draftId).toBeNull();
    expect(done.addresses).toStrictEqual({});
    expect(run(t, done, 1, '2027-01-05T07:00:00.000Z').done.keptUntil).toBe(done.keptUntil);
  });

  it.each([
    ['no id', {}],
    ['a word', { id: 'x' }],
    ['two numbers', { id: '3001_1' }],
    ['the Page itself', { id: PAGE }],
    ['the first picture again', { id: '7001' }],
    ['only a post_id', { post_id: '3001_9001' }],
  ])('an upload answered with %s is unclear and leaves done', (_name, body) => {
    const t = plan({ media: pictures(2) });
    const done = run(t, NOTHING_PREPARED, 1).done;
    const before = JSON.stringify(done);
    expect(readPreparePost(json(200, body), t, done)).toStrictEqual(UNCLEAR);
    expect(JSON.stringify(done)).toBe(before);
  });

  it('an answer when every picture is there is unclear', () => {
    const t = plan({ media: pictures(1) });
    const done = run(t, NOTHING_PREPARED, 9).done;
    expect(preparePost(t, done)).toBeNull();
    expect(readPreparePost(idAnswer('7009'), t, done)).toStrictEqual(UNCLEAR);
  });
});

describe('the answer to the post', () => {
  it('may name another first number than the Page', () => {
    expect(readPublishPost(idAnswer('5555_9001'))).toStrictEqual({
      ok: true,
      value: {
        state: 'published',
        externalId: '5555_9001',
        url: 'https://www.facebook.com/5555_9001',
      },
    });
  });

  it.each([['9001'], [9001], ['3001_9001_1'], ['x_1'], [''], [null], [undefined]])(
    'with the id %s is unclear',
    (id) => {
      expect(readPublishPost(idAnswer(id))).toStrictEqual(UNCLEAR);
    },
  );

  it('a lost role takes down this channel only; a 500 is unclear', () => {
    const body = { error: { code: 190, error_subcode: 492 } };
    expect(readPublishPost(json(403, body))).toStrictEqual(failed('refused', 'role_missing'));
    expect(readPublishPost(json(500, { id: '3001_9001' }))).toStrictEqual(UNCLEAR);
  });
});

describe('what no caller may give', () => {
  const two = (values: Record<string, string>): Prepared => ({ ...NOTHING_PREPARED, values });
  const t = plan({ media: pictures(2) });

  it.each<[string, Partial<SendPlan>]>([
    ['a picture without an address', { media: [picture(1, { url: null })] }],
    ['a picture with an empty address', { media: [picture(1, { url: '' })] }],
    ['a video said to be a JPEG', { media: [picture(1, { kind: 'video' })] }],
    ['a PNG', { media: [picture(1, { format: 'png' })] }],
    ['a video', { media: [picture(1, { kind: 'video', format: 'mp4' })] }],
    ['a picture and a link', { media: pictures(1), link: { url: 'https://e.x', title: null } }],
    ['eleven pictures', { media: pictures(11) }],
    [
      'an account that is no id',
      { account: { externalId: '3001/x', parentExternalId: null, facts: NO_ACCOUNT_FACTS } },
    ],
  ])('%s', (_name, more) => {
    const bad = plan(more);
    expect(() => preparePost(bad, NOTHING_PREPARED)).toThrow(TypeError);
    // With every picture uploaded, so that nothing but the input itself is refused.
    const all = two(Object.fromEntries(bad.media.map((_, i) => [`photo.${i}`, String(7001 + i)])));
    expect(() => publishPost(bad, all)).toThrow(TypeError);
  });

  it.each(['1,2', 'x', '3002/feed', '', '3001_1'])('a picture id %j out of done', (id) => {
    const done = two({ 'photo.0': id });
    expect(() => preparePost(t, done)).toThrow(TypeError);
    expect(() => publishPost(t, two({ 'photo.0': id, 'photo.1': '7002' }))).toThrow(TypeError);
  });

  it.each(['1,2', 'x', '3002/feed'])('a draft id %j out of done', (draftId) => {
    const done = { ...two({ 'photo.0': '7001', 'photo.1': '7002' }), draftId };
    expect(() => preparePost(t, done)).toThrow(TypeError);
    expect(() => publishPost(t, done)).toThrow(TypeError);
  });

  it('a gap in the row, more ids than pictures, a post before every upload', () => {
    expect(() => preparePost(t, two({ 'photo.1': '7002' }))).toThrow(TypeError);
    const many = two({ 'photo.0': '1', 'photo.1': '2', 'photo.2': '3' });
    expect(() => publishPost(t, many)).toThrow(TypeError);
    expect(() => preparePost(t, many)).toThrow(TypeError);
    expect(() => publishPost(t, two({ 'photo.0': '7001' }))).toThrow(TypeError);
  });
});

describe('the bytes', () => {
  const text =
    'a "b" \'c\'\n\r\t \u{1F600} שלום {{secret:oauthAccessToken}} {"access_token":"x"} @[123]';
  const deep = <T>(x: T): T => {
    if (typeof x === 'object' && x !== null) Object.values(x).forEach(deep);
    return Object.freeze(x);
  };

  it('the same input gives the same bytes and nothing is changed', () => {
    const t = deep(plan({ text, media: pictures(2) }));
    const done = deep(run(t, NOTHING_PREPARED, 1).done);
    expect(JSON.stringify(preparePost(t, done))).toBe(JSON.stringify(preparePost(t, done)));
    const full = deep(run(t, done, 9).done);
    expect(publishPost(t, full)).toStrictEqual(publishPost(t, full));
    expect(readPreparePost(idAnswer('7002'), t, done).ok).toBe(true);
  });

  it('the text arrives unchanged', () => {
    const r = publishPost(plan({ text }), NOTHING_PREPARED);
    expect(JSON.parse(r.body as string)).toStrictEqual({ message: text });
    expect(r.url).not.toContain('oauth');
  });

  it('the address of a file stands in url alone', () => {
    const url = 'https://files.example/x?signature={{secret:oauthAccessToken}}';
    const t = plan({ media: [picture(1, { url })] });
    const r = preparePost(t, NOTHING_PREPARED) as WireRequest;
    expect(JSON.parse(r.body as string).url).toBe(url);
    expect(r.url + JSON.stringify(r.headers)).not.toContain('files.example');
    const done = run(t, NOTHING_PREPARED, 9).done;
    expect(JSON.stringify(publishPost(t, done))).not.toContain('files.example');
  });

  it('every request names the Page', () => {
    const t = plan({ media: pictures(1) });
    const done = run(t, NOTHING_PREPARED, 9).done;
    expect(accountOfFacebook(preparePost(t, NOTHING_PREPARED) as WireRequest)).toBe(PAGE);
    expect(accountOfFacebook(publishPost(t, done))).toBe(PAGE);
  });
});
