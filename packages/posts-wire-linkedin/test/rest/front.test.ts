// @vitest-environment node
// Is the small LinkedIn as strict as LinkedIn's pages? Statements of docs/research/posting-linkedin.md, asked
// of it with requests written by hand, without the wire. And it knows every request the wire can write.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MediaPart, WireRequest } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { CALLS, OURS } from '../calls.ts';
import { filesOf } from '../recorded/files.ts';
import { KEYS } from '../recorded/keys.ts';
import { UNKNOWN } from './answers.ts';
import type { FrontOptions } from './front.ts';
import { plainOf, readLittle, writeLittle } from './little.ts';
import { readAddress } from './restli.ts';
import { ACCOUNT, frontOf, TOKEN } from './stage.ts';

const START = Date.parse('2027-01-04T08:00:00.000Z');
const ORG = `urn:li:organization:${ACCOUNT}`;
/** A key as protocol 2.0.0 wants it: the brackets too. */
const enc = (key: string) =>
  encodeURIComponent(key).replace(/[()]/g, (sign) => (sign === '(' ? '%28' : '%29'));
const HEADERS = {
  authorization: 'Bearer {{secret:oauthAccessToken}}',
  'linkedin-version': '202611',
  'x-restli-protocol-version': '2.0.0',
};
/** Whatever stands in an answer; a word or a number of it is made one by `String` and `Number`. */
interface Json {
  [key: string]: Json;
}
interface More {
  method?: WireRequest['method'];
  headers?: Record<string, string | undefined>;
  body?: unknown;
  bodyOf?: MediaPart;
  token?: string;
}

/** A small LinkedIn and requests to it, a second apart. */
function talk(options: Partial<FrontOptions> = {}) {
  const front = frontOf(options);
  let now = START;
  const at = () => new Date(now).toISOString();
  const ask = (path: string, { headers = {}, body, bodyOf, token = TOKEN, ...more }: More = {}) => {
    now += 1_000;
    const isUpload = path.startsWith('https://www.linkedin.com/');
    const all = {
      ...(isUpload ? {} : HEADERS),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    };
    const [first] = front.handle(
      {
        method: more.method ?? (body === undefined ? 'GET' : 'POST'),
        url: path.startsWith('https://') ? path : `https://api.linkedin.com/${path}`,
        headers: Object.fromEntries(
          Object.entries(all).filter((one): one is [string, string] => one[1] !== undefined),
        ),
        secrets: [],
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(bodyOf === undefined ? {} : { bodyOf }),
      },
      { now: at(), token },
    );
    if (first === undefined) throw new Error('no answer');
    const { status, headers: told, body: bytes } = first.response;
    const text = new TextDecoder().decode(bytes);
    return { status, headers: told, body: (text === '' ? null : JSON.parse(text)) as Json };
  };
  const post = (more: object = {}, own: object = {}) =>
    ask('rest/posts', {
      body: {
        author: ORG,
        commentary: 'Hello',
        visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED' },
        lifecycleState: 'PUBLISHED',
        ...more,
      },
      ...own,
    });
  const urnOf = (said: ReturnType<typeof ask>) => String(said.headers['x-restli-id']);
  const wait = (ms: number) => {
    now += ms;
  };
  const picture = () => {
    const { value } = ask('rest/images?action=initializeUpload', {
      body: { initializeUploadRequest: { owner: ORG } },
    }).body as Json;
    return { url: String(value?.uploadUrl), urn: String(value?.image) };
  };
  const video = (fileSizeBytes = 11_000_000) => {
    const { value } = ask('rest/videos?action=initializeUpload', {
      body: { initializeUploadRequest: { owner: ORG, fileSizeBytes } },
    }).body as Json;
    const parts = Object.values(value?.uploadInstructions ?? {}) as unknown as {
      uploadUrl: string;
      firstByte: number;
      lastByte: number;
    }[];
    return { urn: String(value?.video), token: String(value?.uploadToken), parts };
  };
  const put = (url: string, mediaId: string, from: number, to: number, headers = {}) =>
    ask(url, { method: 'PUT', headers, bodyOf: { mediaId, from, to } });
  const state = (kind: 'images' | 'videos', urn: string) =>
    String(ask(`rest/${kind}/${enc(urn)}`).body.status);
  return { front, ask, post, urnOf, at, wait, picture, video, put, state };
}
const SIGNED = { authorization: HEADERS.authorization };
const BYTES = { 'content-type': 'application/octet-stream' };
const ROLES = 'rest/organizationAcls?q=roleAssignee';

describe('every request', () => {
  it.each<[string, number, More]>([
    ['without a version', 400, { headers: { 'linkedin-version': undefined } }],
    ['of a version that is no more', 426, { headers: { 'linkedin-version': '202401' } }],
    ['without the protocol', 400, { headers: { 'x-restli-protocol-version': undefined } }],
    ['without a token', 401, { headers: { authorization: undefined } }],
    ['with a dead token', 401, { token: 'no-such-token' }],
  ])('%s is refused, readably', (_name, status, more) => {
    const said = talk().ask(ROLES, more);
    expect(said.status).toBe(status);
    expect(said.body).toMatchObject({ status, message: expect.any(String) });
    expect(talk().ask(ROLES).status).toBe(200);
  });

  it.each([
    ['a key in the path is encoded whole', 'rest/posts/urn:li:share:7000000000000000001'],
    ['a value of the query too', `rest/posts?q=author&author=${ORG}`],
    ['the brackets of a list stay plain', 'rest/organizationsLookup?ids=List%281000001%29'],
    ['and so do its commas', 'rest/organizationsLookup?ids=List(1000001%2C1000002)'],
    ['no name stands twice', `${ROLES}&count=1&count=2`],
    ['no name is made up', `${ROLES}&pages=1`],
    ['a start is a number', `${ROLES}&start=-1`],
  ])('%s: else 400', (_name, path) => {
    const said = talk().ask(path, { headers: { 'x-restli-method': 'FINDER' } });
    expect(said).toMatchObject({ status: 400, body: { status: 400 } });
  });

  it('reads an address by the grammar of protocol 2.0.0', () => {
    const url = 'https://h/a%3Ab/c?ids=List((id:x),(id:y))&t=(start:1)&none=List()&w=a%2Cb';
    const read = readAddress(url);
    if (typeof read === 'string') throw new Error(read);
    expect(read.path).toEqual(['a:b', 'c']);
    expect(Object.fromEntries(read.query)).toEqual({
      ids: [{ id: 'x' }, { id: 'y' }],
      t: { start: '1' },
      none: [],
      w: 'a,b',
    });
  });

  it('what nobody knows is a readable 400', () => {
    for (const [path, more] of [
      ['rest/likes', {}],
      ['rest/posts', { method: 'PUT', body: {} }],
      ['v2/posts', {}],
      ['https://example.com/rest/posts', {}],
    ] as const) {
      const said = talk().ask(path, more);
      expect(said.status, path).toBe(400);
      expect(String(said.body.message), path).toContain(UNKNOWN);
    }
  });
});

describe('it knows each request of the wire', () => {
  const ask = (r: WireRequest) => {
    const [first] = frontOf().handle(r, { now: new Date(START).toISOString(), token: TOKEN });
    return new TextDecoder().decode(first?.response.body);
  };

  const expectRead = (said: string) => {
    for (const words of [UNKNOWN, 'Invalid query parameters', 'Syntax exception']) {
      expect(said).not.toContain(words);
    }
  };

  it.each(CALLS.filter(({ key }) => key !== 'image.upload' && key !== 'video.part'))(
    '$name',
    ({ build }) => expectRead(ask(build(OURS))),
  );

  const RECORDED = KEYS.flatMap((key) => {
    const text = filesOf(key)['request.json'];
    return text === undefined ? [] : [{ key, request: JSON.parse(text).request }];
  }).filter(({ request }) => request.uploadOf === undefined);
  it.each(RECORDED)('the recorded $key', ({ request }) => {
    const { body, headers, ...r } = request;
    const said = ask({
      ...r,
      headers: { ...headers, ...SIGNED },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    expectRead(said);
  });
});

describe('files', () => {
  it('a picture without its upload is never AVAILABLE; with it, not at once', () => {
    const { picture, put, state, wait, post } = talk();
    const { url, urn } = picture();
    const content = { media: { id: urn } };
    wait(3_600_000);
    expect(state('images', urn)).toBe('WAITING_UPLOAD');
    expect(post({ content })).toMatchObject({ status: 400 });
    expect(put(url, 'p1', 0, 400_000, SIGNED).status).toBe(201);
    expect(state('images', urn)).toBe('PROCESSING');
    expect(post({ content })).toMatchObject({ status: 400 });
    wait(3_000);
    expect(state('images', urn)).toBe('AVAILABLE');
    expect(post({ content }).status).toBe(201);
  });

  it('half a picture is refused and never AVAILABLE', () => {
    const { picture, put, state, wait } = talk();
    const { url, urn } = picture();
    expect(put(url, 'p1', 0, 399_999, SIGNED).status).toBe(422);
    wait(3_600_000);
    expect(state('images', urn)).toBe('PROCESSING_FAILED');
  });

  it('a picture is sent with the token, a part of a video without', () => {
    const { picture, video, put } = talk();
    expect(put(picture().url, 'p1', 0, 400_000).status).toBe(401);
    const [part] = video().parts;
    const url = part?.uploadUrl ?? '';
    expect(put(url, 'v1', 0, 4_194_304, { ...BYTES, ...SIGNED }).status).toBe(400);
    expect(put(url, 'v1', 0, 4_194_304, BYTES)).toMatchObject({
      status: 200,
      body: null,
      headers: { etag: expect.any(String) },
    });
  });

  it('a batch names a picture nobody began in `errors`, the others in `results`', () => {
    const { picture, ask } = talk();
    const { urn } = picture();
    const said = ask(`rest/images?ids=List(${enc(urn)},urn%3Ali%3Aimage%3ANONE)`).body;
    expect(said).toMatchObject({
      results: { [urn]: { id: urn, status: 'WAITING_UPLOAD' } },
      statuses: { [urn]: 200, 'urn:li:image:NONE': 404 },
      errors: { 'urn:li:image:NONE': { status: 404 } },
    });
  });

  it('a missing picture is told by 400, a missing video by 404', () => {
    const { ask } = talk();
    for (const [kind, status] of [
      ['image', 400],
      ['video', 404],
    ] as const) {
      const said = ask(`rest/${kind}s/${enc(`urn:li:${kind}:NONE`)}`);
      expect(said).toMatchObject({ status, body: { status, code: 'NOT_FOUND' } });
    }
  });

  const PART = 4_194_304;
  const BOUNDS = [
    [0, PART],
    [PART, 2 * PART],
    [2 * PART, 11_000_000],
  ] as const;
  const finish = (talking: ReturnType<typeof talk>, film: object) =>
    talking.ask('rest/videos?action=finalizeUpload', { body: { finalizeUploadRequest: film } });

  it('a video is AVAILABLE only with all its parts, their marks in order, its end and some time', () => {
    const talking = talk();
    const { video, put, state, wait, post } = talking;
    const { urn, token, parts } = video();
    // "The first entry is byte range: 0 - 4194303, the next one with 4194304 - 8388607 and so on."
    expect(parts.map(({ firstByte, lastByte }) => [firstByte, lastByte])).toEqual([
      [0, 4_194_303],
      [4_194_304, 8_388_607],
      [8_388_608, 12_582_911],
    ]);
    const marks = parts.map(({ uploadUrl }, i) => {
      const [from, to] = BOUNDS[i] ?? [0, 0];
      if (i === 2) {
        const early = { video: urn, uploadToken: token, uploadedPartIds: ['a', 'b', 'c'] };
        expect(finish(talking, early).status).toBe(400);
      }
      return String(put(uploadUrl, 'v1', from, to, BYTES).headers.etag);
    });
    wait(3_600_000);
    expect(state('videos', urn)).toBe('WAITING_UPLOAD');
    const film = { video: urn, uploadToken: token, uploadedPartIds: marks };
    const turned = { ...film, uploadedPartIds: marks.toReversed() };
    expect(finish(talking, turned).status).toBe(400);
    expect(finish(talking, { ...film, uploadToken: '' }).status).toBe(400);
    expect(finish(talking, { ...film, uploadedPartIds: marks.slice(0, 2) }).status).toBe(400);
    expect(state('videos', urn)).toBe('WAITING_UPLOAD');
    expect(finish(talking, film)).toMatchObject({ status: 200, body: null });
    expect(state('videos', urn)).toBe('AVAILABLE');
    expect(urnKind(talking.urnOf(post({ content: { media: { id: urn } } })))).toBe('ugcPost');
  });

  it('a part one byte short, or of another place, is refused, and the video is never AVAILABLE', () => {
    for (const [from, to] of [
      [0, PART - 1],
      [1, PART],
      [PART, 2 * PART],
    ] as const) {
      const { video, put, state, wait } = talk();
      const { urn, parts } = video();
      expect(put(parts[0]?.uploadUrl ?? '', 'v1', from, to, BYTES).status).toBe(422);
      wait(3_600_000);
      expect(state('videos', urn)).not.toBe('AVAILABLE');
    }
  });
});
const urnKind = (urn: string) => urn.split(':')[2];

describe('posts', () => {
  const one = (urn: string, more = '?viewContext=AUTHOR') => `rest/posts/${enc(urn)}${more}`;

  it.each<[string, object]>([
    ['without its author', { author: undefined }],
    ['by a person', { author: 'urn:li:person:aB3dEf' }],
    ['without words', { commentary: undefined }],
    ['of blanks', { commentary: ' ' }],
    ['with a sign that is not protected', { commentary: 'a (b)' }],
    ['of 3,001 signs', { commentary: 'a'.repeat(3_001) }],
    ['that is a draft', { lifecycleState: 'DRAFT' }],
    ['with a member nobody named', { title: 'a' }],
    ['with one picture as several', { content: { multiImage: { images: [{ id: 'x' }] } } }],
    ['with a link without a title', { content: { article: { source: 'https://a.example' } } }],
    [
      'with a title of 400 signs',
      { content: { article: { source: 'https://a.example', title: 'a'.repeat(400) } } },
    ],
    ['with a picture nobody began', { content: { media: { id: 'urn:li:image:NONE' } } }],
  ])('one %s is refused, and nothing stands there', (_name, more) => {
    const { post, front } = talk();
    expect(post(more)).toMatchObject({ status: 400, body: { status: 400 } });
    expect(front.standing('2027-01-05T08:00:00.000Z')).toEqual([]);
  });

  it('is taken with 201, its id in the header and no body', () => {
    const { post } = talk();
    expect(post()).toEqual({
      status: 201,
      headers: { 'x-restli-id': 'urn:li:share:7000000000000000001' },
      body: null,
    });
  });

  it('"hashtag data is returned with a template"', () => {
    const { post, urnOf, ask } = talk();
    const urn = urnOf(post({ commentary: 'Follow best practices #coding' }));
    expect(ask(one(urn)).body).toMatchObject({
      id: urn,
      author: ORG,
      commentary: 'Follow best practices {hashtag|\\#|coding}',
      lifecycleState: 'PUBLISHED',
      publishedAt: expect.any(Number),
    });
  });

  it('one on its way, and one that failed, says no `publishedAt`, and a READER does not see it', () => {
    const { post, urnOf, ask, wait } = talk({ failsAfterMs: 60_000 });
    const urn = urnOf(post());
    for (const state of ['PUBLISH_REQUESTED', 'PUBLISH_FAILED']) {
      const { body } = ask(one(urn));
      expect(body.lifecycleState).toBe(state);
      expect(body).not.toHaveProperty('publishedAt');
      expect(ask(one(urn, '')).status).toBe(404);
      wait(60_000);
    }
  });

  it('the list is cut by `start` and `count`, at most 100, and names a next page while posts are left', () => {
    const { post, ask, wait } = talk();
    for (let n = 0; n < 7; n += 1) {
      post({ commentary: `${n}` });
      wait(1_000);
    }
    const list = (more: string) =>
      ask(`rest/posts?q=author&author=${enc(ORG)}${more}`, {
        headers: { 'x-restli-method': 'FINDER' },
      });
    const pageOf = (more: string) => {
      const { paging, elements } = list(more).body as Json;
      const words = Object.values(elements ?? {}).map((each) => each.commentary);
      return { paging, words };
    };
    const first = pageOf('&count=5');
    expect(first.words).toEqual(['6', '5', '4', '3', '2']);
    expect(first.paging).toMatchObject({ start: 0, count: 5, links: [{ rel: 'next' }] });
    const [next] = Object.values(first.paging?.links ?? {});
    const last = ask(String(next?.href).slice(1), { headers: { 'x-restli-method': 'FINDER' } });
    expect(last.body.paging).toEqual({ start: 5, count: 5, links: [] });
    expect(Object.values(last.body.elements ?? {})).toHaveLength(2);
    expect(pageOf('&count=7').paging).toMatchObject({ links: [] });
    expect(pageOf('').paging).toEqual({ start: 0, count: 10, links: [] });
    expect(list('&count=101').status).toBe(400);
  });

  it('a second removal is a 204 again, one of a post that never was a 404', () => {
    const { post, urnOf, ask } = talk();
    const urn = urnOf(post());
    const way = { method: 'DELETE', headers: { 'x-restli-method': 'DELETE' } } as const;
    const path = `rest/posts/${enc(urn)}`;
    expect([ask(path, way).status, ask(path, way).status]).toEqual([204, 204]);
    expect(ask(one(urn)).status).toBe(404);
    expect(ask(`rest/posts/${enc('urn:li:share:7000000000000000999')}`, way).status).toBe(404);
  });

  it('a change needs its method, and no field but the words is changed', () => {
    const { post, urnOf, ask } = talk();
    const path = `rest/posts/${enc(urnOf(post()))}`;
    const headers = { 'x-restli-method': 'PARTIAL_UPDATE' };
    const body = { patch: { $set: { commentary: 'New' } } };
    expect(ask(path, { body }).status).toBe(400);
    const more = { patch: { $set: { commentary: 'New', visibility: 'PUBLIC' } } };
    expect(ask(path, { body: more, headers }).status).toBe(400);
    expect(ask(path, { body, headers })).toMatchObject({ status: 204, body: null });
  });
});

describe('comments, names and figures', () => {
  const spoken = () => {
    const talking = talk();
    const urn = talking.urnOf(talking.post());
    const comments = (target: string) => `rest/socialActions/${enc(target)}/comments`;
    const say = (text: string, under?: string) =>
      talking.front.comment(urn, {
        text,
        author: { ref: 'urn:li:person:zZ9yXw', name: 'Ada Example' },
        now: talking.at(),
        ...(under === undefined ? {} : { under }),
      }).externalId;
    return { ...talking, urn, comments, say };
  };

  it('a post without comments is a readable 404, a comment without answers an empty list', () => {
    const { ask, urn, comments, say } = spoken();
    expect(ask(comments(urn))).toMatchObject({ status: 404, body: { status: 404 } });
    const comment = say('Nice');
    expect(ask(comments(comment))).toMatchObject({ status: 200, body: { elements: [] } });
    // The address of an activity is not among those the page lists.
    const thread = /activity:[0-9]+/.exec(comment)?.[0] ?? '';
    expect(ask(comments(`urn:li:${thread}`)).status).toBe(400);
  });

  it('a comment has one number in `id` and in its URN, and the thread asked for as `object`', () => {
    const { ask, urn, comments, say } = spoken();
    const comment = say('Nice');
    const under = say('Yes', comment);
    const [above] = Object.values(ask(comments(urn)).body.elements ?? {});
    const [below] = Object.values(ask(comments(comment)).body.elements ?? {});
    expect(above).toMatchObject({ commentUrn: comment, object: urn, message: { text: 'Nice' } });
    expect(above).not.toHaveProperty('parentComment');
    expect(below).toMatchObject({ commentUrn: under, parentComment: comment });
    for (const each of [above, below]) {
      expect(String(each?.commentUrn).endsWith(`,${each?.id})`)).toBe(true);
    }
    expect(comment).toContain(String(below?.object));
  });

  it('a comment under the thread of another post is not there', () => {
    const { ask, urn, post, urnOf, say, comments } = spoken();
    const id = /,([0-9]+)\)$/.exec(say('Nice'))?.[1];
    const other = urnOf(post({ commentary: 'Another' }));
    expect(ask(`${comments(urn)}/${id}`).status).toBe(200);
    expect(ask(`${comments(other)}/${id}`).status).toBe(404);
  });

  it('an answer has its actor, its object and its parent, or it is refused', () => {
    const { ask, urn, comments, say } = spoken();
    const comment = say('Nice');
    const body = {
      actor: ORG,
      object: urn,
      parentComment: comment,
      message: { text: 'Thanks' },
    };
    for (const [wrong, status] of [
      [{ actor: 'urn:li:person:aB3dEf' }, 400],
      [{ actor: 'urn:li:organization:1000002' }, 403],
      [{ object: undefined }, 400],
      [{ object: 'urn:li:share:7000000000000000999' }, 400],
      [{ parentComment: undefined }, 400],
      [{ message: { text: ' ' } }, 400],
      [{ content: [] }, 403],
    ] as const) {
      expect(ask(comments(comment), { body: { ...body, ...wrong } }).status).toBe(status);
    }
    expect(ask(comments(comment)).body.elements).toEqual([]);
    expect(ask(comments(comment), { body })).toMatchObject({ status: 201, body: { object: urn } });
    expect(Object.values(ask(comments(comment)).body.elements ?? {})).toHaveLength(1);
  });

  it('an organisation nobody knows is an entry of 404 in a 200', () => {
    const said = talk().ask('rest/organizationsLookup?ids=List(1000001,9000009)');
    expect(said).toMatchObject({
      status: 200,
      body: {
        results: { 1000001: { id: 1_000_001, localizedName: 'Page 1' } },
        statuses: { 1000001: 200, 9000009: 404 },
        errors: { 9000009: { status: 404, message: 'Organization 9000009 is inactive' } },
      },
    });
    expect(Object.keys(said.body.results ?? {})).toEqual(['1000001']);
  });

  it('a person comes under `(id:…)`, and one nobody knows does not', () => {
    const { ask, say } = spoken();
    say('Nice');
    const { results } = ask('v2/people?ids=List((id:zZ9yXw),(id:none))').body;
    expect(results).toEqual({
      '(id:zZ9yXw)': {
        id: 'zZ9yXw',
        localizedFirstName: 'Ada',
        localizedLastName: 'Example',
      },
    });
  });

  it('a notice of another account, of another act or of before is not told', () => {
    const { ask, say, at } = spoken();
    const before = Date.parse(at());
    const comment = say('Nice');
    const after = before + 60_000;
    const rows = (org: string, actions: string, start: number) =>
      Object.values(
        ask(
          `rest/organizationalEntityNotifications?q=criteria&actions=List(${actions})&organizationalEntity=${enc(org)}&timeRange=(start:${start})`,
        ).body.elements ?? {},
      );
    expect(rows(ORG, 'COMMENT', before)).toMatchObject([
      { organizationalEntity: ORG, generatedActivity: comment, action: 'COMMENT' },
    ]);
    expect(rows('urn:li:organization:1000002', 'COMMENT', before)).toEqual([]);
    expect(rows(ORG, 'COMMENT_DELETE', before)).toEqual([]);
    expect(rows(ORG, 'COMMENT', after)).toEqual([]);
  });

  it('"Shares with no actions or impressions are not included in the list of elements"', () => {
    const { ask, urn, front } = spoken();
    const path = `rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${enc(ORG)}&shares=List(${enc(urn)})`;
    expect(ask(path).body.elements).toEqual([]);
    front.setFigures(urn, { shown: 7, clicks: 2 });
    const [row] = Object.values(ask(path).body.elements ?? {});
    expect(row).toMatchObject({
      share: urn,
      totalShareStatistics: { impressionCount: 7, clickCount: 2, likeCount: 0 },
    });
    expect(row?.totalShareStatistics).not.toHaveProperty('uniqueImpressionsCount');
  });
});

describe('the little format, by its page', () => {
  it.each([
    ['Follow best practices #coding', 'Follow best practices #coding'],
    ['{hashtag|\\#|MyTestTag}', '#MyTestTag'],
    ['{hashtag|#|MyTestTag}', '#MyTestTag'],
    ['{hashtag|＃|a\\_b}!', '＃a_b!'],
    ['\\#no \\{\\}\\|\\@\\[\\]\\(\\)\\<\\>\\\\\\*\\_\\~', '#no {}|@[]()<>\\*_~'],
    ['', ''],
  ])('%s reads as %s', (text, plain) => {
    const read = readLittle(text);
    expect(read && plainOf(read)).toBe(plain);
    // What is given back reads as the same.
    const again = read && readLittle(writeLittle(read));
    expect(again).toEqual(read);
  });

  it('gives a hashtag back in the two ways of the grammar: only `#` is a reserved sign', () => {
    const read = readLittle('#a {hashtag|＃|b}') ?? [];
    expect(writeLittle(read)).toBe('{hashtag|\\#|a} {hashtag|＃|b}');
  });

  it.each([
    'a (b)',
    'a_b',
    '50 \\% off',
    'the end \\',
    '# alone',
    '{hashtag|\\#|}',
    '{hashtag|\\#|a',
    '{hashtag|a|b}',
    '{hashtag|\\＃|a}',
    '{other|#|a}',
    '@[Name](urn:li:organization:1000001)',
  ])('%s has no reading', (text) => {
    expect(readLittle(text)).toBeNull();
  });
});

it('the small LinkedIn knows nothing of the code under test: only the stage takes the wire itself', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const files = readdirSync(here).filter((name) => !name.endsWith('.test.ts'));
  expect(files.length).toBeGreaterThan(8);
  const imports = files.flatMap((name) =>
    [...readFileSync(join(here, name), 'utf8').matchAll(/from '([^']*\/src\/[^']*)'/g)].map(
      ([, from]) => `${name} ${from}`,
    ),
  );
  expect(imports).toEqual(['stage.ts ../../src/index.ts']);
});
