// @vitest-environment node
// `src/instagram/post.ts`: a picture, a row and a Reel, from the plan to the post on Instagram.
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
import { accountOfInstagram } from '../../src/account-of.ts';
import { errorOf, failed } from '../../src/errors.ts';
import {
  codeOfError,
  prepare,
  publish,
  readPrepare,
  readPublish,
} from '../../src/instagram/post.ts';
import { get } from '../../src/request.ts';

const G = 'https://graph.facebook.com/v27.0';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const SECRETS = ['oauthAccessToken', 'appSecretProof'];
const IG = '17841400000000001';
const DRAFT = '5001';
const POST = '9001';
const NOW = '2027-01-04T08:00:00.000Z';
const END = '2027-01-05T08:00:00.000Z';
const UNCLEAR = failed('unclear', 'unknown');
const MEDIA = failed('refused', 'media');
const GONE = failed('not_found', 'draft_gone');
const QUOTA = failed('later', 'quota');
const WAIT = { ok: true, value: { kind: 'wait', ms: 60_000, most: 5 } };

const ago = (seconds: number, from = NOW) =>
  new Date(Date.parse(from) - seconds * 1000).toISOString();
const later = (seconds: number, from = NOW) => ago(-seconds, from);

/** The requests as they must be written, whole. */
const sent = (edge: string, body: object) => ({
  method: 'POST',
  url: `${G}/${IG}/${edge}?${PROOF}`,
  headers: { authorization: TOKEN, 'content-type': 'application/json' },
  body: JSON.stringify(body),
  secrets: SECRETS,
});
const STATE = {
  method: 'GET',
  url: `${G}/${DRAFT}?fields=status_code%2Cstatus&${PROOF}`,
  headers: { authorization: TOKEN },
  secrets: SECRETS,
  account: IG,
};
const LIMIT = {
  method: 'GET',
  url: `${G}/${IG}/content_publishing_limit?fields=config%2Cquota_usage&${PROOF}`,
  headers: { authorization: TOKEN },
  secrets: SECRETS,
};
const PUBLISH = sent('media_publish', { creation_id: DRAFT });

const picture = (n: number, more: Partial<SendMedia> = {}) =>
  mediaOf({
    mediaId: `m${n}`,
    url: `https://files.example/${n}?signature=s`,
    alt: `Alt ${n}`,
    ...more,
  });
const pictures = (count: number) => Array.from({ length: count }, (_, i) => picture(i + 1));
const video = (more: Partial<SendMedia> = {}) =>
  picture(1, { kind: 'video', format: 'mp4', height: 1920, seconds: 30, ...more });
const plan = (media: readonly SendMedia[], more: Partial<SendPlan> = {}) =>
  planOf(IG, { media, ...more });
const ONE = plan(pictures(1));
const ROW = plan(pictures(3));
const REEL = plan([video()]);

const childBody = (n: number) => ({
  image_url: `https://files.example/${n}?signature=s`,
  alt_text: `Alt ${n}`,
  is_carousel_item: true,
});
const idAnswer = (id: unknown) => json(200, { id });
const stateAnswer = (status_code: unknown, more: object = { id: DRAFT }) =>
  json(200, { status_code, ...more });
const limitAnswer = (used: number, total = 50) =>
  json(200, {
    data: [{ quota_usage: used, config: { quota_total: total, quota_duration: 86_400 } }],
  });
const errorAnswer = (code: number, error_subcode?: number, status = 400) =>
  json(status, { error: { message: 'Text', code, error_subcode } });
const FINISHED = stateAnswer('FINISHED');
const RUNNING = stateAnswer('IN_PROGRESS');
const ROOM = limitAnswer(49);

/** A `done` with a container for the files of `t`, a row's children `6001` and so on included. */
function made(t: SendPlan, values: Record<string, string> = {}): Prepared {
  const row = t.media.length > 1 ? t.media.map((_, i) => [`child.${i}`, String(6001 + i)]) : [];
  return {
    ...NOTHING_PREPARED,
    values: {
      files: JSON.stringify(t.media.map((m) => m.mediaId)),
      ...Object.fromEntries(row),
      ...values,
    },
    draftId: DRAFT,
    keptUntil: END,
  };
}
const ready = (t: SendPlan) => made(t, { ready: NOW, room: NOW });
const deep = <T>(x: T): T => {
  if (typeof x === 'object' && x !== null) Object.values(x).forEach(deep);
  return Object.freeze(x);
};
const bodyOf = (r: WireRequest | null) => JSON.parse(r?.body as string);

/** The walk of `@erp/posts` with every request kept; the look stands in for TPO10S08. */
function walked(t: SendPlan, answers: WireResponse[]) {
  const seen: WireRequest[] = [];
  const keep = <T extends WireRequest | null>(r: T): T => {
    if (r !== null) seen.push(r);
    return r;
  };
  const w = walk(
    {
      network: 'instagram',
      hosts: ['graph.facebook.com'],
      uploadHosts: [],
      errorOf,
      accountOf: accountOfInstagram,
      prepare: (p, done) => keep(prepare(p, done)),
      readPrepare,
      publish: (p, done) => keep(publish(p, done)),
      readPublish,
      // Not kept: it is no request of this step.
      look: (p, done) =>
        get(`/${done.draftId}`, { fields: 'status_code,status' }, p.account.externalId),
      readLook: () => failed('unclear', 'unknown'),
    },
    t,
    answers,
  );
  return { w, seen };
}

/** Meta as it answers when all goes well: children `6001` and so on, one container, room for one more. */
function answerTo(r: WireRequest, count: { children: number }): WireResponse {
  if (r.url.includes('content_publishing_limit')) return ROOM;
  if (r.method === 'GET') return FINISHED;
  if (bodyOf(r).is_carousel_item !== true) return idAnswer(DRAFT);
  count.children += 1;
  return idAnswer(String(6000 + count.children));
}

/** Goes as the sender does from `start`, for at most `most` calls; `done` passes through JSON. */
function go(t: SendPlan, start: Prepared, most: number, count = { children: 0 }) {
  let done = start;
  const calls: WireRequest[] = [];
  while (calls.length < most) {
    const r = prepare(t, done);
    if (r === null) break;
    calls.push(r);
    const read = readPrepare(answerTo(r, count), t, done);
    if (!read.ok || read.value.kind !== 'prepared') throw new Error('not prepared');
    done = JSON.parse(JSON.stringify(read.value)) as Prepared;
  }
  return { done, calls };
}

const PUBLISHED = { state: 'published', externalId: POST, url: null };

describe('from the plan to the post', () => {
  it('one picture is four calls', () => {
    const { w, seen } = walked(ONE, [idAnswer(DRAFT), FINISHED, ROOM, idAnswer(POST)]);
    expect(seen).toStrictEqual([
      sent('media', {
        image_url: 'https://files.example/1?signature=s',
        caption: 'Hello',
        alt_text: 'Alt 1',
      }),
      STATE,
      LIMIT,
      PUBLISH,
    ]);
    expect(w.calls).toHaveLength(4);
    expect(w.published).toStrictEqual(PUBLISHED);
    expect(w.done).toStrictEqual(ready(ONE));
  });

  it('a row of three is seven calls, with the children in the order shown', () => {
    const { w, seen } = walked(ROW, [
      idAnswer('6003'),
      idAnswer('6001'),
      idAnswer('6002'),
      idAnswer(DRAFT),
      FINISHED,
      ROOM,
      idAnswer(POST),
    ]);
    expect(seen).toStrictEqual([
      sent('media', childBody(1)),
      sent('media', childBody(2)),
      sent('media', childBody(3)),
      sent('media', { media_type: 'CAROUSEL', children: '6003,6001,6002', caption: 'Hello' }),
      STATE,
      LIMIT,
      PUBLISH,
    ]);
    expect(w.calls).toHaveLength(7);
    expect(w.published).toStrictEqual(PUBLISHED);
  });

  it('a row of ten is fourteen calls', () => {
    const ids = Array.from({ length: 10 }, (_, i) => String(6001 + i));
    const answers = [...ids.map(idAnswer), idAnswer(DRAFT), FINISHED, ROOM, idAnswer(POST)];
    const { w, seen } = walked(plan(pictures(10)), answers);
    expect(seen).toStrictEqual([
      ...ids.map((_, i) => sent('media', childBody(i + 1))),
      sent('media', { media_type: 'CAROUSEL', children: ids.join(','), caption: 'Hello' }),
      STATE,
      LIMIT,
      PUBLISH,
    ]);
    expect(w.published).toStrictEqual(PUBLISHED);
  });

  it('a Reel with two waits asks the same question three times', () => {
    const seen: WireRequest[] = [];
    let done: Prepared = NOTHING_PREPARED;
    let t = REEL;
    const said: unknown[] = [];
    for (const answer of [idAnswer(DRAFT), RUNNING, RUNNING, FINISHED, ROOM]) {
      const r = prepare(t, done) as WireRequest;
      seen.push(r);
      const read = readPrepare(answer, t, done);
      said.push(read);
      if (read.ok && read.value.kind === 'prepared') done = read.value;
      else t = { ...t, now: later(60, t.now) };
    }
    expect(prepare(t, done)).toBeNull();
    seen.push(publish(t, done));
    expect(seen).toStrictEqual([
      sent('media', {
        media_type: 'REELS',
        video_url: 'https://files.example/1?signature=s',
        caption: 'Hello',
      }),
      STATE,
      STATE,
      STATE,
      LIMIT,
      PUBLISH,
    ]);
    expect(said.slice(1, 3)).toStrictEqual([WAIT, WAIT]);
    expect(done.values.ready).toBe(later(120));
    expect(readPublish(idAnswer(POST), t, done)).toStrictEqual({ ok: true, value: PUBLISHED });
  });

  it('a wait ends the walk and leaves done', () => {
    const { w } = walked(REEL, [idAnswer(DRAFT), RUNNING]);
    expect(w.last).toStrictEqual(WAIT);
    expect(w.done).toStrictEqual(made(REEL));
  });

  it.each([0, 1, 2, 3, 4, 5, 6])(
    'a row stopped after %i calls goes on from done alone and makes no child twice',
    (stop) => {
      const count = { children: 0 };
      const first = go(ROW, NOTHING_PREPARED, stop, count);
      const second = go({ ...ROW, now: later(30) }, first.done, 99, count);
      expect([...first.calls, ...second.calls]).toStrictEqual(go(ROW, NOTHING_PREPARED, 99).calls);
      expect(first.calls.length + second.calls.length).toBe(6);
      expect(publish(ROW, second.done)).toStrictEqual(PUBLISH);
      expect(second.done.keptUntil).toBe(stop === 0 ? later(30, END) : END);
    },
  );

  it.each([
    ['a picture', ONE],
    ['a Reel', REEL],
  ])('%s stopped after each call goes on from done alone', (_name, t) => {
    for (const stop of [0, 1, 2, 3]) {
      const first = go(t, NOTHING_PREPARED, stop);
      const second = go(t, first.done, 99);
      expect([...first.calls, ...second.calls].map((r) => r.url)).toStrictEqual([
        `${G}/${IG}/media?${PROOF}`,
        STATE.url,
        LIMIT.url,
      ]);
      expect(second.done).toStrictEqual(ready(t));
    }
  });

  it('is kept for 24 hours from the first child, which does not move', () => {
    const { done } = go(ROW, NOTHING_PREPARED, 1);
    expect(done).toStrictEqual({
      ...NOTHING_PREPARED,
      values: { files: '["m1","m2","m3"]', 'child.0': '6001' },
      keptUntil: END,
    });
    const rest = go({ ...ROW, now: later(3600 * 5) }, done, 99, { children: 1 });
    expect(rest.done.keptUntil).toBe(END);
    expect(rest.done.draftId).toBe(DRAFT);
  });

  it('leaves an empty alt and an empty text out', () => {
    const bare = pictures(2).map((m) => ({ ...m, alt: '' }));
    const t = plan(bare, { text: '' });
    const { calls } = go(t, NOTHING_PREPARED, 3);
    expect(calls.map(bodyOf)).toStrictEqual([
      { image_url: 'https://files.example/1?signature=s', is_carousel_item: true },
      { image_url: 'https://files.example/2?signature=s', is_carousel_item: true },
      { media_type: 'CAROUSEL', children: '6001,6002' },
    ]);
    expect(bodyOf(prepare(plan(bare.slice(0, 1), { text: '' }), NOTHING_PREPARED))).toStrictEqual({
      image_url: 'https://files.example/1?signature=s',
    });
  });
});

describe('the mark for AI', () => {
  it('stands on one picture and on a Reel made with it', () => {
    const one = bodyOf(prepare(plan([picture(1, { ai: true })]), NOTHING_PREPARED));
    expect(one).toStrictEqual({
      image_url: 'https://files.example/1?signature=s',
      caption: 'Hello',
      alt_text: 'Alt 1',
      is_ai_generated: true,
    });
    const reel = bodyOf(prepare(plan([video({ ai: true })]), NOTHING_PREPARED));
    expect(reel).toStrictEqual({
      media_type: 'REELS',
      video_url: 'https://files.example/1?signature=s',
      caption: 'Hello',
      is_ai_generated: true,
    });
  });

  it.each([0, 1, 2])('stands on the container of a row and on no child, for picture %i', (at) => {
    const t = plan(pictures(3).map((m, i) => ({ ...m, ai: i === at })));
    const bodies = go(t, NOTHING_PREPARED, 4).calls.map(bodyOf);
    expect(bodies.slice(0, 3)).toStrictEqual([childBody(1), childBody(2), childBody(3)]);
    expect(bodies[3]).toStrictEqual({
      media_type: 'CAROUSEL',
      children: '6001,6002,6003',
      caption: 'Hello',
      is_ai_generated: true,
    });
  });

  it('is absent without one', () => {
    for (const t of [ONE, ROW, REEL]) {
      expect(JSON.stringify(go(t, NOTHING_PREPARED, 99).calls)).not.toContain('is_ai_generated');
    }
  });
});

describe('the limit of the day', () => {
  const done = made(ONE, { ready: NOW });

  it.each<[number, number, boolean]>([
    [49, 50, true],
    [50, 50, false],
    [49, 100, true],
    [50, 100, false],
    [24, 25, true],
    [25, 25, false],
    [51, 50, false],
  ])('%i of %i: goes on %s', (used, total, goesOn) => {
    expect(prepare(ONE, done)).toStrictEqual(LIMIT);
    const read = readPrepare(limitAnswer(used, total), ONE, done);
    expect(read).toStrictEqual(goesOn ? { ok: true, value: ready(ONE) } : QUOTA);
  });

  it.each([
    [9 * 60, null],
    [10 * 60, null],
    [11 * 60, LIMIT],
  ])('room %i seconds old beside a fresh ready', (age, next) => {
    expect(prepare(ONE, made(ONE, { ready: NOW, room: ago(age) }))).toStrictEqual(next);
  });

  it('room that lies ahead of now is asked again', () => {
    expect(prepare(ONE, made(ONE, { ready: NOW, room: later(1) }))).toStrictEqual(LIMIT);
  });

  // `not_found` would make the caller drop a finished container and make another one.
  it.each<[string, WireResponse, unknown]>([
    ['100/33', errorAnswer(100, 33), UNCLEAR],
    ['803', errorAnswer(803), UNCLEAR],
    ['-2/2207020', errorAnswer(-2, 2207020), UNCLEAR],
    ['a dead sign-in', errorAnswer(190), failed('sign_in', 'signed_out')],
    ['a rate limit', errorAnswer(4), failed('later', 'rate')],
    ['a missing right', errorAnswer(10), failed('refused', 'no_right')],
  ])('an error %s in answer to the limit never drops the container', (_name, answer, expected) => {
    expect(readPrepare(answer, ONE, done)).toStrictEqual(expected);
  });

  it('an answer without numbers is unclear', () => {
    expect(readPrepare(json(200, { data: [] }), ONE, done)).toStrictEqual(UNCLEAR);
  });
});

describe('the state asked again', () => {
  it.each([
    [59, null],
    [60, STATE],
    [3600, STATE],
    [-1, STATE],
  ])('ready %i seconds old', (age, next) => {
    expect(prepare(ONE, made(ONE, { ready: ago(age), room: NOW }))).toStrictEqual(next);
  });

  it('comes before the limit when both are old', () => {
    const done = made(ONE, { ready: ago(3600), room: ago(3600) });
    expect(prepare(ONE, done)).toStrictEqual(STATE);
  });

  it.each<Record<string, string>>([{}, { 'retry-after': '5' }])(
    'after a 9007 with headers %j the next call is the state, never media_publish',
    (headers) => {
      const answer = { ...errorAnswer(9007, 2207027), headers };
      const read = readPublish(answer, ONE, ready(ONE));
      expect(read).toStrictEqual(failed('later', 'not_ready', 60_000));
      const t = { ...ONE, sentAt: NOW, now: later(60) };
      expect(prepare(t, ready(ONE))).toStrictEqual(STATE);
    },
  );

  it('a 9007 keeps a longer wait that Meta names', () => {
    const answer = { ...errorAnswer(9007, 2207027), headers: { 'retry-after': '120' } };
    const read = readPublish(answer, ONE, ready(ONE));
    expect(read).toStrictEqual(failed('later', 'not_ready', 120_000));
  });

  const old = made(ONE, { ready: ago(60), room: NOW });
  const again = { ...ONE, sentAt: ago(60) };

  it('answered by FINISHED leads to publish', () => {
    const read = readPrepare(FINISHED, again, old);
    expect(read).toStrictEqual({ ok: true, value: ready(ONE) });
    expect(prepare(again, ready(ONE))).toBeNull();
  });

  it.each<[string, WireResponse, unknown]>([
    ['IN_PROGRESS', RUNNING, WAIT],
    ['EXPIRED', stateAnswer('EXPIRED'), GONE],
    ['ERROR', stateAnswer('ERROR'), MEDIA],
    ['PUBLISHED', stateAnswer('PUBLISHED'), failed('unclear', 'already_public')],
    ['100/33', errorAnswer(100, 33), UNCLEAR],
    ['803', errorAnswer(803), UNCLEAR],
    // Only a state says that the container is gone.
    ['-2/2207020', errorAnswer(-2, 2207020), UNCLEAR],
    ['a state nobody named', stateAnswer('finished'), UNCLEAR],
    ['no state', idAnswer(DRAFT), UNCLEAR],
    ['a 500', json(500, { status_code: 'FINISHED', id: DRAFT }), UNCLEAR],
    ['a dead sign-in', errorAnswer(190), failed('sign_in', 'signed_out')],
    ['a rate limit', errorAnswer(4), failed('later', 'rate')],
  ])('answered by %s never leads to publish and leaves done', (_name, answer, expected) => {
    const before = JSON.stringify(old);
    expect(readPrepare(answer, again, old)).toStrictEqual(expected);
    expect(JSON.stringify(old)).toBe(before);
    expect(prepare(again, old)).toStrictEqual(STATE);
  });

  it.each(['FINISHED', 'PUBLISHED', 'EXPIRED', 'ERROR', 'IN_PROGRESS'])(
    '%s of another container is unclear',
    (state) => {
      for (const id of ['5002', IG, 'x', null]) {
        const answer = stateAnswer(state, { id, status: '2207003' });
        expect(readPrepare(answer, ONE, made(ONE))).toStrictEqual(UNCLEAR);
      }
    },
  );

  it('a state without an id is believed, and an id as a number is the same id', () => {
    for (const more of [{}, { id: Number(DRAFT) }]) {
      const read = readPrepare(stateAnswer('FINISHED', more), ONE, made(ONE));
      expect(read).toStrictEqual({ ok: true, value: made(ONE, { ready: NOW }) });
    }
  });
});

describe('made anew after a failure that may pass', () => {
  const ERROR = (status?: unknown) => stateAnswer('ERROR', { id: DRAFT, status });
  const ANEW: Prepared = { ...NOTHING_PREPARED, values: { again: '1' } };

  it.each([
    ['a Reel', REEL],
    ['a row', ROW],
  ])('%s, once', (_name, t) => {
    const first = go(t, NOTHING_PREPARED, t.media.length > 1 ? 4 : 1);
    expect(first.done.draftId).toBe(DRAFT);
    const read = readPrepare(ERROR('2207003'), t, first.done);
    expect(read).toStrictEqual({ ok: true, value: ANEW });

    const hour = { ...t, now: later(3600) };
    const second = go(hour, ANEW, 99);
    // Every container is made again, with a new end, before the state is asked.
    expect(second.calls.slice(0, first.calls.length)).toStrictEqual(first.calls);
    expect(second.done.values.again).toBe('1');
    expect(second.done.keptUntil).toBe(later(3600, END));

    const failing = { ...hour, now: later(3700) };
    expect(readPrepare(ERROR('2207003'), failing, second.done)).toStrictEqual(MEDIA);
  });

  it.each(['2207001', '2207003', '2207032', '2207053', 2207053])('for the status %j', (status) => {
    const read = readPrepare(ERROR(status), REEL, made(REEL));
    expect(read).toStrictEqual({ ok: true, value: ANEW });
  });

  it.each([undefined, null, '', '2207026', '2207003 ', 'Error: 2207003', '-2207003', 1])(
    'not for the status %j',
    (status) => {
      expect(readPrepare(ERROR(status), REEL, made(REEL))).toStrictEqual(MEDIA);
    },
  );

  it('not once a sending has begun', () => {
    const t = { ...REEL, sentAt: ago(300) };
    expect(readPrepare(ERROR('2207003'), t, made(REEL))).toStrictEqual(MEDIA);
  });

  it('not for another state with such a status', () => {
    const running = stateAnswer('IN_PROGRESS', { id: DRAFT, status: '2207003' });
    expect(readPrepare(running, REEL, made(REEL))).toStrictEqual(WAIT);
  });
});

describe('the answer to the publishing', () => {
  it.each<[string, WireResponse, unknown]>([
    ['24/2207008', errorAnswer(24, 2207008), UNCLEAR],
    ['9/2207042', errorAnswer(9, 2207042), QUOTA],
    ['4/2207051', errorAnswer(4, 2207051), failed('refused', 'blocked')],
    // Either can answer a second publishing whose first one went through.
    ['-2/2207020', errorAnswer(-2, 2207020), UNCLEAR],
    ['100/33', errorAnswer(100, 33), UNCLEAR],
    ['803', errorAnswer(803), UNCLEAR],
    ['a 500', json(500, { id: POST }), UNCLEAR],
    ['a config_issue alone', json(200, { config_issue: 'CAPTION_NOT_ATTACHED' }), UNCLEAR],
    ['nothing', json(200, {}), UNCLEAR],
    ['two numbers', idAnswer('9001_1'), UNCLEAR],
    ['the id of the container', idAnswer(DRAFT), UNCLEAR],
    ['the id of the account', idAnswer(IG), UNCLEAR],
    ['the id of a child', idAnswer('6002'), UNCLEAR],
  ])('%s', (_name, answer, expected) => {
    const done = ready(ROW);
    const before = JSON.stringify(done);
    expect(readPublish(answer, ROW, done)).toStrictEqual(expected);
    expect(JSON.stringify(done)).toBe(before);
  });

  it.each(['CAPTION_NOT_ATTACHED', 'USER_TAGGING_FAILURE', 'SOMETHING_NEW'])(
    'a config_issue %s beside an id is a success',
    (config_issue) => {
      const read = readPublish(json(200, { id: POST, config_issue }), ONE, ready(ONE));
      expect(read).toStrictEqual({ ok: true, value: PUBLISHED });
    },
  );
});

describe('nothing found', () => {
  const CODES: [string, number, number | undefined, string][] = [
    ['100/33', 100, 33, 'gone_or_no_right'],
    ['803', 803, undefined, 'gone'],
    ['-2/2207020', -2, 2207020, 'draft_gone'],
  ];
  const waiting = (answer: WireResponse) => ({ ...answer, headers: { 'retry-after': '120' } });
  const whole = go(ROW, NOTHING_PREPARED, 3).done;

  // `not_found` would make the caller begin anew, for ever: the request names the account alone.
  it.each(CODES)('%s at a new container is refused', (_name, x, y, code) => {
    const cases: [SendPlan, Prepared][] = [
      [ROW, NOTHING_PREPARED],
      [ROW, go(ROW, NOTHING_PREPARED, 2).done],
      [ONE, NOTHING_PREPARED],
      [REEL, NOTHING_PREPARED],
    ];
    for (const [t, done] of cases) {
      expect(readPrepare(errorAnswer(x, y), t, done)).toStrictEqual(failed('refused', code));
      const named = readPrepare(waiting(errorAnswer(x, y)), t, done);
      expect(named).toStrictEqual(failed('refused', code, 120_000));
    }
  });

  it('at the container of a row -2/2207020 names children that expired, the others a right', () => {
    const said = CODES.map(([, x, y]) => readPrepare(errorAnswer(x, y), ROW, whole));
    const refused = [failed('refused', 'gone_or_no_right'), failed('refused', 'gone')];
    expect(said).toStrictEqual([...refused, GONE]);
  });

  it.each(CODES)('%s at the publishing is unclear, whenever it began', (_name, x, y) => {
    for (const sentAt of [null, NOW, ago(3600)]) {
      const t = { ...ONE, sentAt };
      expect(readPublish(errorAnswer(x, y), t, ready(ONE))).toStrictEqual(UNCLEAR);
      const named = readPublish(waiting(errorAnswer(x, y)), t, ready(ONE));
      expect(named).toStrictEqual(failed('unclear', 'unknown', 120_000));
    }
  });

  it.each([
    ['PUBLISHED', failed('unclear', 'already_public'), 0],
    ['EXPIRED', GONE, 1],
  ])(
    'a first publishing without an answer, a second one with 100/33, then the state %s',
    (state, said, more) => {
      let containers = 0;
      let done = go(ONE, NOTHING_PREPARED, 99).done;
      const t = { ...ONE, sentAt: NOW, now: later(5) };
      // The first call was lost. The second one follows at once, and Meta knows the container no more.
      expect(publish(t, done)).toStrictEqual(PUBLISH);
      expect(readPublish(errorAnswer(100, 33), t, done)).toStrictEqual(UNCLEAR);
      // Unclear keeps the container, so the next question is about it.
      const next = { ...t, now: later(120) };
      expect(prepare(next, done)).toStrictEqual(STATE);
      const seen = readPrepare(stateAnswer(state), next, done);
      expect(seen).toStrictEqual(said);
      // As the caller does: only `not_found` drops what was made.
      if (!seen.ok && seen.error.class === 'not_found') done = NOTHING_PREPARED;
      if (prepare(next, done)?.url.includes('/media?')) containers += 1;
      expect(containers).toBe(more);
    },
  );
});

describe('the id of a new container', () => {
  const begun = go(ROW, NOTHING_PREPARED, 1).done;
  const whole = go(ROW, NOTHING_PREPARED, 3).done;

  it.each<[string, Prepared, unknown]>([
    ['a second child with the id of the first', begun, '6001'],
    ['a child with the id of the account', NOTHING_PREPARED, IG],
    ['a container with the id of a child', whole, '6002'],
    ['a container with the id of the account', whole, IG],
    ['a child without an id', begun, undefined],
    ['a container with two numbers', whole, '5001_1'],
    ['a container with a word', whole, 'x'],
  ])('%s is unclear and leaves done', (_name, done, id) => {
    const before = JSON.stringify(done);
    expect(readPrepare(idAnswer(id), ROW, done)).toStrictEqual(UNCLEAR);
    expect(JSON.stringify(done)).toBe(before);
  });

  it('an answer when nothing was asked is unclear', () => {
    expect(prepare(ONE, ready(ONE))).toBeNull();
    expect(readPrepare(idAnswer('5009'), ONE, ready(ONE))).toStrictEqual(UNCLEAR);
    expect(readPrepare(idAnswer('5009'), plan([]), NOTHING_PREPARED)).toStrictEqual(UNCLEAR);
  });
});

describe('what no caller may give', () => {
  const both = (t: SendPlan, done: Prepared, start: Prepared = done) => {
    expect(() => prepare(t, start)).toThrow(TypeError);
    expect(() => publish(t, done)).toThrow(TypeError);
  };

  it.each<[string, SendPlan]>([
    ['no file', plan([])],
    ['eleven pictures', plan(pictures(11))],
    ['a PNG', plan([picture(1, { format: 'png' })])],
    ['a PNG in a row', plan([picture(1), picture(2, { format: 'png' })])],
    ['a picture said to be mp4', plan([picture(1, { format: 'mp4' })])],
    ['a video said to be jpeg', plan([video({ format: 'jpeg' })])],
    ['a video after a picture', plan([picture(1), video({ mediaId: 'm2' })])],
    ['two videos', plan([video(), video({ mediaId: 'm2' })])],
    ['no address', plan([picture(1, { url: null })])],
    ['an empty address', plan([picture(1), picture(2, { url: '' })])],
    ['a Reel without an address', plan([video({ url: null })])],
    ['a link', plan(pictures(1), { link: { url: 'https://example.com', title: null } })],
    [
      'an account that is no id',
      plan(pictures(1), {
        account: { externalId: '3001/x', parentExternalId: null, facts: NO_ACCOUNT_FACTS },
      }),
    ],
  ])('%s', (_name, t) => both(t, ready(t), NOTHING_PREPARED));

  it('publish without a container', () => {
    expect(() => publish(ONE, NOTHING_PREPARED)).toThrow(TypeError);
    expect(() => publish(ROW, go(ROW, NOTHING_PREPARED, 3).done)).toThrow(TypeError);
  });

  it.each(['1,2', 'x', '3002/feed', '', '3001_1'])('an id %j out of done', (id) => {
    both(ONE, { ...ready(ONE), draftId: id }, { ...made(ONE), draftId: id });
    const row = ready(ROW);
    both(ROW, { ...row, values: { ...row.values, 'child.1': id } });
  });

  it('a gap in the row, a child too many, a child beside a single file', () => {
    const row = ready(ROW);
    const { 'child.1': _one, ...gap } = row.values;
    both(ROW, { ...row, values: gap });
    both(ROW, { ...row, draftId: null, values: gap });
    const { 'child.2': _two, ...short } = row.values;
    both(ROW, { ...row, values: short });
    both(ROW, { ...row, values: { ...row.values, 'child.3': '6004' } });
    both(ONE, { ...ready(ONE), values: { ...ready(ONE).values, 'child.0': '6001' } });
  });

  const [a, b, c] = pictures(3) as [SendMedia, SendMedia, SendMedia];
  it.each<[string, SendPlan]>([
    ['another file', plan([a, b, picture(4)])],
    ['another order', plan([b, a, c])],
    ['one file more', plan([a, b, c, picture(4)])],
    ['one file fewer', plan([a, b])],
    ['one file alone', plan([a])],
  ])('a done made from %s', (_name, t) => {
    both(t, ready(ROW));
    both(t, go(ROW, NOTHING_PREPARED, 1).done);
    // The right children alone do not make up for it.
    const { files } = ready(ROW).values;
    both(t, { ...ready(t), values: { ...ready(t).values, files: files as string } });
  });

  it('a done without files', () => {
    for (const t of [ONE, ROW, REEL]) {
      const { files: _files, ...values } = ready(t).values;
      both(t, { ...ready(t), values });
    }
    both(ROW, { ...NOTHING_PREPARED, values: { 'child.0': '6001' } });
  });

  it('new addresses of the same files are no other files', () => {
    const t = plan(pictures(3).map((m) => ({ ...m, url: `${m.url}2` })));
    expect(publish(t, ready(ROW))).toStrictEqual(PUBLISH);
  });
});

describe('the text for a person who cannot see the picture', () => {
  it('of 1,000 characters goes, of 1,001 throws', () => {
    const long = 'a'.repeat(1_000);
    const t = plan([picture(1, { alt: long })]);
    expect(bodyOf(prepare(t, NOTHING_PREPARED)).alt_text).toBe(long);
    for (const media of [
      [picture(1, { alt: `${long}a` })],
      [picture(1), picture(2, { alt: `${long}a` })],
    ]) {
      expect(() => prepare(plan(media), NOTHING_PREPARED)).toThrow(TypeError);
    }
  });

  it.each(['A boat', 'a'.repeat(2_000)])('is left out of a Reel (%#)', (alt) => {
    const t = plan([video({ alt })]);
    const { done, calls } = go(t, NOTHING_PREPARED, 99);
    expect(JSON.stringify([...calls, publish(t, done)])).not.toContain('alt_text');
    expect(calls).toStrictEqual(go(REEL, NOTHING_PREPARED, 99).calls);
  });

  it('a Reel may be a mov', () => {
    const t = plan([video({ format: 'mov' })]);
    expect(bodyOf(prepare(t, NOTHING_PREPARED)).media_type).toBe('REELS');
  });
});

describe('the bytes', () => {
  const text = 'a "b"\n \u{1F600} שלום {{secret:x}} {"access_token":"x"} #tag @name';

  it('a caption arrives unchanged', () => {
    for (const media of [pictures(1), pictures(2), [video()]]) {
      const { calls } = go(plan(media, { text }), NOTHING_PREPARED, media.length === 2 ? 3 : 1);
      expect(bodyOf(calls.at(-1) as WireRequest).caption).toBe(text);
    }
  });

  it.each([
    ['a picture', ONE],
    ['a row', ROW],
    ['a Reel', REEL],
  ])('%s: the same input gives the same bytes, changes nothing and names the account', (_n, p) => {
    const t = deep({ ...p, media: p.media.map((m) => ({ ...m })) });
    let done: Prepared = NOTHING_PREPARED;
    const count = { children: 0 };
    for (let r = prepare(t, done); r !== null; r = prepare(t, done)) {
      expect(JSON.stringify(prepare(t, done))).toBe(JSON.stringify(r));
      expect(accountOfInstagram(r)).toBe(IG);
      const read = readPrepare(answerTo(r, count), t, done);
      if (!read.ok || read.value.kind !== 'prepared') throw new Error('not prepared');
      done = deep(read.value);
    }
    expect(JSON.stringify(publish(t, done))).toBe(JSON.stringify(publish(t, done)));
    expect(accountOfInstagram(publish(t, done))).toBe(IG);
    expect(readPublish(idAnswer(POST), t, done).ok).toBe(true);
  });
});

describe('a question that is refused', () => {
  const NAMED = { 'retry-after': '120' };
  const QUESTIONS: [string, Prepared, WireRequest][] = [
    ['the state', made(ONE), STATE as WireRequest],
    ['the limit', made(ONE, { ready: NOW }), LIMIT as WireRequest],
  ];
  const REFUSED: [string, number, number | undefined, string][] = [
    ['100 without a subcode', 100, undefined, 'invalid'],
    ['10', 10, undefined, 'no_right'],
    ['200', 200, undefined, 'no_right'],
    ['190/492', 190, 492, 'role_missing'],
  ];

  describe.each(QUESTIONS)('%s', (_question, done, asked) => {
    // An earlier sending may be public: `refused` would end the target, and a new version double the post.
    it.each(REFUSED)('%s refuses the post only before a sending', (_name, x, y, code) => {
      const answer = errorAnswer(x, y);
      const waiting = { ...answer, headers: NAMED };
      expect(prepare(ONE, done)).toStrictEqual(asked);
      expect(readPrepare(answer, ONE, done)).toStrictEqual(failed('refused', code));
      expect(readPrepare(waiting, ONE, done)).toStrictEqual(failed('refused', code, 120_000));
      const sending = { ...ONE, sentAt: ago(300) };
      expect(readPrepare(answer, sending, done)).toStrictEqual(UNCLEAR);
      expect(readPrepare(waiting, sending, done)).toStrictEqual(
        failed('unclear', 'unknown', 120_000),
      );
    });

    it('later and sign_in stay, whenever it began', () => {
      for (const sentAt of [null, ago(300)]) {
        const t = { ...ONE, sentAt };
        expect(readPrepare(errorAnswer(4), t, done)).toStrictEqual(failed('later', 'rate'));
        expect(readPrepare(errorAnswer(190), t, done)).toStrictEqual(
          failed('sign_in', 'signed_out'),
        );
      }
    });
  });

  it.each([100, 200])('%i once after a lost publishing that did act: one post', (code) => {
    // It went through, and its answer was lost. The caller goes on from what it has kept.
    let done = ready(ONE);
    const posts = [publish(ONE, done)];
    const said: unknown[] = [];
    for (const [i, answer] of [errorAnswer(code), stateAnswer('PUBLISHED')].entries()) {
      const t = { ...ONE, sentAt: NOW, now: later(120 + i * 60) };
      const r = prepare(t, done);
      if (r === null) posts.push(publish(t, done));
      else expect(r).toStrictEqual(STATE);
      const read = readPrepare(answer, t, done);
      said.push(read);
      if (read.ok && read.value.kind === 'prepared') done = read.value;
      // As the caller does with both: what was made is given up, and a new one follows.
      else if (!read.ok && ['refused', 'not_found'].includes(read.error.class)) {
        done = NOTHING_PREPARED;
      }
    }
    expect(said).toStrictEqual([UNCLEAR, failed('unclear', 'already_public')]);
    expect(posts).toStrictEqual([PUBLISH]);
    expect(done).toStrictEqual(ready(ONE));
  });
});

describe('why a container failed', () => {
  const ERROR = (status: unknown) => stateAnswer('ERROR', { id: DRAFT, status });

  it.each<[unknown, string]>([
    ['2207050', 'account_restricted'],
    ['2207051', 'blocked'],
    ['2207010', 'text'],
    ['2207040', 'text'],
    [2207040, 'text'],
    ['2207026', 'media'],
    ['2207999', 'media'],
    ['2207051 ', 'media'],
    [undefined, 'media'],
  ])('%j is refused, %s, whenever the sending began', (status, code) => {
    expect(codeOfError(status)).toBe(code);
    for (const sentAt of [null, ago(300)]) {
      const read = readPrepare(ERROR(status), { ...ONE, sentAt }, made(ONE));
      expect(read).toStrictEqual(failed('refused', code));
    }
  });

  it('2207042 is made anew once, and the new one is held back by the limit', () => {
    const anew: Prepared = { ...NOTHING_PREPARED, values: { again: '1' } };
    expect(readPrepare(ERROR('2207042'), ONE, made(ONE))).toStrictEqual({ ok: true, value: anew });
    const { done, calls } = go(ONE, anew, 2);
    expect(calls.map((r) => r.method)).toStrictEqual(['POST', 'GET']);
    expect(prepare(ONE, done)).toStrictEqual(LIMIT);
    expect(readPrepare(limitAnswer(50), ONE, done)).toStrictEqual(QUOTA);
    // A second time, and once a sending has begun, it is the end.
    const second = made(ONE, { again: '1' });
    expect(readPrepare(ERROR('2207042'), ONE, second)).toStrictEqual(failed('refused', 'quota'));
    const sending = { ...ONE, sentAt: ago(300) };
    expect(readPrepare(ERROR('2207042'), sending, made(ONE))).toStrictEqual(
      failed('refused', 'quota'),
    );
  });
});

describe('a time that cannot be read', () => {
  it.each(['2027-01-04T08:00:00.123456Z', '2027-01-04T08:00:00+00:00', '2027-01-04', ''])(
    '%j throws before any request',
    (now) => {
      for (const t of [ONE, ROW, REEL]) {
        for (const done of [NOTHING_PREPARED, made(t), ready(t)]) {
          expect(() => prepare({ ...t, now }, done)).toThrow(TypeError);
        }
      }
    },
  );
});

describe('an id or an answer that is not believed', () => {
  const PAGE = '3001';
  const joined = (t: SendPlan): SendPlan => ({
    ...t,
    account: { ...t.account, parentExternalId: PAGE },
  });
  const whole = go(ROW, NOTHING_PREPARED, 3).done;
  /** What takes an id: a picture's container, a child, a row's container, the post. */
  const READERS: [string, (r: WireResponse) => unknown][] = [
    ['a container', (r) => readPrepare(r, joined(ONE), NOTHING_PREPARED)],
    ['a child', (r) => readPrepare(r, joined(ROW), NOTHING_PREPARED)],
    ['the container of a row', (r) => readPrepare(r, joined(ROW), whole)],
    ['a Reel', (r) => readPrepare(r, joined(REEL), NOTHING_PREPARED)],
    ['a post', (r) => readPublish(r, joined(ONE), ready(ONE))],
  ];

  it.each(READERS)('%s with the id of the Page, or beside success false', (_name, read) => {
    expect(read(idAnswer('5009'))).toMatchObject({ ok: true });
    expect(read(json(200, { id: '5009', success: true }))).toMatchObject({ ok: true });
    for (const id of [PAGE, Number(PAGE)]) expect(read(idAnswer(id))).toStrictEqual(UNCLEAR);
    for (const success of [false, 'false']) {
      expect(read(json(200, { id: '5009', success }))).toStrictEqual(UNCLEAR);
    }
  });
});
