// @vitest-environment node
// The live tool against a made-up Google: everything goes through a `send` of the test, never `fetch`.
// Time is made up too: `sleep` moves the clock and returns at once.
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { google } from '../../../packages/posts-wire-google/src/index.ts';
import { liveCheck, QUESTIONS, tieToStop } from '../live-google.mjs';

const CODE = 'run0code';
const WORDS = `Test, please ignore (${CODE})`;
const TOKEN = 'ya29.Secret-token_value';
const SIGNED = 'https://files.example/picture.jpg?signature=very-secret';
const ENV = {
  POSTS_LIVE_GOOGLE_ACCOUNT: 'accounts/1001',
  POSTS_LIVE_GOOGLE_PLACE: 'locations/2002',
  POSTS_LIVE_GOOGLE_PLACE_NAME: 'Example Bakery',
  POSTS_LIVE_GOOGLE_TOKEN: TOKEN,
  POSTS_LIVE_GOOGLE_PICTURE_URL: SIGNED,
  POSTS_LIVE_GOOGLE_PNG_URL: 'https://files.example/picture.png?signature=other-secret',
  POSTS_LIVE_GOOGLE_LINK_URL: 'https://example.com/page',
};
const BASE = 'accounts/1001/locations/2002/localPosts';
const START = Date.parse('2027-01-04T08:00:00.000Z');

// biome-ignore lint/suspicious/noExplicitAny: bodies of the made-up Google, read by their members
type Json = Record<string, any>;
interface Request {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}
interface Call {
  method: string;
  path: string;
  body: Json | undefined;
  at: number;
}
interface Post {
  name: string;
  summary: string;
  state: string;
  /** Not in the list and not by id before this instant. */
  from: number;
  callToAction?: Json | undefined;
}
type Answer = { status: number; body: unknown; headers?: Record<string, string> };
/** An answer instead of the made-up one, or `'throw'`; `act` does what Google would have done. */
type Hook = (call: Call, act: () => Answer) => Answer | 'throw' | 'never' | undefined;

const answer = (status: number, body: unknown): Answer => ({ status, body });
const problem = (status: number, word: string) =>
  answer(status, { error: { code: status, status: word, message: `${TOKEN} ${SIGNED}` } });
const gone = () => problem(404, 'NOT_FOUND');
const isCreate = (call: Call) => call.method === 'POST';
const isList = (call: Call) => call.method === 'GET' && call.path.endsWith('/localPosts');
const isOne = (call: Call) => call.method === 'GET' && /\/localPosts\/[^/]+$/.test(call.path);

function fake(start: { posts?: Post[]; place?: Json } = {}) {
  const calls: Call[] = [];
  const posts = new Map<string, Post>();
  const foreign = { name: `${BASE}/9`, summary: 'Our own news.', state: 'LIVE', from: 0 };
  for (const post of start.posts ?? [foreign]) posts.set(post.name, post);
  const state = {
    time: START,
    hook: undefined as Hook | undefined,
    number: 100,
    mostAtOnce: 0,
    /** How long after its create a post is not to be seen. */
    lag: 0,
  };
  const mine = () => [...posts.values()].filter((p) => p.summary.startsWith(WORDS));
  const seen = (p: Post | undefined) => (p && p.from <= state.time ? p : undefined);
  const view = (p: Post) => ({
    name: p.name,
    summary: p.summary,
    state: p.state,
    createTime: new Date(START).toISOString(),
    searchUrl: `https://local.google.com/place?id=${p.name.split('/').at(-1)}`,
    ...(p.callToAction && { callToAction: p.callToAction }),
  });

  function real(call: Call): Answer {
    const name = call.path.replace(/^\/v4\//, '');
    if (call.path === '/v1/accounts') return answer(200, { accounts: [{ name: 'accounts/1001' }] });
    if (call.path.endsWith('/locations')) {
      return answer(200, {
        locations: [
          {
            name: 'locations/2002',
            title: 'Example Bakery',
            metadata: { hasVoiceOfMerchant: true },
            ...start.place,
          },
        ],
      });
    }
    if (isList(call)) {
      const list = [...posts.values()].filter((p) => seen(p)).reverse();
      return answer(200, list.length === 0 ? {} : { localPosts: list.map(view) });
    }
    if (isCreate(call)) {
      state.number += 1;
      const post: Post = {
        name: `${BASE}/${state.number}`,
        summary: call.body?.summary ?? '',
        state: 'LIVE',
        from: state.time + state.lag,
        callToAction: call.body?.callToAction,
      };
      posts.set(post.name, post);
      state.mostAtOnce = Math.max(state.mostAtOnce, mine().length);
      return answer(200, view(post));
    }
    const post = seen(posts.get(name));
    if (!post) return gone();
    if (call.method === 'DELETE') {
      posts.delete(name);
      return answer(200, {});
    }
    if (call.method === 'PATCH') post.summary = call.body?.summary;
    return answer(200, view(post));
  }

  const send = async (request: Request) => {
    const url = new URL(request.url);
    const call: Call = {
      method: request.method,
      path: url.pathname,
      body: request.body === undefined ? undefined : JSON.parse(request.body),
      at: state.time,
    };
    calls.push(call);
    expect(request.headers.authorization).toBe('Bearer {{secret:oauthAccessToken}}');
    let acted: Answer | undefined;
    const act = () => {
      acted ??= real(call);
      return acted;
    };
    const told = state.hook?.(call, act) ?? act();
    if (told === 'throw') throw new Error(`failed with Bearer ${TOKEN} at ${SIGNED}`);
    if (told === 'never') return new Promise<never>(() => {});
    return {
      status: told.status,
      headers: told.headers ?? {},
      body: new TextEncoder().encode(JSON.stringify(told.body)),
    };
  };

  const lines: string[] = [];
  const stop = new AbortController();
  const run = (args: string[] = ['--yes'], more: Json = {}) =>
    liveCheck({
      wire: google,
      send,
      env: ENV,
      now: () => new Date(state.time),
      sleep: async (ms: number) => {
        state.time += ms;
      },
      say: (line: string) => lines.push(line),
      args,
      code: CODE,
      stop: stop.signal,
      ...more,
    });
  const count = (test: (call: Call) => boolean) => calls.filter(test).length;
  const said = () => lines.join('\n');
  const answered = (key: string) => lines.find((l) => l.startsWith(`question ${key}: `));
  return { calls, posts, state, mine, send, run, lines, said, answered, count, stop };
}

/** The `n`th call that `test` takes, counted from 1. */
function nth(test: (call: Call) => boolean, n: number) {
  let seen = 0;
  return (call: Call) => test(call) && ++seen === n;
}
const old = (name: string, code: string): Post => ({
  name: `${BASE}/${name}`,
  summary: `Test, please ignore (${code}) left over`,
  state: 'LIVE',
  from: 0,
});

function nothingSecret(text: string) {
  for (const secret of [TOKEN, 'very-secret', 'other-secret', 'Secret-token']) {
    expect(text).not.toContain(secret);
  }
}

describe('a whole run', () => {
  it('[good run] answers every question, keeps at most two posts and leaves none', async () => {
    const g = fake();
    expect(await g.run()).toBe(0);
    for (const key of QUESTIONS) {
      expect(g.lines.filter((l) => l.startsWith(`question ${key}: `))).toHaveLength(1);
      expect(g.answered(key)).toBe(`question ${key}: yes`);
    }
    expect(g.lines.filter((l) => l.startsWith('question '))).toHaveLength(QUESTIONS.length);
    expect(g.count(isCreate)).toBe(10);
    expect(g.state.mostAtOnce).toBe(2);
    expect(g.mine()).toEqual([]);
    expect(g.posts.size).toBe(1);
    expect(g.said()).toContain(`the code of this run: ${CODE}`);
    for (const call of g.calls.filter(isCreate)) {
      expect(call.body?.summary.startsWith(WORDS)).toBe(true);
    }
    const bodies = g.calls.filter(isCreate).map((c) => c.body as Json);
    expect(bodies[0]?.callToAction.url).toBe(ENV.POSTS_LIVE_GOOGLE_LINK_URL);
    expect(bodies[0]?.media[0].sourceUrl).toBe(SIGNED);
    expect(bodies[1]?.callToAction).toEqual({ actionType: 'CALL' });
    expect(bodies[2]?.offer.redeemOnlineUrl).toBe(ENV.POSTS_LIVE_GOOGLE_LINK_URL);
    expect(bodies[2]?.callToAction).toBeUndefined();
    expect(bodies[3]?.topicType).toBe('EVENT');
    expect(bodies[4]?.summary).toHaveLength(1501);
    expect(bodies[5]?.event.title).toHaveLength(200);
    expect(bodies[6]?.offer.couponCode).toHaveLength(100);
    expect(bodies[7]?.offer.termsConditions).toHaveLength(1501);
    expect(bodies[8]?.media[0].sourceUrl).toBe(ENV.POSTS_LIVE_GOOGLE_PNG_URL);
    // A blank at an end may be cut away, and the limit would not have been tried.
    for (const text of [
      bodies[4]?.summary,
      bodies[5]?.event.title,
      bodies[6]?.offer.couponCode,
      bodies[7]?.offer.termsConditions,
    ]) {
      expect(text).toBe(text.trim());
    }
    const change = g.calls.find((c) => c.method === 'PATCH');
    expect(change?.body?.summary).toBe(`${WORDS} Changed.`);
  });

  it('[good run] the first post is deleted twice before a second one is made', async () => {
    const g = fake();
    await g.run();
    const second = g.calls.indexOf(g.calls.filter(isCreate)[1] as Call);
    const deletes = g.calls.slice(0, second).filter((c) => c.method === 'DELETE');
    expect(deletes.map((c) => c.path)).toEqual([`/v4/${BASE}/101`, `/v4/${BASE}/101`]);
  });

  it('[good run] the held post is deleted once the order is known, before the next one', async () => {
    const g = fake();
    await g.run();
    const made = g.calls.filter(isCreate);
    const before = g.calls.slice(0, g.calls.indexOf(made[3] as Call));
    const deleted = before.filter((c) => c.method === 'DELETE').map((c) => c.path);
    expect(deleted).toContain(`/v4/${BASE}/102`);
    expect(deleted).toContain(`/v4/${BASE}/103`);
  });

  it('[good run] a limit that is refused answers no, and the run goes on', async () => {
    const g = fake();
    g.state.hook = (call) =>
      isCreate(call) && call.body?.summary.length === 1501
        ? problem(400, 'INVALID_ARGUMENT')
        : undefined;
    expect(await g.run()).toBe(0);
    expect(g.answered('text_max')).toBe('question text_max: no 400 INVALID_ARGUMENT');
    expect(g.answered('picture_png')).toBe('question picture_png: yes');
  });

  it('[good run] the list in the other order, a post that leaves LIVE and a rejected call', async () => {
    const g = fake();
    g.state.hook = (call, act) => {
      if (isList(call)) {
        const list = (act().body as Json).localPosts;
        if (list) return answer(200, { localPosts: [...list].reverse() });
      }
      if (call.method === 'PATCH') {
        act();
        const post = g.posts.get(call.path.slice(4)) as Post;
        post.state = 'PROCESSING';
      }
      if (isCreate(call) && call.body?.callToAction?.actionType === 'CALL') {
        act();
        for (const p of g.mine()) p.state = 'REJECTED';
      }
      return undefined;
    };
    await g.run();
    expect(g.answered('look_order')).toBe('question look_order: no');
    expect(g.answered('edit_state')).toBe('question edit_state: no');
    expect(g.answered('call_state')).toBe('question call_state: no');
    expect(g.mine()).toEqual([]);
  });

  it('[good run] a 429 to a create is not sent again', async () => {
    const g = fake();
    g.state.hook = (call) =>
      isCreate(call) && call.body?.offer?.couponCode
        ? problem(429, 'RESOURCE_EXHAUSTED')
        : undefined;
    expect(await g.run()).toBe(0);
    expect(g.answered('code_max')).toBe('question code_max: unclear (rate) 429 RESOURCE_EXHAUSTED');
    expect(g.count((c) => isCreate(c) && Boolean(c.body?.offer?.couponCode))).toBe(1);
  });
});

describe('before anything is sent', () => {
  it('[no argument] lists what it would do and what is missing by name, and sends nothing', async () => {
    const g = fake();
    const env = { ...ENV, POSTS_LIVE_GOOGLE_TOKEN: '', POSTS_LIVE_GOOGLE_PLACE: undefined };
    expect(await g.run([], { env })).toBe(0);
    expect(g.calls).toEqual([]);
    expect(g.said()).toContain('missing: POSTS_LIVE_GOOGLE_PLACE, POSTS_LIVE_GOOGLE_TOKEN');
    nothingSecret(g.said());
  });

  it('[missing variable] ends with 2 for each one', async () => {
    for (const name of Object.keys(ENV)) {
      for (const args of [['--yes'], ['--clean', 'abcd1234']]) {
        const g = fake();
        expect(await g.run(args, { env: { ...ENV, [name]: undefined } })).toBe(2);
        expect(g.calls).toEqual([]);
        expect(g.said()).toContain(`missing: ${name}`);
      }
    }
  });

  it('[missing variable] a value that is not of its form ends with 2 as well', async () => {
    for (const [name, value] of [
      ['POSTS_LIVE_GOOGLE_ACCOUNT', '1001'],
      ['POSTS_LIVE_GOOGLE_PLACE', 'accounts/1001/locations/2002'],
      ['POSTS_LIVE_GOOGLE_PNG_URL', 'http://files.example/a.png'],
    ] as const) {
      const g = fake();
      expect(await g.run(['--yes'], { env: { ...ENV, [name]: value } })).toBe(2);
      expect(g.calls).toEqual([]);
      expect(g.said()).toContain(name);
      expect(g.said()).not.toContain(value);
    }
  });

  it('[arguments] anything but none, --yes or --clean <code> ends with 2', async () => {
    const wrong = [
      ['--yes=false'],
      ['--yes', '--clean'],
      ['--yes', '--clean', 'abcd1234'],
      ['--clean', 'abcd1234', '--yes'],
      ['--clean'],
      ['--clean', 'ABCD1234'],
      ['--clean', 'abc'],
      ['--clean', '--yes'],
      ['--yes', '--yes'],
      ['yes'],
    ];
    for (const args of wrong) {
      const g = fake();
      expect(await g.run(args), args.join(' ')).toBe(2);
      expect(g.calls).toEqual([]);
    }
  });

  it('[arguments] nothing has a default', async () => {
    for (const member of ['wire', 'send', 'env', 'now', 'sleep', 'say', 'args', 'code', 'stop']) {
      const g = fake();
      await expect(g.run(['--yes'], { [member]: undefined })).rejects.toThrow(TypeError);
      expect(g.calls).toEqual([]);
    }
  });

  it('[in CI] neither --yes nor --clean runs', async () => {
    for (const args of [['--yes'], ['--clean', 'abcd1234']]) {
      const g = fake();
      expect(await g.run(args, { env: { ...ENV, CI: '' } })).toBe(2);
      expect(g.calls).toEqual([]);
    }
  });

  it('[token form] a token with a line break is never handed to the way out', async () => {
    const g = fake();
    const env = { ...ENV, POSTS_LIVE_GOOGLE_TOKEN: `${TOKEN}\nmore` };
    expect(await g.run(['--yes'], { env })).toBe(2);
    expect(g.calls).toEqual([]);
    nothingSecret(g.said());
  });
});

describe('the place', () => {
  it('[wrong place] not there, not verified or another name: nothing is posted', async () => {
    for (const place of [
      { name: 'locations/3003' },
      { metadata: { hasVoiceOfMerchant: false } },
      { title: 'Example bakery' },
    ]) {
      for (const args of [['--yes'], ['--clean', 'abcd1234']]) {
        const g = fake({ place });
        expect(await g.run(args)).toBe(2);
        expect(g.calls.map((c) => c.path)).toEqual(['/v1/accounts', '/v1/accounts/1001/locations']);
        expect(g.said()).not.toContain('Example bakery');
      }
    }
  });

  it('[wrong place] the place under another account than the named one', async () => {
    const g = fake();
    const env = { ...ENV, POSTS_LIVE_GOOGLE_ACCOUNT: 'accounts/5005' };
    expect(await g.run(['--yes'], { env })).toBe(2);
    expect(g.count(isCreate)).toBe(0);
  });

  it('[foreign request] a look and a remove that name another place reach no send', async () => {
    const elsewhere = (r: Json) => ({ ...r, url: r.url.replace('/2002/', '/6006/') });
    const look = fake();
    const wire = {
      ...google,
      look: (...a: Parameters<typeof google.look>) => elsewhere(google.look(...a)),
      remove: (...a: Parameters<NonNullable<typeof google.remove>>) =>
        elsewhere(google.remove?.(...a) as Json),
    };
    expect(await look.run(['--yes'], { wire })).toBe(1);
    expect(look.count((c) => c.path.includes('6006'))).toBe(0);
    expect(look.count(isCreate)).toBe(0);

    const remove = fake();
    expect(await remove.run(['--yes'], { wire: { ...wire, look: google.look } })).toBe(1);
    expect(remove.count((c) => c.method === 'DELETE')).toBe(0);
    expect(remove.count(isCreate)).toBe(1);
    expect(remove.said()).toContain(`a post may still stand: ${BASE}/101 code ${CODE}`);
  });
});

describe('when something goes wrong', () => {
  it('[one post first] a delete that is refused: no second post', async () => {
    const g = fake();
    g.state.hook = (call) =>
      call.method === 'DELETE' ? problem(403, 'PERMISSION_DENIED') : undefined;
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(1);
    expect(g.said()).toContain(`a post may still stand: ${BASE}/101`);
    expect(g.answered('text_max')).toBe('question text_max: unclear (not_tried)');
  });

  it('[one post first] a create that is refused or told to wait: no second post', async () => {
    for (const told of [problem(400, 'INVALID_ARGUMENT'), problem(429, 'RESOURCE_EXHAUSTED')]) {
      const g = fake();
      g.state.hook = (call) => (isCreate(call) ? told : undefined);
      expect(await g.run()).toBe(1);
      expect(g.count(isCreate)).toBe(1);
      expect(g.said()).toContain('no further post is made (first_post)');
    }
  });

  it('[one post first] a post that the list never shows, or that still answers', async () => {
    const unlisted = fake();
    unlisted.state.hook = (call, act) => {
      if (!isList(call)) return undefined;
      const list = (act().body as Json).localPosts as Json[];
      return answer(200, { localPosts: list.filter((p) => !p.name.endsWith('/101')) });
    };
    expect(await unlisted.run()).toBe(1);
    expect(unlisted.count(isCreate)).toBe(1);
    expect(unlisted.mine()).toEqual([]);
    expect(unlisted.state.time - START).toBeLessThan(6 * 60_000);

    const still = fake();
    still.state.hook = (call) => (call.method === 'DELETE' ? answer(200, {}) : undefined);
    expect(await still.run()).toBe(1);
    expect(still.count(isCreate)).toBe(1);
    expect(still.said()).toContain('still answers by its id');
  });

  it('[one post first] a post that never answers by its id, though the list shows it', async () => {
    const g = fake();
    g.state.hook = (call) => (isOne(call) ? gone() : undefined);
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(1);
    expect(g.said()).toContain(`a post did not answer by its id within five minutes: ${BASE}/101`);
    expect(g.mine()).toEqual([]);
  });

  it('[one post first] a second delete that is not answered not_found: no second post', async () => {
    const g = fake();
    const second = nth((c) => c.method === 'DELETE', 2);
    g.state.hook = (call) => (second(call) ? answer(200, {}) : undefined);
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(1);
    expect(g.said()).toContain('did not answer not_found the second time');
  });

  it('[20 minutes] makes nothing more and cleans up', async () => {
    const g = fake();
    const third = nth(isCreate, 3);
    g.state.hook = (call) => {
      if (third(call)) g.state.time += 20 * 60_000;
      return undefined;
    };
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(3);
    expect(g.said()).toContain('no further post is made (time_up)');
    expect(g.mine()).toEqual([]);
  });

  it('[signed out] in the middle: nothing more is made and what stands is printed', async () => {
    const g = fake();
    const third = nth(isCreate, 3);
    let isOut = false;
    g.state.hook = (call) => {
      isOut ||= third(call);
      return isOut ? problem(401, 'UNAUTHENTICATED') : undefined;
    };
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(3);
    expect(g.said()).toContain('no further post is made (signed_out)');
    expect(g.said()).toContain(`a post may still stand: ${BASE}/102 code ${CODE}`);
    expect(g.answered('code_max')).toBe('question code_max: unclear (not_tried)');
  });

  it('[lost and found] a create without an answer is found by its code and deleted', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    g.state.hook = (call, act) => {
      if (!second(call)) return undefined;
      act();
      return 'throw';
    };
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(2);
    expect(g.mine()).toEqual([]);
    expect(g.said()).not.toContain('may still appear');
  });

  it('[lost and late] a post that shows after two minutes is still deleted', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    g.state.hook = (call, act) => {
      if (!second(call)) return undefined;
      g.state.lag = 2 * 60_000;
      act();
      return 'throw';
    };
    expect(await g.run()).toBe(1);
    expect(g.mine()).toEqual([]);
    expect(g.state.time - START).toBeGreaterThan(2 * 60_000);
    expect(g.said()).not.toContain('may still appear');
  });

  it('[lost and late] a post not there yet when it is deleted is looked for and deleted', async () => {
    const g = fake();
    const ninth = nth(isCreate, 9);
    g.state.hook = (call, act) => {
      if (!ninth(call)) return undefined;
      // Made, but for four minutes neither its id nor the list knows it.
      g.state.lag = 4 * 60_000;
      const told = act();
      g.state.lag = 0;
      return told;
    };
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(9);
    expect(g.mine()).toEqual([]);
    expect(g.said()).toContain(`a post was not there when it was deleted: ${BASE}/109`);
    expect(g.said()).not.toContain('may still appear');
  });

  it('[lost for good] a post not there when it is deleted, and never seen again', async () => {
    const g = fake();
    const ninth = nth(isCreate, 9);
    g.state.hook = (call, act) => {
      if (!ninth(call)) return undefined;
      g.state.lag = 60 * 60_000;
      return act();
    };
    expect(await g.run()).toBe(1);
    expect(g.said()).toContain(`it may still appear; look at the profile, or run --clean ${CODE}`);
  });

  it('[lost and late] a found post whose delete answers not_found is looked for further', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    const isDelete = (c: Call) => c.method === 'DELETE' && c.path.endsWith('/102');
    g.state.hook = (call, act) => {
      if (isDelete(call) && g.count(isDelete) <= 2) return gone();
      if (!second(call)) return undefined;
      act();
      return 'throw';
    };
    expect(await g.run()).toBe(1);
    expect(g.mine()).toEqual([]);
    expect(g.count(isDelete)).toBe(3);
    expect(g.said()).not.toContain('may still appear');
  });

  it('[error in the middle] a delete without an answer that was done is no post in doubt', async () => {
    for (const told of ['throw', problem(500, 'INTERNAL')] as const) {
      const g = fake();
      const third = nth((c) => c.method === 'DELETE', 3);
      g.state.hook = (call, act) => {
        if (!third(call)) return undefined;
        act();
        return told;
      };
      expect(await g.run()).toBe(1);
      expect(g.mine()).toEqual([]);
      expect(g.said()).not.toContain('was not there when it was deleted');
      expect(g.said()).not.toContain('may still');
    }
  });

  it('[error in the middle] a look by id that cannot be read: no further post', async () => {
    const g = fake();
    g.state.hook = (call) =>
      isOne(call) && g.count(isCreate) === 2 ? problem(500, 'INTERNAL') : undefined;
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(2);
    // At once, not after five minutes of further looks.
    expect(g.said()).toContain('no further post is made (unknown)');
    expect(g.mine()).toEqual([]);
  });

  it('[error in the middle] a delete is asked again after the wait that Google names', async () => {
    const g = fake();
    const first = nth((c) => c.method === 'DELETE', 1);
    g.state.hook = (call) =>
      first(call)
        ? { ...problem(429, 'RESOURCE_EXHAUSTED'), headers: { 'retry-after': '200' } }
        : undefined;
    expect(await g.run()).toBe(0);
    const [one, two] = g.calls.filter((c) => c.method === 'DELETE');
    expect((two?.at ?? 0) - (one?.at ?? 0)).toBeGreaterThanOrEqual(200_000);
  });

  it('[error in the middle] a post that is still listed at the end, though it is deleted', async () => {
    const g = fake();
    g.state.hook = (call, act) => {
      if (!isList(call) || g.count(isCreate) < 10 || g.mine().length > 0) return undefined;
      const list = (act().body as Json).localPosts as Json[];
      return answer(200, {
        localPosts: [{ name: `${BASE}/110`, summary: WORDS, state: 'LIVE' }, ...list],
      });
    };
    expect(await g.run()).toBe(1);
    expect(g.said()).toContain(`a post is still listed and may stand there: ${BASE}/110`);
  });

  it('[lost for good] a post that never shows: exit 1 with the code and what to do', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    g.state.hook = (call) => (second(call) ? 'throw' : undefined);
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(2);
    expect(g.said()).toContain(`it may still appear; look at the profile, or run --clean ${CODE}`);
    expect(g.state.time - START).toBeGreaterThanOrEqual(5 * 60_000);
  });

  it('[lost for good] a 500 to a create is a lost answer too', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    g.state.hook = (call) => (second(call) ? problem(500, 'INTERNAL') : undefined);
    expect(await g.run()).toBe(1);
    expect(g.said()).toContain('may still appear');
    expect(g.count(isCreate)).toBe(2);
  });

  it('[lost and late] a create whose answer the wire throws on is looked for too', async () => {
    const g = fake({ posts: [] });
    let creates = 0;
    const wire = {
      ...google,
      readPublish: (...a: Parameters<typeof google.readPublish>) => {
        creates += 1;
        if (creates !== 2) return google.readPublish(...a);
        g.state.hook = (call) =>
          isList(call) && g.state.time < START + 90_000 ? empty : undefined;
        throw new Error('broke');
      },
    };
    const empty = answer(200, { localPosts: [] });
    expect(await g.run(['--yes'], { wire })).toBe(1);
    expect(g.mine()).toEqual([]);
    expect(g.said()).not.toContain('may still appear');
    expect(g.said()).not.toContain('list_empty');
  });

  it('[lost for good] a post that could not be deleted does not stand in for the lost one', async () => {
    const g = fake();
    const offer = nth(isCreate, 3);
    g.state.hook = (call) => {
      if (offer(call)) return 'throw';
      // The call post, which is held, cannot be deleted.
      return call.method === 'DELETE' && call.path.endsWith('/102')
        ? problem(403, 'PERMISSION_DENIED')
        : undefined;
    };
    expect(await g.run()).toBe(1);
    expect(g.said()).toContain('may still appear');
    expect(g.said()).toContain(`a post may still stand: ${BASE}/102`);
  });

  it('[stopped] during a create that is answered: the post is deleted, no further one made', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    g.state.hook = (call) => {
      if (second(call)) g.stop.abort();
      return undefined;
    };
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(2);
    expect(g.mine()).toEqual([]);
    expect(g.said()).toContain('no further post is made (stopped)');
  });

  it('[stopped] during a create without an answer: a lost one', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    g.state.hook = (call, act) => {
      if (!second(call)) return undefined;
      act();
      g.stop.abort();
      return 'never';
    };
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(2);
    expect(g.mine()).toEqual([]);
    expect(g.said()).toContain('no further post is made (lost)');
  });

  it('[stopped] in the pause before a create: it is not sent', async () => {
    const g = fake();
    const sleep = async (ms: number) => {
      g.state.time += ms;
      // The two deletes of the first post are done: this is the pause before the second create.
      if (g.count((c) => c.method === 'DELETE') === 2) g.stop.abort();
    };
    expect(await g.run(['--yes'], { sleep })).toBe(1);
    expect(g.count(isCreate)).toBe(1);
    expect(g.said()).toContain('no further post is made (stopped)');
  });

  it('[stopped] by each signal and by an output that is closed', () => {
    for (const event of ['SIGINT', 'SIGTERM', 'SIGHUP', 'error']) {
      const stdout = new EventEmitter();
      const program = Object.assign(new EventEmitter(), { stdout });
      const stop = new AbortController();
      tieToStop(program, stop);
      expect(stop.signal.aborted).toBe(false);
      (event === 'error' ? stdout : program).emit(event, new Error('EPIPE'));
      expect(stop.signal.aborted).toBe(true);
    }
  });

  it('[error in the middle] a wire that throws: everything is still deleted', async () => {
    const g = fake();
    let reads = 0;
    const wire = {
      ...google,
      readLook: (...a: Parameters<typeof google.readLook>) => {
        reads += 1;
        if (g.count(isCreate) === 3 && reads > 0 && g.mine().length === 2) {
          reads = -1000;
          throw new Error(`broke with ${TOKEN}`);
        }
        return google.readLook(...a);
      },
    };
    expect(await g.run(['--yes'], { wire })).toBe(1);
    expect(g.count(isCreate)).toBe(3);
    expect(g.mine()).toEqual([]);
    expect(g.said()).toContain('(tool_error)');
    nothingSecret(g.said());
  });

  it('[error in the middle] a delete answered 429 is asked again after the wait', async () => {
    const g = fake();
    const first = nth((c) => c.method === 'DELETE', 1);
    g.state.hook = (call) => (first(call) ? problem(429, 'RESOURCE_EXHAUSTED') : undefined);
    expect(await g.run()).toBe(0);
    const [one, two] = g.calls.filter((c) => c.method === 'DELETE');
    expect(two?.path).toBe(one?.path);
    expect((two?.at ?? 0) - (one?.at ?? 0)).toBeGreaterThanOrEqual(60_000);
    expect(g.mine()).toEqual([]);
  });

  it('[error in the middle] a delete is asked again three times, then it could not be done', async () => {
    const g = fake();
    g.state.hook = (call) =>
      call.method === 'DELETE' ? problem(429, 'RESOURCE_EXHAUSTED') : undefined;
    expect(await g.run()).toBe(1);
    // The run, the clean-up and the last list, four times each.
    expect(g.count((c) => c.method === 'DELETE')).toBe(12);
    expect(g.said()).toContain('a post could not be deleted (rate)');
  });

  it('[foreign post] a post without the code of the run is never touched', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    g.state.hook = (call, act) => {
      if (!second(call)) return undefined;
      g.posts.set(`${BASE}/8`, {
        name: `${BASE}/8`,
        summary: `About ${WORDS}`,
        state: 'LIVE',
        from: 0,
      });
      act();
      return 'throw';
    };
    await g.run();
    expect([...g.posts.keys()].sort()).toEqual([`${BASE}/8`, `${BASE}/9`]);
    const deleted = g.calls.filter((c) => c.method === 'DELETE').map((c) => c.path);
    expect(deleted).not.toContain(`/v4/${BASE}/8`);
    expect(deleted).not.toContain(`/v4/${BASE}/9`);
  });

  it('[foreign post] a post of another code that appears on the way is left alone', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    g.state.hook = (call) => {
      if (second(call)) g.posts.set(`${BASE}/7`, old('7', 'other789'));
      return undefined;
    };
    await g.run();
    expect([...g.posts.keys()].sort()).toEqual([`${BASE}/7`, `${BASE}/9`]);
  });

  it('[unreadable list] at the end: printed, exit 1', async () => {
    const g = fake();
    g.state.hook = (call) =>
      isList(call) && g.count(isCreate) === 10 && g.mine().length === 0
        ? problem(500, 'INTERNAL')
        : undefined;
    expect(await g.run()).toBe(1);
    expect(g.said()).toContain('the list of the place cannot be read at the end (unknown)');
  });

  it('[unreadable list] a post of another run is not read over: the run does not begin', async () => {
    const g = fake();
    g.state.hook = (call) => (isList(call) ? problem(500, 'INTERNAL') : undefined);
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(0);
  });

  it('[empty object] at the end without a lost answer it is the empty list', async () => {
    const g = fake({ posts: [] });
    expect(await g.run()).toBe(0);
    expect(g.said()).toContain('list_empty: the empty list is {}');
  });

  it('[empty object] after a lost answer it stays a list that cannot be read', async () => {
    const g = fake({ posts: [] });
    const second = nth(isCreate, 2);
    g.state.hook = (call, act) => {
      if (!second(call)) return undefined;
      act();
      return 'throw';
    };
    expect(await g.run()).toBe(1);
    expect(g.said()).not.toContain('list_empty');
    expect(g.said()).toContain('the list of the place cannot be read at the end');
  });

  it('[empty object] nor after a look or a change without a clear answer', async () => {
    for (const isLost of [isOne, (call: Call) => call.method === 'PATCH']) {
      const g = fake({ posts: [] });
      const first = nth(isLost, 1);
      g.state.hook = (call) => (first(call) ? problem(500, 'INTERNAL') : undefined);
      if (isLost === isOne) g.state.hook = (call) => (first(call) ? 'throw' : undefined);
      expect(await g.run()).toBe(1);
      expect(g.mine()).toEqual([]);
      expect(g.said()).not.toContain('list_empty');
    }
  });

  it('[empty object] with a post that still answers by its id it is not believed', async () => {
    const g = fake({ posts: [] });
    g.state.hook = (call) => {
      // At the end the list says {}, and the first post still answers.
      if (g.count(isCreate) < 10 || g.mine().length > 0) return undefined;
      if (isOne(call) && call.path.endsWith('/101')) {
        return answer(200, { name: `${BASE}/101`, state: 'LIVE' });
      }
      return undefined;
    };
    expect(await g.run()).toBe(1);
    expect(g.said()).not.toContain('list_empty');
  });

  it('[strange id] answers id_form no, makes no further post and prints the raw name', async () => {
    const g = fake();
    const second = nth(isCreate, 2);
    const name = `${BASE}/a:b ${TOKEN}`;
    g.state.hook = (call) =>
      second(call)
        ? answer(200, { name, state: 'LIVE', searchUrl: 'https://local.google.com/place?id=7' })
        : undefined;
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(2);
    expect(g.answered('id_form')).toBe('question id_form: no');
    expect(g.said()).toContain(`name "${BASE}/a:b [hidden]"`);
    expect(g.said()).toContain('searchUrl https://local.google.com/place?id=7');
    nothingSecret(g.said());
  });

  it('[strange id] a page token that does not fit answers no', async () => {
    const g = fake();
    g.state.hook = (call, act) =>
      call.path === '/v1/accounts'
        ? answer(200, { ...(act().body as Json), nextPageToken: 'x'.repeat(2049) })
        : undefined;
    // The list of accounts cannot be read with such a token, so nothing is posted.
    expect(await g.run()).toBe(1);
    expect(g.count(isCreate)).toBe(0);

    // In the list of posts, once the run is under way, the question is answered.
    const later = fake();
    later.state.hook = (call, act) =>
      isList(call) && later.count(isCreate) === 1
        ? answer(200, { ...(act().body as Json), nextPageToken: 'x'.repeat(2049) })
        : undefined;
    expect(await later.run()).toBe(1);
    expect(later.count(isCreate)).toBe(1);
    expect(later.answered('id_form')).toBe('question id_form: no');
    expect(later.mine()).toEqual([]);
  });

  it('[pause] lies between two requests that write', async () => {
    const g = fake();
    await g.run();
    const writes = g.calls.filter((c) => c.method !== 'GET');
    expect(writes.length).toBeGreaterThan(20);
    for (let i = 1; i < writes.length; i++) {
      expect((writes[i]?.at ?? 0) - (writes[i - 1]?.at ?? 0)).toBeGreaterThanOrEqual(7_000);
    }
  });
});

describe('the button of an offer', () => {
  const isButton = (call: Call) =>
    isCreate(call) && call.body?.topicType === 'OFFER' && Boolean(call.body?.callToAction);

  it('[offer button] kept: yes, its address printed, two minutes, then deleted', async () => {
    const g = fake();
    await g.run();
    const made = g.calls.find(isButton) as Call;
    expect(made.body?.callToAction).toEqual({
      actionType: 'LEARN_MORE',
      url: ENV.POSTS_LIVE_GOOGLE_LINK_URL,
    });
    expect(made.body?.offer.redeemOnlineUrl).toBe(ENV.POSTS_LIVE_GOOGLE_LINK_URL);
    expect(g.said()).toContain('look for the button');
    expect(g.said()).toContain('https://local.google.com/place?id=110');
    const last = g.calls.filter((c) => c.method === 'DELETE').at(-1) as Call;
    expect(last.at - made.at).toBeGreaterThanOrEqual(2 * 60_000);
    expect(g.mine()).toEqual([]);
  });

  it('[offer button] not there: no, the post deleted', async () => {
    const g = fake();
    g.state.hook = (call, act) => {
      if (!isButton(call)) return undefined;
      const told = act();
      for (const p of g.mine()) p.callToAction = undefined;
      return told;
    };
    await g.run();
    expect(g.answered('offer_button')).toBe('question offer_button: no');
    expect(g.mine()).toEqual([]);
  });

  it('[offer button] another address: no; not live yet: nobody is told to look', async () => {
    const g = fake();
    g.state.hook = (call, act) => {
      if (!isButton(call)) return undefined;
      const told = act();
      for (const p of g.mine()) {
        p.callToAction = { actionType: 'LEARN_MORE', url: 'https://example.com/other' };
        p.state = 'PROCESSING';
      }
      return told;
    };
    await g.run();
    expect(g.answered('offer_button')).toBe('question offer_button: no');
    expect(g.said()).not.toContain('look for the button');
    expect(g.mine()).toEqual([]);
  });

  it('[offer button] refused with a 400: no, nothing stands', async () => {
    const g = fake();
    g.state.hook = (call) => (isButton(call) ? problem(400, 'INVALID_ARGUMENT') : undefined);
    expect(await g.run()).toBe(0);
    expect(g.answered('offer_button')).toBe('question offer_button: no 400 INVALID_ARGUMENT');
    expect(g.mine()).toEqual([]);
  });
});

describe('posts of earlier runs', () => {
  it('[earlier run] ends with 2 and names the post and its code', async () => {
    const g = fake({ posts: [old('5', 'older123')] });
    expect(await g.run()).toBe(2);
    expect(g.count((c) => c.method !== 'GET')).toBe(0);
    expect(g.said()).toContain(`${BASE}/5 code older123`);
  });

  it('[earlier run] is found on the second page of the list too', async () => {
    const g = fake({ posts: [old('5', 'older123')] });
    let pages = 0;
    g.state.hook = (call) => {
      if (!isList(call)) return undefined;
      pages += 1;
      return pages === 1 ? answer(200, { localPosts: [], nextPageToken: 'more' }) : undefined;
    };
    expect(await g.run()).toBe(2);
    expect(g.count(isCreate)).toBe(0);
  });

  it('[clean] a list that cannot be read afterwards ends with 1', async () => {
    const g = fake({ posts: [old('5', 'older123')] });
    g.state.hook = (call) =>
      isList(call) && g.posts.size === 0 ? problem(500, 'INTERNAL') : undefined;
    expect(await g.run(['--clean', 'older123'])).toBe(1);
    expect(g.said()).toContain('the list of the place cannot be read (unknown)');
  });

  it('[clean] deletes the posts of the one code on the named place, and no other', async () => {
    const g = fake({
      posts: [
        old('5', 'older123'),
        old('6', 'newer456'),
        { ...old('7', 'older123'), summary: 'Read: Test, please ignore (older123)' },
        { ...old('8', 'older123'), summary: 'Test, please ignore (newer456) older123' },
      ],
    });
    expect(await g.run(['--clean', 'older123'])).toBe(0);
    expect([...g.posts.keys()]).toEqual([`${BASE}/6`, `${BASE}/7`, `${BASE}/8`]);
    expect(g.count(isCreate)).toBe(0);
    const writes = g.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
    expect(writes).toEqual([`DELETE /v4/${BASE}/5`]);
    expect(g.said()).toContain(`${BASE}/6 code newer456`);
  });

  it('[clean] an empty list counts when what was deleted answers not_found', async () => {
    const g = fake({ posts: [old('5', 'older123')] });
    expect(await g.run(['--clean', 'older123'])).toBe(0);
  });

  it('[clean] a post that cannot be deleted ends with 1', async () => {
    const g = fake({ posts: [old('5', 'older123')] });
    g.state.hook = (call) =>
      call.method === 'DELETE' ? problem(403, 'PERMISSION_DENIED') : undefined;
    expect(await g.run(['--clean', 'older123'])).toBe(1);
    expect(g.said()).toContain('a post with the code older123 is still there');
  });
});

describe('what is printed', () => {
  it('[nothing secret] a signed address that stands in no variable', async () => {
    for (const address of [
      'https://storage.example/o/1?X-Goog-Signature=planted',
      'https://maps.google.com/place?id=1&sig=planted',
      'https://google.com.example/planted',
    ]) {
      const g = fake();
      const last = nth(isCreate, 10);
      let isLast = false;
      g.state.hook = (call, act) => {
        isLast ||= last(call);
        return isLast && isOne(call) && act().status === 200
          ? answer(200, { ...(act().body as Json), searchUrl: address })
          : undefined;
      };
      expect(await g.run()).toBe(0);
      expect(g.said()).toContain('two more minutes: [an address]');
      expect(g.said()).not.toContain('planted');
    }
  });

  it('[nothing secret] planted in answers and in errors that are thrown', async () => {
    const planted = [1, 2, 3, 4, 5, 8, 12, 20];
    for (const at of planted) {
      const g = fake();
      let n = 0;
      g.state.hook = (call, act) => {
        n += 1;
        if (n === at) return 'throw';
        const told = act();
        const body = told.body as Json;
        return answer(told.status, {
          ...body,
          ...(body.name && { searchUrl: SIGNED, summary: `${body.summary} ${TOKEN}` }),
          ...(call.method === 'DELETE' && { note: TOKEN }),
        });
      };
      await g.run();
      nothingSecret(g.said());
      expect(g.said()).not.toContain('signature=');
    }
  });
});
