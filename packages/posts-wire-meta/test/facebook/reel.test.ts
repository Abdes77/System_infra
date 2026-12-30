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
import { type Random, seeded } from '../../../ads-signals/test/random.ts';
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
import { facebook } from '../../src/facebook/wire.ts';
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
const UNCLEAR = failed('unclear', 'unknown');
const WAIT = { kind: 'wait', ms: 60_000, most: 5 };

const video = (more: Partial<SendMedia> = {}) =>
  mediaOf({ kind: 'video', format: 'mp4', height: 1920, seconds: 30, url: FILE, ...more });
const plan = (more: Partial<SendPlan> = {}) =>
  planOf('3001', { media: [video()], text: 'A Reel', ...more });
const NOW = '2027-01-04T08:00:00.000Z';
const later = (seconds: number, from = NOW) =>
  new Date(Date.parse(from) + seconds * 1000).toISOString();
const ago = (seconds: number) => later(-seconds);
/** The same `done` with other `values`; undefined takes one away. */
const having = (done: Prepared, more: Record<string, string | undefined>): Prepared =>
  JSON.parse(JSON.stringify({ ...done, values: { ...done.values, ...more } }));
const BEGUN: Prepared = {
  ...NOTHING_PREPARED,
  values: { files: '["m1"]', begun: NOW },
  draftId: '8001',
  addresses: { reel: ADDRESS },
};
const SENT = having(BEGUN, { sent: '1' });
const READY = having(SENT, { ready: NOW });
const ANEW: Prepared = { ...NOTHING_PREPARED, values: { again: '1' } };
const GONE = failed('not_found', 'draft_gone');
const MEDIA = failed('refused', 'media');
const UPLOAD_REFUSED = failed('refused', 'upload');
const ALREADY = failed('unclear', 'already_public');

const BEGIN_ANSWER = json(200, { video_id: '8001', upload_url: ADDRESS });
const SUCCESS = json(200, { success: true });
const errorAnswer = (code: number, error_subcode?: number, headers = {}) =>
  json(400, { error: { message: 'Text', code, error_subcode } }, headers);
/** What Meta answers to the question for the state. */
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
      readPublish: readPublishReel,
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
    expect(readPublishReel(answer, plan(), READY)).toStrictEqual({
      ok: true,
      value: { state: 'accepted', externalId: '8001', otherIds: ['9001'] },
    });
    // One that cannot be read, the video itself and the Page name nothing further.
    for (const post_id of ['x', '8001', 8001, '3001', 3001]) {
      expect(readPublishReel(json(200, { success: true, post_id }), plan(), READY)).toStrictEqual({
        ok: true,
        value: { state: 'accepted', externalId: '8001' },
      });
    }
    // Without the video's id a look could not ask about it.
    expect(readPublishReel(answer, plan(), NOTHING_PREPARED)).toStrictEqual(UNCLEAR);
  });

  it.each([[{}], [{ success: false }], [{ video_id: '8001' }]])(
    'a finish answered with %j is unclear',
    (body) => {
      expect(readPublishReel(json(200, body), plan(), READY)).toStrictEqual(UNCLEAR);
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
    expect(read).toStrictEqual({ ok: true, value: having(BEGUN, { begun: t.now }) });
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
  ])('answered with %s is unclear for a minute and leaves done', (_name, answer) => {
    const before = JSON.stringify(BEGUN);
    expect(readPrepareReel(answer, plan(), BEGUN)).toStrictEqual(
      failed('unclear', 'unknown', 60_000),
    );
    expect(JSON.stringify(BEGUN)).toBe(before);
  });

  // The state has to come before the next upload, whatever wait a header names.
  it.each<[string, WireResponse, number]>([
    ['a 500 with 5 seconds', json(500, {}, { 'retry-after': '5' }), 60_000],
    ['a 500 with 2 minutes', json(500, {}, { 'retry-after': '120' }), 120_000],
    ['100/33', errorAnswer(100, 33), 60_000],
    ['803', errorAnswer(803), 60_000],
    ['-2/2207020', errorAnswer(-2, 2207020), 60_000],
  ])('answered with %s waits long enough', (_name, answer, wait) => {
    const read = readPrepareReel(answer, plan(), BEGUN);
    expect(read).toStrictEqual(failed('unclear', 'unknown', wait));
    expect(prepareReel(plan({ now: later(wait / 1000) }), BEGUN)).toStrictEqual(ASK);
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
type State = 'public' | 'working' | 'unseen' | 'failed' | 'upload_failed' | 'gone' | null;
/** `prepare`'s answer to a row. `upload`: the wait, or a second upload when the first one was lost. */
type Then = 'unclear' | 'already' | 'gone' | 'media' | 'anew' | 'ready' | 'wait' | 'upload';
/** The name, the answer, its state, what follows, and the state were the publishing `not_started`. */
const ROWS: [string, Seen, State, Then, State][] = [
  [
    'published',
    ['ready', 'complete', 'complete', 'complete', 'published'],
    'public',
    'already',
    'unseen',
  ],
  [
    'published, though expired',
    ['expired', 'error', 'error', 'error', 'published'],
    'public',
    'already',
    'gone',
  ],
  [
    'published without video_status',
    [undefined, undefined, undefined, undefined, 'published'],
    'public',
    'already',
    null,
  ],
  ['no video_status', [undefined, 'complete'], null, 'unclear', null],
  ['a video_status nobody named', ['published', 'complete'], null, 'unclear', null],
  ['a phase status nobody named', ['ready', 'done'], null, 'unclear', null],
  [
    'a processing status nobody named',
    ['ready', 'complete', 'queued', 'not_started'],
    null,
    'unclear',
    null,
  ],
  [
    'a publishing status nobody named',
    ['ready', 'complete', 'complete', 'soon'],
    null,
    'unclear',
    'unseen',
  ],
  [
    'a publish_status nobody named',
    ['ready', 'complete', 'complete', 'completed', 'live'],
    null,
    'unclear',
    'unseen',
  ],
  // With `not_started` these would else be `unseen`, and a look would allow a second finish.
  [
    'a publish_status nobody named, not started',
    ['ready', 'complete', 'complete', 'not_started', 'live'],
    null,
    'unclear',
    'unseen',
  ],
  [
    'an uploading status nobody named, not started',
    ['ready', 'done', 'complete', 'not_started'],
    null,
    'unclear',
    null,
  ],
  // Without a word on the publishing nothing ends: the Reel may stand on the Page.
  ['expired', ['expired', 'complete'], null, 'unclear', 'gone'],
  ['error', ['error', 'complete'], null, 'unclear', 'failed'],
  ['upload_failed', ['upload_failed', 'error'], null, 'unclear', 'upload_failed'],
  [
    'upload_failed alone',
    ['upload_failed', 'in_progress', 'not_started', 'not_started'],
    'upload_failed',
    'anew',
    'upload_failed',
  ],
  [
    'the uploading phase in error',
    ['processing', 'error', 'not_started', 'not_started'],
    'upload_failed',
    'anew',
    'upload_failed',
  ],
  [
    'the upload and the publishing in error',
    ['upload_failed', 'error', 'not_started', 'error'],
    'failed',
    'media',
    'upload_failed',
  ],
  [
    'upload_failed beside publish_status error',
    ['upload_failed', 'error', 'not_started', 'not_started', 'error'],
    'failed',
    'media',
    'upload_failed',
  ],
  [
    'upload_failed beside a failed processing',
    ['upload_failed', 'error', 'error', 'not_started'],
    'failed',
    'media',
    'failed',
  ],
  [
    'upload_failed beside an error of the processing',
    ['upload_failed', 'error', 'not_started', 'not_started', undefined, { error: 'x' }],
    'failed',
    'media',
    'failed',
  ],
  [
    'error beside a failed uploading phase',
    ['error', 'error', 'not_started', 'not_started'],
    'failed',
    'media',
    'failed',
  ],
  [
    'upload_failed, though publishing',
    ['upload_failed', 'error', 'not_started', 'in_progress'],
    'working',
    'unclear',
    'upload_failed',
  ],
  [
    'upload_failed beside a draft',
    ['upload_failed', 'error', 'not_started', 'complete', 'draft'],
    null,
    'unclear',
    'upload_failed',
  ],
  [
    'an error of a phase as a text',
    ['ready', 'complete', 'complete', 'not_started', undefined, { error: 'x' }],
    'failed',
    'media',
    'failed',
  ],
  [
    'an empty text as an error',
    ['ready', 'complete', 'complete', 'not_started', undefined, { error: '' }],
    'unseen',
    'ready',
    'unseen',
  ],
  [
    'a phase in error',
    ['processing', 'complete', 'error', 'not_started'],
    'failed',
    'media',
    'failed',
  ],
  [
    'publish_status error',
    ['ready', 'complete', 'complete', 'not_started', 'error'],
    'failed',
    'media',
    'unseen',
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
    'failed',
  ],
  [
    'errors of a phase',
    ['processing', 'complete', 'not_started', 'not_started', undefined, { errors: [1] }],
    'failed',
    'media',
    'failed',
  ],
  [
    'empty errors',
    ['ready', 'complete', 'complete', 'not_started', undefined, { errors: [], error: {} }],
    'unseen',
    'ready',
    'unseen',
  ],
  ['publishing', ['ready', 'complete', 'complete', 'in_progress'], 'working', 'unclear', 'unseen'],
  [
    'publishing a draft',
    ['ready', 'complete', 'complete', 'in_progress', 'draft'],
    'working',
    'unclear',
    'unseen',
  ],
  // What may stand on the Page, or is on its way there, is never begun anew.
  [
    'publishing, though expired',
    ['expired', 'complete', 'complete', 'in_progress'],
    'working',
    'unclear',
    'gone',
  ],
  [
    'publishing, though in error',
    ['error', 'complete', 'complete', 'in_progress'],
    'working',
    'unclear',
    'failed',
  ],
  [
    'publishing, though a phase failed',
    ['processing', 'complete', 'error', 'in_progress'],
    'working',
    'unclear',
    'failed',
  ],
  [
    'publishing, though publish_status error',
    ['ready', 'complete', 'complete', 'in_progress', 'error'],
    'working',
    'unclear',
    'unseen',
  ],
  [
    'publishing done, though expired',
    ['expired', 'complete', 'complete', 'complete'],
    null,
    'unclear',
    'gone',
  ],
  [
    'publishing done, though in error',
    ['error', 'complete', 'complete', 'completed'],
    null,
    'unclear',
    'failed',
  ],
  [
    'publishing done, though a phase failed',
    ['ready', 'complete', 'error', 'complete'],
    null,
    'unclear',
    'failed',
  ],
  [
    'publishing done with an error',
    ['ready', 'complete', 'complete', 'complete', 'error'],
    'failed',
    'media',
    'unseen',
  ],
  [
    'publishing done with an error, and expired',
    ['expired', 'complete', 'complete', 'complete', 'error'],
    'gone',
    'gone',
    'gone',
  ],
  ['publishing failed', ['ready', 'complete', 'complete', 'error'], 'failed', 'media', 'unseen'],
  [
    'publishing failed, and expired',
    ['expired', 'complete', 'complete', 'error'],
    'gone',
    'gone',
    'gone',
  ],
  [
    'publishing failed, and in error',
    ['error', 'complete', 'complete', 'error'],
    'failed',
    'media',
    'failed',
  ],
  [
    'expired before the finish',
    ['expired', 'complete', 'complete', 'not_started'],
    'gone',
    'gone',
    'gone',
  ],
  ['a draft', ['ready', 'complete', 'complete', 'completed', 'draft'], 'unseen', 'ready', 'unseen'],
  [
    'a draft, though expired',
    ['expired', 'complete', 'complete', 'completed', 'draft'],
    null,
    'unclear',
    'gone',
  ],
  [
    'a draft still uploading',
    ['uploading', 'in_progress', 'not_started', 'not_started', 'draft'],
    'unseen',
    'wait',
    'unseen',
  ],
  [
    'scheduled',
    ['upload_complete', undefined, 'complete', 'complete', 'scheduled'],
    'unseen',
    'ready',
    'unseen',
  ],
  [
    'processing, uploaded',
    ['processing', 'completed', 'in_progress', 'not_started'],
    'working',
    'ready',
    'working',
  ],
  [
    'processing, not uploaded',
    ['processing', 'in_progress', 'in_progress', 'not_started'],
    'working',
    'wait',
    'working',
  ],
  [
    'processing, nothing uploaded',
    ['processing', 'not_started', 'in_progress', 'not_started'],
    'working',
    'wait',
    'working',
  ],
  [
    'not started, ready by video_status',
    ['ready', undefined, 'completed', 'not_started'],
    'unseen',
    'ready',
    'unseen',
  ],
  [
    'not started, uploading',
    ['uploading', 'not_started', 'not_started', 'not_started'],
    'unseen',
    'upload',
    'unseen',
  ],
  [
    'complete without publish_status',
    ['ready', 'complete', 'complete', 'complete'],
    null,
    'unclear',
    'unseen',
  ],
  // As `working` it would be ready, and a second finish would follow one that may stand there.
  [
    'processing, though publishing is complete without publish_status',
    ['processing', 'complete', 'in_progress', 'complete'],
    null,
    'unclear',
    'working',
  ],
  ['nothing about publishing', ['ready', 'complete', 'complete'], null, 'unclear', 'unseen'],
];
const next = (then: Then, done: Prepared) =>
  ({
    unclear: UNCLEAR,
    already: ALREADY,
    gone: GONE,
    media: MEDIA,
    anew: { ok: true, value: ANEW },
    ready: { ok: true, value: having(done, { sent: '1', ready: NOW }) },
    wait: { ok: true, value: WAIT },
    upload: {
      ok: true,
      value: done.values.sent === undefined ? having(done, { begun: NOW }) : WAIT,
    },
  })[then];
/** Asked for the first time, before a finish that may be a second one, and before a second upload. */
const ASKED: [string, Prepared][] = [
  ['after the upload', SENT],
  ['with ready a minute old', having(READY, { ready: ago(60) })],
  ['with begun a minute old', having(BEGUN, { begun: ago(60) })],
];

describe('the table of states', () => {
  it.each(ROWS)('%s', (_name, seen, state, then) => {
    const body = status(...seen);
    expect(reelState(body)?.state ?? null).toBe(state);
    for (const [when, done] of ASKED) {
      expect(prepareReel(plan(), done), when).toStrictEqual(ASK);
      const before = JSON.stringify(done);
      const read = readPrepareReel(json(200, body), plan(), done);
      expect(read, when).toStrictEqual(next(then, done));
      expect(JSON.stringify(done)).toBe(before);
    }
  });

  it.each(ROWS)('%s: with publishing not_started, without it, and with it as a text', (...row) => {
    const [name, seen, , , notStarted] = row;
    const { publishing_phase: _said, ...rest } = status(...seen).status;
    const saying = (more: object) => ({ status: { ...rest, ...more } });
    const begun = saying({ publishing_phase: { status: 'not_started' } });
    expect(reelState(begun)?.state ?? null).toBe(notStarted);
    // Only the word that Meta works on the file needs none on the publishing.
    const silent = name.startsWith('processing, ') ? 'working' : null;
    for (const body of [saying({}), saying({ publishing_phase: 'not_started' })]) {
      expect(reelState(body)?.state ?? null).toBe(silent);
      const read = readPrepareReel(json(200, body), plan(), SENT);
      if (silent === null) expect(read).toStrictEqual(UNCLEAR);
      else expect(read.ok).toBe(true);
    }
  });

  it.each(ASKED)('nothing found %s is unclear: it can be a missing right', (_when, done) => {
    for (const answer of [errorAnswer(100, 33), errorAnswer(803), errorAnswer(-2, 2207020)]) {
      expect(readPrepareReel(answer, plan(), done)).toStrictEqual(UNCLEAR);
      const waiting = readPrepareReel({ ...answer, headers: { 'retry-after': '7' } }, plan(), done);
      expect(waiting).toStrictEqual(failed('unclear', 'unknown', 7_000));
    }
  });

  it('an answer about another video is unclear, one without an id counts', () => {
    for (const [, seen, , then] of ROWS) {
      for (const id of ['8002', '3001', '8001_1', 'x', '', null, 8002]) {
        const read = readPrepareReel(json(200, { ...status(...seen), id }), plan(), SENT);
        expect(read).toStrictEqual(UNCLEAR);
      }
      for (const id of ['8001', 8001, undefined]) {
        const read = readPrepareReel(json(200, { ...status(...seen), id }), plan(), SENT);
        expect(read).toStrictEqual(next(then, SENT));
      }
    }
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

describe('a failed upload', () => {
  const FORMS: [string, object][] = [
    ['video_status', status('upload_failed', 'in_progress', 'not_started', 'not_started')],
    ['the phase', status('processing', 'error', 'not_started', 'not_started')],
    [
      'an error of the phase',
      {
        status: {
          video_status: 'processing',
          uploading_phase: { status: 'in_progress', error: { message: 'x' } },
          publishing_phase: { status: 'not_started' },
        },
      },
    ],
    [
      'errors of the phase',
      {
        status: {
          video_status: 'uploading',
          uploading_phase: { errors: [{ code: 1 }] },
          publishing_phase: { status: 'not_started' },
        },
      },
    ],
  ];

  it.each(FORMS)('by %s is begun anew once, then refused', (_name, body) => {
    expect(reelState(body)?.state).toBe('upload_failed');
    const failing = json(200, body);
    expect(readPrepareReel(failing, plan(), SENT)).toStrictEqual({ ok: true, value: ANEW });
    expect(prepareReel(plan(), ANEW)).toStrictEqual(START);
    const begun = readPrepareReel(BEGIN_ANSWER, plan(), ANEW);
    expect(begun).toStrictEqual({ ok: true, value: having(BEGUN, { again: '1' }) });
    const second = having(SENT, { again: '1' });
    expect(readPrepareReel(SUCCESS, plan(), having(BEGUN, { again: '1' }))).toStrictEqual({
      ok: true,
      value: second,
    });
    expect(readPrepareReel(failing, plan(), second)).toStrictEqual(UPLOAD_REFUSED);
  });

  it.each(FORMS)('by %s is refused once a sending has begun', (_name, body) => {
    const read = readPrepareReel(json(200, body), plan({ sentAt: ago(300) }), SENT);
    expect(read).toStrictEqual(UPLOAD_REFUSED);
  });

  it('of a begin that kept more than again leaves nothing of the earlier video', () => {
    const left = { ...READY, draftId: null, addresses: {} };
    expect(readPrepareReel(BEGIN_ANSWER, plan(), left)).toStrictEqual({ ok: true, value: BEGUN });
  });
});

describe('when the state is asked', () => {
  it.each<[number, boolean]>([
    [0, false],
    [59, false],
    [60, true],
    [600, true],
    [-1, true],
  ])('ready and begun %i seconds old', (age, isAsked) => {
    const ready = having(READY, { ready: ago(age) });
    expect(prepareReel(plan(), ready)).toStrictEqual(isAsked ? ASK : null);
    const begun = having(BEGUN, { begun: ago(age) });
    expect(prepareReel(plan(), begun)).toStrictEqual(isAsked ? ASK : UPLOAD);
    // `begun` says nothing any more once the upload was taken.
    expect(prepareReel(plan(), having(ready, { begun: ago(9_000) }))).toStrictEqual(
      isAsked ? ASK : null,
    );
  });

  it('a done without begun or ready is asked about', () => {
    expect(prepareReel(plan(), having(BEGUN, { begun: undefined }))).toStrictEqual(ASK);
    expect(prepareReel(plan(), having(READY, { ready: undefined }))).toStrictEqual(ASK);
  });

  it('an answer when nothing was asked is unclear', () => {
    expect(prepareReel(plan(), READY)).toBeNull();
    expect(readPrepareReel(READY_ANSWER, plan(), READY)).toStrictEqual(UNCLEAR);
  });

  /** Goes on from `done`, a second after each answer; the requests made. */
  function goOn(done: Prepared, now: string, answers: WireResponse[]) {
    const calls: (WireRequest | null)[] = [];
    let kept = done;
    let at = now;
    for (const answer of answers) {
      const t = plan({ now: at });
      calls.push(prepareReel(t, kept));
      const read = readPrepareReel(answer, t, kept);
      if (read.ok && read.value.kind === 'prepared') kept = read.value;
      at = later(read.ok && read.value.kind === 'wait' ? 60 : 1, at);
    }
    return { calls: [...calls, prepareReel(plan({ now: at }), kept)], done: kept };
  }

  it('a lost upload that Meta did carry out is not sent twice', () => {
    const running = json(200, status('uploading', 'in_progress', 'not_started', 'not_started'));
    const { calls, done } = goOn(BEGUN, later(61), [running, READY_ANSWER]);
    expect(calls).toStrictEqual([ASK, ASK, null]);
    expect(done).toStrictEqual(having(READY, { ready: later(121) }));
    expect(publishReel(plan(), done)).toStrictEqual(FINISH);
  });

  it('a lost upload that Meta did not carry out is sent exactly once more', () => {
    const nothing = json(200, status('uploading', 'not_started', 'not_started', 'not_started'));
    const { calls, done } = goOn(BEGUN, later(61), [nothing, SUCCESS, READY_ANSWER]);
    expect(calls).toStrictEqual([ASK, UPLOAD, ASK, null]);
    expect(done).toStrictEqual(having(BEGUN, { begun: later(61), sent: '1', ready: later(63) }));
  });

  it('a finish without an answer, sent again ten minutes later: the state comes first', () => {
    const t = plan({ sentAt: NOW, now: later(600) });
    expect(publishReel(plan(), READY)).toStrictEqual(FINISH);
    expect(prepareReel(t, READY)).toStrictEqual(ASK);
    const published = status('ready', 'complete', 'complete', 'complete', 'published');
    expect(readPrepareReel(json(200, published), t, READY)).toStrictEqual(ALREADY);
    // Nothing public after all: the same video is finished, no other one is begun.
    const read = readPrepareReel(READY_ANSWER, t, READY);
    expect(read).toStrictEqual({ ok: true, value: having(READY, { ready: t.now }) });
    expect(prepareReel(t, having(READY, { ready: t.now }))).toBeNull();
  });
});

describe('whose file', () => {
  it('a done from another file, or without files, throws and is unclear', () => {
    const other = plan({ media: [video({ mediaId: 'm2' })] });
    for (const done of [BEGUN, SENT, READY]) {
      const cases: [SendPlan, Prepared][] = [
        [other, done],
        [plan(), having(done, { files: undefined })],
        [plan(), having(done, { files: '["m1","m2"]' })],
      ];
      for (const [t, kept] of cases) {
        expect(() => prepareReel(t, kept)).toThrow('uploaded from other files');
        expect(() => publishReel(t, kept)).toThrow('uploaded from other files');
        expect(readPrepareReel(SUCCESS, t, kept)).toStrictEqual(UNCLEAR);
      }
    }
  });

  it.each([0, 1, 2, 3])('stopped after %i calls it goes on with the same file', (stop) => {
    const { seen, w } = walked(plan(), [BEGIN_ANSWER, SUCCESS, READY_ANSWER].slice(0, stop));
    const back = JSON.parse(JSON.stringify(w.done)) as Prepared;
    // The walk builds the request that has no answer left.
    expect(seen).toHaveLength(stop + 1);
    expect(back.values.files).toBe(stop === 0 ? undefined : '["m1"]');
    const fresh = plan({ media: [video({ url: `${FILE}2` })] });
    const again = { ...UPLOAD, headers: { ...UPLOAD.headers, file_url: `${FILE}2` } };
    expect(prepareReel(fresh, back)).toStrictEqual([START, again, ASK, null][stop]);
  });
});

describe('nothing found', () => {
  const CODES: [string, number, number | undefined, string][] = [
    ['100/33', 100, 33, 'gone_or_no_right'],
    ['803', 803, undefined, 'gone_or_no_right'],
    ['-2/2207020', -2, 2207020, 'draft_gone'],
  ];
  const NAMED = { 'retry-after': '120' };

  // `not_found` would make the caller begin anew, for ever: the request names the Page alone.
  it.each(CODES)('%s at the begin is refused', (_name, x, y, code) => {
    for (const done of [NOTHING_PREPARED, ANEW]) {
      const read = readPrepareReel(errorAnswer(x, y), plan(), done);
      expect(read).toStrictEqual(failed('refused', code));
      const waiting = readPrepareReel(errorAnswer(x, y, NAMED), plan(), done);
      expect(waiting).toStrictEqual(failed('refused', code, 120_000));
    }
  });

  // It can answer a second finish whose first one went through.
  it.each(CODES)('%s at the finish is unclear, whenever it began', (_name, x, y) => {
    for (const sentAt of [null, NOW, ago(3_600)]) {
      const t = plan({ sentAt });
      expect(readPublishReel(errorAnswer(x, y), t, READY)).toStrictEqual(UNCLEAR);
      const waiting = readPublishReel(errorAnswer(x, y, NAMED), t, READY);
      expect(waiting).toStrictEqual(failed('unclear', 'unknown', 120_000));
    }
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

  it.each([
    ['sent', { sent: undefined }],
    ['ready', { ready: undefined }],
    ['both', { sent: undefined, ready: undefined }],
  ])('publish without %s', (_name, more) => {
    expect(() => publishReel(plan(), having(READY, more))).toThrow(TypeError);
  });

  it.each(['1', 'x', '2027-01-04'])('a time %j out of done', (time) => {
    for (const done of [having(BEGUN, { begun: time }), having(READY, { ready: time })]) {
      expect(() => prepareReel(plan(), done)).toThrow(TypeError);
      expect(readPrepareReel(READY_ANSWER, plan(), done)).toStrictEqual(UNCLEAR);
    }
  });
});

describe('a question that is refused', () => {
  const REFUSED: [string, number, number | undefined, string][] = [
    ['100 without a subcode', 100, undefined, 'invalid'],
    ['10', 10, undefined, 'no_right'],
    ['200', 200, undefined, 'no_right'],
    ['190/492', 190, 492, 'role_missing'],
  ];
  const NAMED = { 'retry-after': '120' };

  // An earlier finish may be public: `refused` would end the target, and a new version double the Reel.
  it.each(REFUSED)('%s refuses the Reel only before a sending', (_name, x, y, code) => {
    for (const [when, done] of ASKED) {
      const read = (sentAt: string | null, headers = {}) =>
        readPrepareReel(errorAnswer(x, y, headers), plan({ sentAt }), done);
      expect(read(null), when).toStrictEqual(failed('refused', code));
      expect(read(null, NAMED), when).toStrictEqual(failed('refused', code, 120_000));
      expect(read(ago(300)), when).toStrictEqual(UNCLEAR);
      expect(read(ago(300), NAMED), when).toStrictEqual(failed('unclear', 'unknown', 120_000));
    }
  });

  it('later, sign_in and a state that failed stay, whenever it began', () => {
    const broken = json(200, status('error', 'complete', 'error', 'not_started'));
    for (const sentAt of [null, ago(300)]) {
      const read = (answer: WireResponse) => readPrepareReel(answer, plan({ sentAt }), SENT);
      expect(read(errorAnswer(4))).toStrictEqual(failed('later', 'rate'));
      expect(read(errorAnswer(190))).toStrictEqual(failed('sign_in', 'signed_out'));
      expect(read(broken)).toStrictEqual(MEDIA);
    }
  });

  it.each([100, 200])('%i once after a lost finish that did act: one Reel', (code) => {
    // It went through, and its answer was lost. The caller goes on from what it has kept.
    let done = READY;
    const finishes = [publishReel(plan(), done)];
    const said: unknown[] = [];
    const published = status('ready', 'complete', 'complete', 'complete', 'published');
    for (const [i, answer] of [errorAnswer(code), json(200, published)].entries()) {
      const t = plan({ sentAt: NOW, now: later(120 + i * 60) });
      const r = prepareReel(t, done);
      if (r === null) finishes.push(publishReel(t, done));
      else expect(r).toStrictEqual(ASK);
      const read = readPrepareReel(answer, t, done);
      said.push(read);
      if (read.ok && read.value.kind === 'prepared') done = read.value;
      // As the caller does with both: what was made is given up, and a new one follows.
      else if (!read.ok && ['refused', 'not_found'].includes(read.error.class)) {
        done = NOTHING_PREPARED;
      }
    }
    expect(said).toStrictEqual([UNCLEAR, ALREADY]);
    expect(finishes).toStrictEqual([FINISH]);
    expect(done).toStrictEqual(READY);
  });
});

describe('what is not believed', () => {
  it.each(['2027-01-04T08:00:00.123456Z', '2027-01-04T08:00:00+00:00', ''])(
    'the time %j throws before any request',
    (now) => {
      for (const done of [NOTHING_PREPARED, BEGUN, SENT, READY]) {
        expect(() => prepareReel(plan({ now }), done)).toThrow(TypeError);
      }
    },
  );

  it.each([false, 'false'])('success %j beside the id of a new video', (success) => {
    const answer = json(200, { video_id: '8001', upload_url: ADDRESS, success });
    expect(readPrepareReel(answer, plan(), NOTHING_PREPARED)).toStrictEqual(UNCLEAR);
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

// A small Meta and a small caller, against each other. The Meta loses, delays, refuses and contradicts
// itself, but one thing it never does: say plainly that nothing was published of what is public or may
// still become so. The caller does what the lines "for TPO2" of docs/DECISIONS.md say up to TPO10S07b, and
// not what the later ones (TPO10S08 on) add: two looks before a second finish, one more look before a person
// sends again. It is left so on purpose: a less careful caller sees faults of the wire that the later rules
// hide. The caller that keeps every line is not in this file.
interface Video {
  id: string;
  upload: 'none' | 'running' | 'complete' | 'failed';
  uploadedAt: number;
  /** When a finish that was taken acts; until then Meta may not know of it. */
  finishAt: number | null;
  isFinishKnown: boolean;
  /** When it becomes useless, unless it is public by then. */
  diesAt: number;
  death: 'expired' | 'broken';
  isDead: boolean;
  isPublic: boolean;
}
interface Mood {
  lost: number;
  refusing: number;
  confused: number;
  failing: number;
  dying: number;
}
const MINUTE = 60_000;

function smallMeta(random: Random, mood: Mood) {
  const videos = new Map<string, Video>();
  const count = { begins: 0, uploadsAsked: 0, uploadsTooMany: 0, finishes: 0, lateFinishes: 0 };
  let now = Date.parse(NOW);

  const pass = (ms: number) => {
    now += ms;
    for (const v of videos.values()) {
      if (v.upload === 'running' && v.uploadedAt <= now) {
        v.upload = random.chance(mood.failing) ? 'failed' : 'complete';
      }
      const actsAt = v.finishAt ?? Number.POSITIVE_INFINITY;
      if (!v.isDead && actsAt <= now && actsAt < v.diesAt) v.isPublic = true;
      if (!v.isPublic && v.diesAt <= now) v.isDead = true;
    }
  };

  const phases = (v: Video) => {
    if (v.isPublic) {
      const how = random.pick([
        ['complete', 'published'],
        ['complete', 'published'],
        ['complete'],
        ['in_progress'],
      ] as const);
      return status('ready', 'complete', 'complete', ...how);
    }
    if (v.isDead && v.death === 'expired') {
      return status('expired', 'complete', 'not_started', 'not_started');
    }
    if (v.isDead) return status('processing', 'complete', 'error', 'not_started');
    if (v.upload === 'failed') {
      return random.chance(50)
        ? status('upload_failed', 'in_progress', 'not_started', 'not_started')
        : status('processing', 'error', 'not_started', 'not_started');
    }
    if (v.upload === 'none') {
      return status('uploading', 'not_started', 'not_started', 'not_started');
    }
    if (v.upload === 'running') {
      return status('uploading', 'in_progress', 'not_started', 'not_started');
    }
    const isOnItsWay = v.finishAt !== null && v.isFinishKnown;
    return status('ready', 'complete', 'complete', isOnItsWay ? 'in_progress' : 'not_started');
  };

  /** The state, and at times one beside it that contradicts it or says nothing of the publishing. */
  const stateOf = (v: Video): object => {
    const { status: said } = phases(v);
    if (!random.chance(mood.confused)) return { status: said, id: v.id };
    const { publishing_phase, ...rest } = said;
    const wrong = {
      ...rest,
      video_status: random.pick(['expired', 'error', 'upload_failed']),
      ...(random.chance(50) ? { uploading_phase: { status: 'error' } } : {}),
    };
    const publishing = (publishing_phase as { status?: string }).status;
    switch (random.below(5)) {
      case 0:
        return { status: wrong };
      case 1:
        return { status: { ...wrong, publishing_phase: 'not_started' } };
      case 2:
        return { status: { video_status: wrong.video_status } };
      case 3:
        return { ...status('expired', 'complete', 'not_started', 'not_started'), id: '7777' };
      default:
        return publishing === 'not_started' ? {} : { status: { ...wrong, publishing_phase } };
    }
  };

  const act = (r: WireRequest): WireResponse => {
    if (r.uploadOf !== undefined) {
      const v = videos.get(r.url.split('/').at(-1) as string) as Video;
      if (v.upload === 'complete') count.uploadsTooMany += 1;
      v.upload = 'running';
      v.uploadedAt = now + random.pick([0, 0, 30_000, 3 * MINUTE, 600 * MINUTE]);
      return SUCCESS;
    }
    if (r.method === 'GET') {
      return json(200, stateOf(videos.get(new URL(r.url).pathname.slice(7)) as Video));
    }
    const body = JSON.parse(r.body as string);
    if (body.upload_phase === 'start') {
      count.begins += 1;
      const id = String(8000 + count.begins);
      videos.set(id, {
        id,
        upload: 'none',
        uploadedAt: 0,
        finishAt: null,
        isFinishKnown: random.chance(50),
        diesAt: random.chance(mood.dying)
          ? now + random.between(1, 40) * MINUTE
          : Number.POSITIVE_INFINITY,
        death: random.pick(['expired', 'broken']),
        isDead: false,
        isPublic: false,
      });
      const upload_url = `https://rupload.facebook.com/video-upload/${id}`;
      return json(200, { video_id: id, upload_url });
    }
    const v = videos.get(body.video_id) as Video;
    count.finishes += 1;
    if (v.finishAt !== null) {
      // The words for a finish that comes a second time are not known: each of these can be one.
      const again = [errorAnswer(100, 33), errorAnswer(803), errorAnswer(506), errorAnswer(368)];
      return random.pick([...again, SUCCESS]);
    }
    if (v.isDead || v.upload !== 'complete') return errorAnswer(100);
    const wait = random.chance(60) ? random.between(1, 30) * MINUTE : 0;
    if (wait > 0) count.lateFinishes += 1;
    v.finishAt = now + wait;
    return SUCCESS;
  };

  /** null: no answer came. */
  const answer = (r: WireRequest): WireResponse | null => {
    pass(random.between(1, 20) * 1_000);
    if (r.uploadOf !== undefined) count.uploadsAsked += 1;
    if (random.chance(mood.lost)) {
      if (random.chance(50)) return null;
      act(r);
      pass(0);
      return random.pick([null, json(500, {}), json(200, {})]);
    }
    if (random.chance(mood.refusing)) {
      const codes = [[100, 33], [803], [-2, 2207020], [4], [190], [10], [100]] as const;
      const [code, subcode] = random.pick<readonly [number, number?]>(codes);
      return errorAnswer(code, subcode);
    }
    const said = act(r);
    pass(0);
    return said;
  };

  return {
    answer,
    pass,
    count,
    now: () => new Date(now).toISOString(),
    reels: () => [...videos.values()].filter((v) => v.isPublic).length,
  };
}

type Target = 'waiting' | 'sending' | 'unsure' | 'refused' | 'published' | 'given_up' | 'never';
/** The cap for what is repeated while preparing (TPO2 counts it), and how often a look asks. */
const MOST_REPEATS = 6;
const MOST_LOOKS = 4;

function history(seed: number) {
  const random = seeded(seed);
  const meta = smallMeta(random, {
    lost: random.pick([0, 10, 25, 50]),
    refusing: random.pick([0, 0, 5, 15]),
    confused: random.pick([0, 15, 40]),
    failing: random.pick([0, 0, 30, 100]),
    dying: random.pick([0, 0, 30, 80]),
  });
  let state = 'waiting' as Target;
  let done: Prepared = NOTHING_PREPARED;
  let sentAt: string | null = null;
  /** A finish went out whose end is not known. */
  let isOpen = false;
  let repeats = 0;
  let waits = 0;
  let looks = 0;
  let persons = 2;
  const seen = { calls: 0, sentAgain: 0, renewed: 0, uploadsAnew: 0 };

  const drop = () => {
    done = NOTHING_PREPARED;
  };
  const repeat = (ms: number) => {
    meta.pass(ms);
    repeats += 1;
    if (repeats > MOST_REPEATS) state = sentAt === null ? 'given_up' : 'unsure';
  };
  const planNow = () => plan({ now: meta.now(), sentAt });

  const prepareOnce = (r: WireRequest, t: SendPlan) => {
    seen.calls += 1;
    const answer = meta.answer(r);
    // An upload without an answer: a minute at the earliest.
    if (answer === null) {
      repeat(r.uploadOf === undefined ? random.between(1, 120) * 1_000 : MINUTE);
      return;
    }
    const read = readPrepareReel(answer, t, done);
    if (read.ok && read.value.kind === 'wait') {
      waits += 1;
      if (waits <= read.value.most) meta.pass(read.value.ms);
      else if (sentAt !== null) state = 'unsure';
      else {
        waits = 0;
        drop();
        repeat(0);
      }
      return;
    }
    waits = 0;
    if (read.ok) {
      done = JSON.parse(JSON.stringify(read.value)) as Prepared;
      if (done.draftId === null) seen.uploadsAnew += 1;
      return;
    }
    const { class: kind, code, retryAfterMs } = read.error;
    if (kind === 'refused') state = 'refused';
    else if (code === 'already_public') {
      sentAt ??= t.now;
      isOpen = true;
      state = 'unsure';
    } else {
      if (kind === 'not_found') {
        // Meta named the end of the draft.
        drop();
        isOpen = false;
      }
      repeat(retryAfterMs ?? 1_000);
    }
  };

  const finishOnce = (t: SendPlan) => {
    const wasOpen = isOpen;
    const r = publishReel(t, done);
    sentAt ??= t.now;
    isOpen = true;
    state = 'sending';
    const answer = meta.answer(r);
    const read = answer === null ? null : readPublishReel(answer, t, done);
    if (read === null || read.ok || read.error.class === 'unclear') {
      state = 'unsure';
      return;
    }
    // It speaks of this finish alone: of an earlier one nothing is known still.
    isOpen = wasOpen;
    if (read.error.class === 'refused') state = wasOpen ? 'unsure' : 'refused';
    else {
      state = 'waiting';
      if (read.error.class === 'not_found') drop();
      repeat(read.error.retryAfterMs ?? MINUTE);
    }
  };

  /** Nothing public, the draft whole: the second step once more, and the target stays `unsure`. */
  const finishAgain = () => {
    const t = planNow();
    const r = prepareReel(t, done);
    if (r !== null) {
      const answer = meta.answer(r);
      const read = answer === null ? null : readPrepareReel(answer, t, done);
      if (read?.ok && read.value.kind === 'prepared') done = read.value;
    }
    const t2 = planNow();
    if (done.draftId === null || prepareReel(t2, done) !== null) return;
    isOpen = true;
    meta.answer(publishReel(t2, done));
  };

  const lookOnce = () => {
    looks += 1;
    meta.pass(random.between(1, 10) * MINUTE);
    if (looks > MOST_LOOKS) {
      state = 'given_up';
      if (persons > 0) {
        // "Send it again": with the same `done`.
        persons -= 1;
        seen.sentAgain += 1;
        looks = 0;
        repeats = 0;
        waits = 0;
        state = 'waiting';
      }
      return;
    }
    if (done.draftId === null) return;
    const t = planNow();
    const answer = meta.answer(facebook.look(t, done, null));
    const read = answer === null ? null : facebook.readLook(answer, t, done, null);
    // An error is no move.
    if (!read?.ok) return;
    const found = read.value.state;
    if (found === 'published') state = 'published';
    else if (found === 'not_public') finishAgain();
    else if (found === 'draft_gone') {
      isOpen = false;
      drop();
      state = 'waiting';
      repeat(0);
    } else if (found === 'refused') {
      isOpen = false;
      state = 'refused';
    }
  };

  for (let turn = 0; ; turn += 1) {
    if (turn === 2_000) state = 'never';
    if (state === 'waiting') {
      const t = planNow();
      const r = prepareReel(t, done);
      if (r === null) finishOnce(t);
      else prepareOnce(r, t);
    } else if (state === 'unsure') lookOnce();
    else if (state === 'refused' && persons > 0) {
      // A new version begins with nothing, but what may stand there is looked for first.
      persons -= 1;
      seen.renewed += 1;
      looks = 0;
      repeats = 0;
      waits = 0;
      if (isOpen) state = 'unsure';
      else {
        drop();
        state = 'waiting';
      }
    } else break;
  }
  meta.pass(24 * 60 * MINUTE);
  return { state, reels: meta.reels(), ...seen, ...meta.count };
}

describe('histories', () => {
  const all = Array.from({ length: 2_000 }, (_, i) => ({ seed: i, ...history(i) }));
  const those = (fits: (h: (typeof all)[number]) => boolean) => all.filter(fits).slice(0, 5);

  it('never make two Reels', () => {
    expect(those((h) => h.reels > 1)).toStrictEqual([]);
    expect(those((h) => h.state === 'published' && h.reels !== 1)).toStrictEqual([]);
  });

  it('end, within 200 calls while preparing', () => {
    expect(those((h) => h.state === 'never' || h.calls > 200)).toStrictEqual([]);
  });

  it('never upload a file that Meta has whole', () => {
    expect(those((h) => h.uploadsTooMany > 0)).toStrictEqual([]);
  });

  // Without it the three above could hold because nothing ever happens.
  it.each<[string, (h: (typeof all)[number]) => boolean, number]>([
    ['a Reel is published', (h) => h.state === 'published', 800],
    ['Meta refuses', (h) => h.state === 'refused', 150],
    ['nobody finds out', (h) => h.state === 'given_up', 300],
    ['a second video is begun, and one is public', (h) => h.begins > 1 && h.reels === 1, 250],
    ['a second finish is sent, and one is public', (h) => h.finishes > 1 && h.reels === 1, 120],
    ['a finish acts late, and a person sends again', (h) => h.lateFinishes * h.sentAgain > 0, 200],
    ['a failed upload is made anew', (h) => h.uploadsAnew > 0, 300],
    ['a new version follows a refusal', (h) => h.renewed > 0 && h.reels === 1, 100],
    ['a lost upload goes out again', (h) => h.uploadsAsked > h.begins && h.reels === 1, 60],
  ])('do hold: %s', (_name, fits, least) => {
    expect(all.filter(fits).length).toBeGreaterThan(least);
  });
});
