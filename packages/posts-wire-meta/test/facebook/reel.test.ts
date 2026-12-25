// @vitest-environment node
// `src/facebook/reel.ts`: a Reel from the plan to Meta's "accepted", and the table of its states.
import {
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
  prepareReel,
  publishReel,
  readPrepareReel,
  readPublishReel,
  reelState,
} from '../../src/facebook/reel.ts';
import { get } from '../../src/request.ts';

const G = 'https://graph.facebook.com/v27.0';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const HEADERS = {
  authorization: 'Bearer {{secret:oauthAccessToken}}',
  'content-type': 'application/json',
};
const SECRETS = ['oauthAccessToken', 'appSecretProof'];
const ADDRESS = 'https://rupload.facebook.com/video-upload/v27.0/8001';
const FILE = 'https://files.example/v.mp4?signature=s';
const UNCLEAR = { ok: false, error: { class: 'unclear', code: 'unknown', retryAfterMs: null } };
const WAIT = { kind: 'wait', ms: 60_000, most: 5 };

const video = (more: Partial<SendMedia> = {}) =>
  mediaOf({ kind: 'video', format: 'mp4', height: 1920, seconds: 30, url: FILE, ...more });
const plan = (more: Partial<SendPlan> = {}) =>
  planOf('3001', { media: [video()], text: 'A Reel', ...more });
const BEGUN: Prepared = { ...NOTHING_PREPARED, draftId: '8001', addresses: { reel: ADDRESS } };
const SENT: Prepared = { ...BEGUN, values: { sent: '1' } };
const READY: Prepared = { ...BEGUN, values: { sent: '1', ready: '1' } };

const BEGIN_ANSWER = json(200, { video_id: '8001', upload_url: ADDRESS });
const SUCCESS = json(200, { success: true });
const status = (
  videoStatus: string | undefined,
  uploading?: string,
  processing?: string,
  publishing?: string,
  publishStatus?: string,
  extra: object = {},
) => {
  const phase = (state: string | undefined, more: object = {}) => ({
    ...(state === undefined ? {} : { status: state }),
    ...more,
  });
  return {
    status: {
      ...(videoStatus === undefined ? {} : { video_status: videoStatus }),
      uploading_phase: phase(uploading),
      processing_phase: phase(processing, extra),
      publishing_phase: phase(
        publishing,
        publishStatus === undefined ? {} : { publish_status: publishStatus },
      ),
    },
  };
};
const READY_ANSWER = json(200, status('upload_complete', 'complete', 'not_started', 'not_started'));

const post = (path: string, body: object) => ({
  method: 'POST',
  url: `${G}${path}?${PROOF}`,
  headers: HEADERS,
  body: JSON.stringify(body),
  secrets: SECRETS,
});
const START = post('/3001/video_reels', { upload_phase: 'start' });
const UPLOAD = {
  method: 'POST',
  url: ADDRESS,
  headers: { authorization: 'OAuth {{secret:oauthAccessToken}}', file_url: FILE },
  secrets: ['oauthAccessToken'],
  uploadOf: 'reel',
};
const ASK = {
  method: 'GET',
  url: `${G}/8001?fields=status&${PROOF}`,
  headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
  secrets: SECRETS,
  account: '3001',
};
const FINISH = post('/3001/video_reels', {
  upload_phase: 'finish',
  video_id: '8001',
  video_state: 'PUBLISHED',
  description: 'A Reel',
});

function walked(t: SendPlan, answers: WireResponse[]) {
  const seen: WireRequest[] = [];
  const keep = <T extends WireRequest | null>(r: T): T => {
    if (r !== null) seen.push(r);
    return r;
  };
  const w = walk(
    {
      network: 'facebook',
      hosts: ['graph.facebook.com'],
      uploadHosts: ['rupload.facebook.com'],
      errorOf,
      accountOf: accountOfFacebook,
      prepare: (p, done) => keep(prepareReel(p, done)),
      readPrepare: readPrepareReel,
      publish: (p, done) => keep(publishReel(p, done)),
      readPublish: (r, _t, done) => readPublishReel(r, done),
      // The look comes with TPO10S08.
      look: (p, done) => get(`/${done.draftId}`, { fields: 'status' }, p.account.externalId),
      readLook: () => failed('unclear', 'unknown'),
    },
    t,
    answers,
  );
  return { w, seen };
}

describe('from the plan to accepted', () => {
  it('begins, uploads by address, asks, finishes', () => {
    const { w, seen } = walked(plan(), [BEGIN_ANSWER, SUCCESS, READY_ANSWER, SUCCESS]);
    expect(seen).toStrictEqual([START, UPLOAD, ASK, FINISH]);
    expect(w.published).toStrictEqual({ state: 'accepted', externalId: '8001' });
    expect(w.done).toStrictEqual(READY);
    expect(w.calls).toHaveLength(4);
  });

  it('a wait ends the walk and the same question is asked again', () => {
    const working = json(200, status('processing', 'in_progress', 'in_progress', 'not_started'));
    const { w, seen } = walked(plan(), [BEGIN_ANSWER, SUCCESS, working]);
    expect(w.last).toStrictEqual({ ok: true, value: WAIT });
    expect(w.done).toStrictEqual(SENT);
    expect(seen.at(-1)).toStrictEqual(ASK);
    expect(prepareReel(plan(), w.done)).toStrictEqual(ASK);
  });

  it('a finish with a post_id names it in otherIds', () => {
    const answer = json(200, { success: true, post_id: '9001' });
    expect(readPublishReel(answer, READY)).toStrictEqual({
      ok: true,
      value: { state: 'accepted', externalId: '8001', otherIds: ['9001'] },
    });
    // One that cannot be read, and one that is the video itself, name nothing further.
    for (const post_id of ['x', '8001']) {
      expect(readPublishReel(json(200, { success: true, post_id }), READY)).toStrictEqual({
        ok: true,
        value: { state: 'accepted', externalId: '8001' },
      });
    }
    // Without the video's id a look could not ask about it.
    expect(readPublishReel(answer, NOTHING_PREPARED)).toStrictEqual(UNCLEAR);
  });

  it.each([[{}], [{ success: false }], [{ video_id: '8001' }]])(
    'a finish answered with %j is unclear',
    (body) => {
      expect(readPublishReel(json(200, body), READY)).toStrictEqual(UNCLEAR);
    },
  );

  it('marks a file made with AI and leaves an empty text out', () => {
    const r = publishReel(plan({ text: '', media: [video({ ai: true })] }), READY);
    expect(JSON.parse(r.body as string)).toStrictEqual({
      upload_phase: 'finish',
      video_id: '8001',
      video_state: 'PUBLISHED',
      is_ai_generated: true,
    });
  });

  it.each([NOTHING_PREPARED, BEGUN, SENT, READY])(
    'goes on from done alone, through JSON and back (%#)',
    (done) => {
      const back = JSON.parse(JSON.stringify(done)) as Prepared;
      const expected = [START, UPLOAD, ASK, null][
        [NOTHING_PREPARED, BEGUN, SENT, READY].indexOf(done)
      ];
      expect(prepareReel(plan(), back)).toStrictEqual(expected);
    },
  );

  it('later times move nothing: no end is known', () => {
    const t = plan({ now: '2027-02-01T00:00:00.000Z' });
    const read = readPrepareReel(BEGIN_ANSWER, t, NOTHING_PREPARED);
    expect(read).toStrictEqual({ ok: true, value: BEGUN });
    expect(prepareReel(t, SENT)).toStrictEqual(ASK);
  });
});

describe('the begin', () => {
  it.each<[string, object]>([
    ['no id', { upload_url: ADDRESS }],
    ['no address', { video_id: '8001' }],
    ['the Page as the video', { video_id: '3001', upload_url: ADDRESS }],
    ['another host', { video_id: '8001', upload_url: 'https://evil.example/video-upload/8001' }],
    [
      'a host that only starts so',
      { video_id: '8001', upload_url: 'https://rupload.facebook.com.evil.example/x' },
    ],
    ['http', { video_id: '8001', upload_url: 'http://rupload.facebook.com/video-upload/8001' }],
    ['user info', { video_id: '8001', upload_url: 'https://a@rupload.facebook.com/x' }],
    ['a placeholder', { video_id: '8001', upload_url: `${ADDRESS}?x={{secret:oauthAccessToken}}` }],
    ['a space', { video_id: '8001', upload_url: `${ADDRESS} x` }],
    ['a port', { video_id: '8001', upload_url: 'https://rupload.facebook.com:444/x' }],
    ['a fragment', { video_id: '8001', upload_url: `${ADDRESS}#x` }],
    ['a backslash', { video_id: '8001', upload_url: `${ADDRESS}\\x` }],
  ])('with %s is unclear', (_name, body) => {
    expect(readPrepareReel(json(200, body), plan(), NOTHING_PREPARED)).toStrictEqual(UNCLEAR);
    expect(NOTHING_PREPARED.draftId).toBeNull();
  });
});

describe('the upload', () => {
  it('takes success alone as sent', () => {
    expect(readPrepareReel(SUCCESS, plan(), BEGUN)).toStrictEqual({ ok: true, value: SENT });
  });

  it.each<[string, WireResponse]>([
    ['success false', json(200, { success: false })],
    ['nothing', json(200, {})],
    ['a 500', json(500, { success: true })],
    ['a 200 with debug_info', json(200, { debug_info: { retriable: false } })],
  ])('answered with %s is unclear and leaves done', (_name, answer) => {
    const before = JSON.stringify(BEGUN);
    expect(readPrepareReel(answer, plan(), BEGUN)).toStrictEqual(UNCLEAR);
    expect(JSON.stringify(BEGUN)).toBe(before);
  });

  it('a refusal in debug_info is refused, upload, never media', () => {
    const answer = json(400, { debug_info: { retriable: false, message: 'x' } });
    expect(readPrepareReel(answer, plan(), BEGUN)).toStrictEqual(failed('refused', 'upload'));
  });

  it.each([
    'https://files.example/ä.mp4',
    'https://files.example/a b.mp4',
    'https://files.example/a\r\nx: 1',
    'https://files.example/{{secret:oauthAccessToken}}',
  ])('a file address %j cannot stand in a header', (url) => {
    expect(() => prepareReel(plan({ media: [video({ url })] }), BEGUN)).toThrow(TypeError);
  });

  it('the file address stands in file_url alone', () => {
    for (const [done, r] of [
      [NOTHING_PREPARED, START],
      [SENT, ASK],
    ] as const) {
      expect(JSON.stringify(prepareReel(plan(), done))).toBe(JSON.stringify(r));
    }
    expect(JSON.stringify(publishReel(plan(), READY))).not.toContain('files.example');
    const upload = prepareReel(plan(), BEGUN) as WireRequest;
    expect(upload.url + String(upload.body)).not.toContain('files.example');
    expect(accountOfFacebook(upload)).toBeNull();
  });

  it('refuses an address out of done that is none of the upload host, without naming it', () => {
    for (const reel of ['https://evil.example/s3cr3t', `${ADDRESS}{{x}}`, undefined]) {
      const done = { ...BEGUN, addresses: reel === undefined ? {} : { reel } } as Prepared;
      expect(() => prepareReel(plan(), done)).toThrow(/^no address of the upload host$/);
    }
  });
});

type Seen = [string | undefined, string?, string?, string?, string?, object?];
type State = 'public' | 'working' | 'unseen' | 'failed' | 'gone' | null;
/** `prepare`'s answer to a row: a class and code, "ready" or "wait". */
type Then = 'unclear' | 'gone' | 'media' | 'ready' | 'wait';
const ROWS: [string, Seen, State, Then][] = [
  ['published', ['ready', 'complete', 'complete', 'complete', 'published'], 'public', 'unclear'],
  [
    'published, though expired',
    ['expired', 'error', 'error', 'error', 'published'],
    'public',
    'unclear',
  ],
  [
    'published without video_status',
    [undefined, undefined, undefined, undefined, 'published'],
    'public',
    'unclear',
  ],
  ['no video_status', [undefined, 'complete'], null, 'unclear'],
  ['a video_status nobody named', ['published', 'complete'], null, 'unclear'],
  ['a phase status nobody named', ['ready', 'done'], null, 'unclear'],
  [
    'a processing status nobody named',
    ['ready', 'complete', 'queued', 'not_started'],
    null,
    'unclear',
  ],
  ['a publishing status nobody named', ['ready', 'complete', 'complete', 'soon'], null, 'unclear'],
  [
    'a publish_status nobody named',
    ['ready', 'complete', 'complete', 'completed', 'live'],
    null,
    'unclear',
  ],
  // With `not_started` these would else be `unseen`, and a look would allow a second finish.
  [
    'a publish_status nobody named, not started',
    ['ready', 'complete', 'complete', 'not_started', 'live'],
    null,
    'unclear',
  ],
  [
    'an uploading status nobody named, not started',
    ['ready', 'done', 'complete', 'not_started'],
    null,
    'unclear',
  ],
  ['expired', ['expired', 'complete'], 'gone', 'gone'],
  ['error', ['error', 'complete'], 'failed', 'media'],
  ['upload_failed', ['upload_failed', 'error'], 'failed', 'media'],
  [
    'upload_failed alone',
    ['upload_failed', 'in_progress', 'not_started', 'not_started'],
    'failed',
    'media',
  ],
  [
    'an error of a phase as a text',
    ['ready', 'complete', 'complete', 'not_started', undefined, { error: 'x' }],
    'failed',
    'media',
  ],
  [
    'an empty text as an error',
    ['ready', 'complete', 'complete', 'not_started', undefined, { error: '' }],
    'unseen',
    'ready',
  ],
  ['a phase in error', ['processing', 'complete', 'error', 'not_started'], 'failed', 'media'],
  [
    'publish_status error',
    ['ready', 'complete', 'complete', 'not_started', 'error'],
    'failed',
    'media',
  ],
  [
    'an error of a phase',
    [
      'processing',
      'complete',
      'not_started',
      'not_started',
      undefined,
      { error: { message: 'x' } },
    ],
    'failed',
    'media',
  ],
  [
    'errors of a phase',
    ['processing', 'complete', 'not_started', 'not_started', undefined, { errors: [1] }],
    'failed',
    'media',
  ],
  [
    'empty errors',
    ['ready', 'complete', 'complete', 'not_started', undefined, { errors: [], error: {} }],
    'unseen',
    'ready',
  ],
  ['publishing', ['ready', 'complete', 'complete', 'in_progress'], 'working', 'unclear'],
  [
    'publishing a draft',
    ['ready', 'complete', 'complete', 'in_progress', 'draft'],
    'working',
    'unclear',
  ],
  // What may stand on the Page, or is on its way there, is never begun anew.
  [
    'publishing, though expired',
    ['expired', 'complete', 'complete', 'in_progress'],
    'working',
    'unclear',
  ],
  [
    'publishing, though in error',
    ['error', 'complete', 'complete', 'in_progress'],
    'working',
    'unclear',
  ],
  [
    'publishing, though a phase failed',
    ['processing', 'complete', 'error', 'in_progress'],
    'working',
    'unclear',
  ],
  [
    'publishing, though publish_status error',
    ['ready', 'complete', 'complete', 'in_progress', 'error'],
    'working',
    'unclear',
  ],
  [
    'publishing done, though expired',
    ['expired', 'complete', 'complete', 'complete'],
    null,
    'unclear',
  ],
  [
    'publishing done, though in error',
    ['error', 'complete', 'complete', 'completed'],
    null,
    'unclear',
  ],
  [
    'publishing done, though a phase failed',
    ['ready', 'complete', 'error', 'complete'],
    null,
    'unclear',
  ],
  [
    'publishing done with an error',
    ['ready', 'complete', 'complete', 'complete', 'error'],
    'failed',
    'media',
  ],
  ['publishing failed', ['ready', 'complete', 'complete', 'error'], 'failed', 'media'],
  ['expired before the finish', ['expired', 'complete', 'complete', 'not_started'], 'gone', 'gone'],
  ['a draft', ['ready', 'complete', 'complete', 'completed', 'draft'], 'unseen', 'ready'],
  [
    'a draft still uploading',
    ['uploading', 'in_progress', 'not_started', 'not_started', 'draft'],
    'unseen',
    'wait',
  ],
  [
    'scheduled',
    ['upload_complete', undefined, 'complete', 'complete', 'scheduled'],
    'unseen',
    'ready',
  ],
  [
    'processing, uploaded',
    ['processing', 'completed', 'in_progress', 'not_started'],
    'working',
    'ready',
  ],
  [
    'processing, not uploaded',
    ['processing', 'in_progress', 'in_progress', 'not_started'],
    'working',
    'wait',
  ],
  [
    'not started, ready by video_status',
    ['ready', undefined, 'completed', 'not_started'],
    'unseen',
    'ready',
  ],
  [
    'not started, uploading',
    ['uploading', 'not_started', 'not_started', 'not_started'],
    'unseen',
    'wait',
  ],
  [
    'complete without publish_status',
    ['ready', 'complete', 'complete', 'complete'],
    null,
    'unclear',
  ],
  ['nothing about publishing', ['ready', 'complete', 'complete'], null, 'unclear'],
];

describe('the table of states', () => {
  it.each(ROWS)('%s', (_name, seen, state, then) => {
    const body = status(...seen);
    expect(reelState(body)?.state ?? null).toBe(state);
    const before = JSON.stringify(SENT);
    const read = readPrepareReel(json(200, body), plan(), SENT);
    const expected = {
      unclear: UNCLEAR,
      gone: failed('not_found', 'draft_gone'),
      media: failed('refused', 'media'),
      ready: { ok: true, value: READY },
      wait: { ok: true, value: WAIT },
    }[then];
    expect(read).toStrictEqual(expected);
    expect(JSON.stringify(SENT)).toBe(before);
  });

  it.each([
    ['processing', 'complete', true],
    ['processing', 'completed', true],
    ['upload_complete', 'in_progress', true],
    ['ready', undefined, true],
    ['processing', 'in_progress', false],
  ])('%s with uploading %s says whether the upload is complete', (videoStatus, uploading, yes) => {
    const body = status(videoStatus, uploading, 'in_progress', 'not_started');
    expect(reelState(body)).toStrictEqual({ state: 'working', uploaded: yes });
  });

  it.each([null, undefined, 1, 'x', {}, { status: 'ready' }])('reads %j as nothing', (body) => {
    expect(reelState(body)).toBeNull();
    expect(readPrepareReel(json(200, body), plan(), SENT)).toStrictEqual(UNCLEAR);
  });
});

describe('what no caller may give', () => {
  it.each<[string, Partial<SendPlan>]>([
    ['no file', { media: [] }],
    ['two files', { media: [video(), video()] }],
    ['a picture', { media: [mediaOf()] }],
    ['a picture said to be mp4', { media: [video({ kind: 'picture' })] }],
    ['an empty address', { media: [video({ url: '' })] }],
    ['a mov', { media: [video({ format: 'mov' })] }],
    ['no address', { media: [video({ url: null })] }],
    ['a link', { link: { url: 'https://example.com', title: null } }],
  ])('%s', (_name, more) => {
    expect(() => prepareReel(plan(more), NOTHING_PREPARED)).toThrow(TypeError);
    expect(() => publishReel(plan(more), READY)).toThrow(TypeError);
  });

  it.each(['1,2', 'x', '3002/feed', '3001_1'])('a video id %j out of done', (draftId) => {
    for (const done of [BEGUN, SENT]) {
      expect(() => prepareReel(plan(), { ...done, draftId })).toThrow(TypeError);
    }
    expect(() => publishReel(plan(), { ...READY, draftId })).toThrow(TypeError);
  });

  it('publish without a video id', () => {
    expect(() => publishReel(plan(), NOTHING_PREPARED)).toThrow(TypeError);
  });
});

describe('the bytes', () => {
  const text = 'a "b"\n \u{1F600} שלום {{secret:oauthAccessToken}} {"access_token":"x"}';
  const deep = <T>(x: T): T => {
    if (typeof x === 'object' && x !== null) Object.values(x).forEach(deep);
    return Object.freeze(x);
  };

  it('the same input gives the same bytes and nothing is changed', () => {
    const t = deep(plan({ text }));
    for (const done of [NOTHING_PREPARED, BEGUN, SENT].map((d) => deep(structuredClone(d)))) {
      expect(JSON.stringify(prepareReel(t, done))).toBe(JSON.stringify(prepareReel(t, done)));
    }
    expect(readPrepareReel(SUCCESS, t, deep(structuredClone(BEGUN))).ok).toBe(true);
    expect(
      JSON.parse(publishReel(t, deep(structuredClone(READY))).body as string).description,
    ).toBe(text);
  });
});
