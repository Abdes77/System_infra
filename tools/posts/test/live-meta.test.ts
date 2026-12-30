// @vitest-environment node
// The live tool for Meta against a made-up Meta: nothing leaves this process. The stand-in keeps what was
// made, so that a test can see what is left on the Page.
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { facebook, instagram } from '../../../packages/posts-wire-meta/src/index.ts';
import { liveCheck, QUESTIONS, send } from '../live-meta.mjs';

const PAGE = '3001';
const IG = '17841400000000001';
const APP = '5001';
const TOKEN = 'EAAB-planted-token-zz';
const SECRET = 'planted-app-secret-yy';
const PICTURE = 'https://files.example/one.jpg?signature=planted-signature-pp';
const VIDEO = 'https://files.example/two.mp4?signature=planted-signature-vv';
const ENV = {
  POSTS_LIVE_META_PAGE_ID: PAGE,
  POSTS_LIVE_META_PAGE_TOKEN: TOKEN,
  POSTS_LIVE_META_APP_ID: APP,
  POSTS_LIVE_META_APP_SECRET: SECRET,
  POSTS_LIVE_META_PICTURE_URL: PICTURE,
  POSTS_LIVE_META_VIDEO_URL: VIDEO,
  POSTS_LIVE_META_INSTAGRAM_ID: IG,
};

interface Request {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  uploadOf?: string;
}
type Answered = { status: number; headers: Record<string, string>; body: Uint8Array };
interface Thing {
  id: string;
  kind: 'post' | 'photo' | 'video' | 'comment' | 'container' | 'media';
  text: string;
  at: number;
  deleted: boolean;
  published: boolean;
  parent?: string;
  hidden?: boolean;
  status?: string;
  url?: string;
  type?: string;
}

const answered = (body: unknown, status = 200): Answered => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const refusal = (code: number, subcode?: number): Answered =>
  answered(
    {
      error: {
        message: `planted words of Meta ${TOKEN}`,
        code,
        ...(subcode === undefined ? {} : { error_subcode: subcode }),
      },
    },
    400,
  );
const stamp = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, '+0000');

function fakeMeta() {
  let clock = Date.parse('2027-01-04T08:00:00.000Z');
  let number = 9000;
  const things = new Map<string, Thing>();
  const sent: Request[] = [];
  const make = (kind: Thing['kind'], more: Partial<Thing> = {}, id = String(++number)): Thing => {
    clock += 1000;
    const thing = { id, kind, text: '', at: clock, deleted: false, published: true, ...more };
    things.set(id, thing);
    return thing;
  };
  const listOf = (test: (t: Thing) => boolean) =>
    [...things.values()].filter((t) => !t.deleted && test(t)).sort((a, b) => b.at - a.at);
  const paged = (data: unknown[], query: URLSearchParams) => {
    const limit = Number(query.get('limit') ?? 50);
    const from = Number(query.get('after') ?? 0);
    const more = data.length > from + limit;
    return answered({
      data: data.slice(from, from + limit),
      ...(more
        ? { paging: { next: 'https://x.example/next', cursors: { after: String(from + limit) } } }
        : {}),
    });
  };

  function answer(r: Request): Answered {
    const url = new URL(r.url);
    if (url.hostname === 'rupload.facebook.com') {
      return answered({ success: true });
    }
    const q = url.searchParams;
    const body = r.body === undefined ? {} : JSON.parse(r.body);
    const [, id = '', edge = ''] = url.pathname.split('/').slice(1);
    const thing = things.get(id);
    const write = r.method === 'POST';

    if (r.method === 'DELETE') {
      if (thing === undefined || thing.deleted) return refusal(100, 33);
      thing.deleted = true;
      return answered({ success: true });
    }
    if (id === PAGE || id === IG) {
      if (edge === '') {
        return q.get('fields') === 'id'
          ? answered({ id: PAGE })
          : answered({ has_transitioned_to_new_page_experience: true, id: PAGE });
      }
      if (edge === 'subscribed_apps') {
        return answered({ data: [{ id: APP, subscribed_fields: ['feed'] }] });
      }
      if (edge === 'photos') return answered({ id: make('photo').id });
      if (edge === 'feed' && write) {
        if (body.message?.length > 63_206) return refusal(100);
        const post = make(
          'post',
          {
            text: body.message ?? '',
            published: body.published !== false,
            url: body.link,
          },
          `${PAGE}_${++number}`,
        );
        return answered({ id: post.id });
      }
      if (edge === 'feed') {
        const posts = listOf((t) => t.kind === 'post').map((t) => ({
          id: t.id,
          message: t.text,
          created_time: stamp(t.at),
          is_published: t.published,
          from: { id: PAGE },
          application: { id: APP },
          ...(t.url === undefined
            ? {}
            : { attachments: { data: [{ url: t.url, unshimmed_url: t.url }] } }),
        }));
        return paged(posts, q);
      }
      if (edge === 'video_reels' && write) {
        if (body.upload_phase === 'start') {
          const video = make('video', { published: false, status: 'ready' });
          return answered({
            video_id: video.id,
            upload_url: `https://rupload.facebook.com/video-upload/${video.id}`,
          });
        }
        const video = things.get(body.video_id) as Thing;
        video.text = body.description ?? '';
        video.published = body.video_state === 'PUBLISHED';
        return answered({ success: true, post_id: `${PAGE}_77${video.id}` });
      }
      if (edge === 'video_reels') {
        const reels = listOf((t) => t.kind === 'video' && t.published).map((t) => ({
          id: t.id,
          description: t.text,
          updated_time: String(Math.floor(t.at / 1000)),
        }));
        return paged(reels, q);
      }
      if (edge === 'content_publishing_limit') {
        return answered({ data: [{ quota_usage: 1, config: { quota_total: 50 } }] });
      }
      if (edge === 'media' && write) {
        const container = make('container', {
          text: body.caption ?? '',
          type: body.media_type,
          status: body.video_url === PICTURE ? 'ERROR' : 'FINISHED',
        });
        return answered({ id: container.id });
      }
      if (edge === 'media') {
        const media = listOf((t) => t.kind === 'media').map((t) => ({
          id: t.id,
          caption: t.text,
          permalink: `https://www.instagram.com/p/${t.id}/`,
          timestamp: stamp(t.at),
        }));
        return paged(media, q);
      }
      if (edge === 'media_publish') {
        const container = things.get(body.creation_id) as Thing;
        if (container.status === 'PUBLISHED') return refusal(100);
        container.status = 'PUBLISHED';
        // Meta's clock goes on while the tool waits.
        return answered({ id: make('media', { text: container.text, at: clock }).id });
      }
    }
    const isReelPost = id.startsWith(`${PAGE}_77`);
    if ((thing === undefined && !isReelPost) || thing?.deleted) return refusal(100, 33);
    if (edge === 'insights' || edge === 'video_insights') {
      // A post has no figures yet; a Reel has.
      if (thing?.kind === 'post') return answered({ data: [] });
      const metrics = (q.get('metric') as string).split(',');
      return answered({
        data: metrics.map((name) => ({
          name,
          period: 'lifetime',
          values: [{ value: 0 }],
          id: `${id}/${edge}/${name}/lifetime`,
        })),
      });
    }
    // What is left asks for a thing that is there.
    if (thing === undefined) return refusal(100, 33);
    if ((edge === 'comments' || edge === 'replies') && write) {
      const text = body.message ?? q.get('message');
      const facebookOne = thing.kind === 'post' || thing.kind === 'comment';
      const isInstagram = thing.kind === 'media' || thing.type === 'ig';
      const commentId =
        facebookOne && !isInstagram ? `${id.split('_').at(-1)}_${++number}` : String(++number);
      const comment = make(
        'comment',
        { text, parent: id, ...(isInstagram ? { type: 'ig' } : {}) },
        commentId,
      );
      return answered({ id: comment.id });
    }
    if (edge === 'comments' || edge === 'replies') {
      const found = listOf((t) => t.kind === 'comment' && t.parent === id).map((t) => commentOf(t));
      return paged(found, q);
    }
    if (write) {
      if ('message' in body) thing.text = body.message;
      if ('description' in body) thing.text = body.description;
      if ('is_published' in body) thing.published = body.is_published;
      if ('is_hidden' in body) thing.hidden = body.is_hidden;
      return answered({ success: true });
    }
    const fields = q.get('fields') ?? '';
    if (thing.kind === 'video') {
      if (fields === 'permalink_url') return answered({ permalink_url: '/reel/1', id });
      if (fields === 'description') return answered({ description: thing.text, id });
      const done = thing.published ? { publish_status: 'published', status: 'complete' } : {};
      return answered({
        id,
        status: {
          video_status: 'ready',
          uploading_phase: { status: 'complete' },
          publishing_phase: thing.published ? done : { status: 'not_started' },
        },
      });
    }
    if (thing.kind === 'container') {
      return answered({
        id,
        status_code: thing.status,
        status: thing.status === 'ERROR' ? '2207026' : '',
      });
    }
    if (thing.kind === 'comment') return answered(commentOf(thing));
    return answered({ id, message: thing.text, is_published: thing.published });
  }

  function commentOf(t: Thing) {
    if (t.type === 'ig') {
      return {
        id: t.id,
        text: t.text,
        timestamp: stamp(t.at),
        username: 'ourpage',
        from: { id: IG },
        media: { id: t.parent },
      };
    }
    const above = things.get(t.parent as string) as Thing;
    return {
      id: t.id,
      message: t.text,
      created_time: stamp(t.at),
      from: { id: PAGE, name: 'Our Page' },
      is_hidden: t.hidden === true,
      object: { id: above.kind === 'post' ? above.id : undefined },
      ...(above.kind === 'comment' ? { parent: { id: above.id } } : {}),
    };
  }

  const left = () =>
    [...things.values()].filter(
      (t) => !t.deleted && ['post', 'photo', 'video', 'media'].includes(t.kind),
    );
  return {
    answer,
    make,
    things,
    sent,
    left,
    now: () => new Date(clock),
    pass: (ms: number) => {
      clock += ms;
    },
  };
}

type Meta = ReturnType<typeof fakeMeta>;
type Override = (r: Request, meta: Meta) => Answered | 'lost' | 'after-lost' | undefined;

async function check({
  args = ['--yes'],
  env = ENV as Record<string, string>,
  override,
  slowPublish = 5,
}: {
  args?: string[];
  env?: Record<string, string>;
  override?: Override;
  slowPublish?: number;
} = {}) {
  const meta = fakeMeta();
  const lines: string[] = [];
  const code = await liveCheck({
    args,
    env,
    now: meta.now,
    sleep: async (ms: number) => meta.pass(ms),
    say: (line: string) => lines.push(line),
    send: async (request: Request) => {
      meta.sent.push(request);
      const instead = override?.(request, meta);
      if (instead === 'lost') throw new Error(`no answer from ${request.url} ${TOKEN}`);
      // Meta is still at work on a publishing of Instagram while the state can be asked.
      if (instead === undefined && pathOf(request) === `/${IG}/media_publish`) {
        const container = meta.things.get(JSON.parse(request.body as string).creation_id) as Thing;
        if (container.status === 'FINISHED') {
          container.status = 'IN_PROGRESS';
          await new Promise((done) => setTimeout(done, slowPublish));
        }
      }
      if (instead === 'after-lost') {
        meta.answer(request);
        throw new Error('lost');
      }
      return instead ?? meta.answer(request);
    },
  });
  const answers = new Map(
    lines.flatMap((line) => {
      const found = /^question ([a-z_0-9]+): (.*)$/.exec(line);
      return found ? [[found[1] as string, found[2] as string] as const] : [];
    }),
  );
  return { code, lines, meta, answers };
}

const pathOf = (r: Request) => new URL(r.url).pathname.replace('/v27.0', '');
const deletes = (meta: Meta) => meta.sent.filter((r) => r.method === 'DELETE').map(pathOf);
const noSecrets = (lines: string[]) => {
  const all = lines.join('\n');
  for (const planted of [TOKEN, SECRET, 'planted', 'signature', 'files.example', 'appsecret']) {
    expect(all).not.toContain(planted);
  }
};

describe('posts live check for Meta', () => {
  it('goes a whole good run, answers every question once and leaves nothing', async () => {
    const { code, lines, meta, answers } = await check();
    expect(lines.filter((l) => /failed|not found|could not|not tried,/.test(l))).toEqual([]);
    expect(code).toBe(0);
    const asked = lines.filter((l) => l.startsWith('question '));
    expect(asked.map((l) => l.split(/[ :]/)[1])).toEqual([...QUESTIONS]);
    for (const line of asked) {
      expect(line).toMatch(/^question \w+: (yes|no|unclear \([a-z0-9_]+\))( \d+(\/\d+)?)?$/);
    }
    const odd = [...answers].filter(([, value]) => !value.startsWith('yes'));
    expect(Object.fromEntries(odd)).toEqual({
      fb_figures_value: 'unclear (empty)',
      fb_remove_refused: 'unclear (not_refused)',
    });
    expect(answers.get('fb_remove_twice')).toBe('yes 100/33');
    expect(answers.get('ig_remove_twice')).toBe('yes 100/33');
    expect(meta.left()).toEqual([]);
    expect(lines.join('\n')).toContain('hide is not called');
    expect(meta.sent.some((r) => r.url.includes('hide='))).toBe(false);
    noSecrets(lines);
    // Every post of the run begins so.
    for (const t of meta.things.values()) {
      if (t.text !== '') expect(t.text.startsWith('Test, please ignore')).toBe(true);
    }
  });

  it('is unclear when a publishing answers before the state of its container', async () => {
    const { answers } = await check({
      slowPublish: 0,
      override: (r, m) => {
        // Answered at once: the wrapper's wait is for a container that is still finished.
        if (pathOf(r) !== `/${IG}/media_publish`) return undefined;
        return m.answer(r);
      },
    });
    expect(answers.get('ig_publish_running')).toBe('unclear (publish_first)');
  });

  it('never calls /me and never writes the webhook fields', async () => {
    const { meta } = await check();
    expect(meta.sent.filter((r) => pathOf(r).startsWith('/me'))).toEqual([]);
    const subscribed = meta.sent.filter((r) => pathOf(r).endsWith('/subscribed_apps'));
    expect(subscribed.map((r) => r.method)).toEqual(['GET']);
  });

  it('sends nothing without --yes, lists what is missing and ends with 0', async () => {
    for (const env of [ENV, {}]) {
      const { code, lines, meta } = await check({ args: [], env });
      expect(code).toBe(0);
      expect(meta.sent).toEqual([]);
      noSecrets(lines);
    }
    const bare = await check({ args: ['--only', 'facebook'], env: {} });
    expect(bare.lines.at(-1)).toContain('POSTS_LIVE_META_PAGE_TOKEN');
    expect(bare.lines.join('\n')).not.toContain('instagram:');
  });

  it('ends with 2 before anything is sent for a missing variable or an unknown argument', async () => {
    const { POSTS_LIVE_META_APP_SECRET: _, ...without } = ENV;
    const missing = await check({ env: without });
    expect(missing.code).toBe(2);
    expect(missing.lines.join('\n')).toContain('POSTS_LIVE_META_APP_SECRET');
    const address = await check({
      env: { ...ENV, POSTS_LIVE_META_VIDEO_URL: 'http://files.example/v.mp4' },
    });
    expect(address.code).toBe(2);
    const noInstagram = await check({
      args: ['--yes', '--only', 'instagram'],
      env: { ...ENV, POSTS_LIVE_META_INSTAGRAM_ID: '' },
    });
    expect(noInstagram.code).toBe(2);
    for (const args of [['--yes', '--Yes'], ['--only'], ['--only', 'x'], ['yes']]) {
      const unknown = await check({ args });
      expect(unknown.code).toBe(2);
      expect(unknown.meta.sent).toEqual([]);
    }
    for (const run of [missing, address, noInstagram]) expect(run.meta.sent).toEqual([]);
    await expect(
      liveCheck({ args: [], env: {}, now: () => new Date(), sleep: async () => {}, say: () => {} }),
    ).rejects.toThrow(TypeError);
  });

  it('leaves Instagram out without its id, and Facebook with --only instagram', async () => {
    const without = await check({ env: { ...ENV, POSTS_LIVE_META_INSTAGRAM_ID: '' } });
    expect(without.code).toBe(0);
    expect(without.lines.join('\n')).toContain('Instagram is left out');
    expect(without.meta.sent.filter((r) => r.url.includes(IG))).toEqual([]);
    expect(without.answers.get('ig_limit_fifty')).toBe('unclear (not_tried)');
    const only = await check({ args: ['--yes', '--only', 'instagram'] });
    expect(only.code).toBe(0);
    expect(only.meta.sent.filter((r) => pathOf(r).startsWith(`/${PAGE}`))).toEqual([]);
    expect(only.answers.get('ig_limit_fifty')).toBe('yes');
    expect(only.meta.left()).toEqual([]);
  });

  it('deletes everything after a failure in the middle', async () => {
    const { code, lines, meta } = await check({
      override: (r) => (pathOf(r) === `/${IG}/media_publish` ? 'lost' : undefined),
    });
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain('no clear answer and not found: instagram');
    expect(meta.left()).toEqual([]);
  });

  it('deletes what was made when it is interrupted', async () => {
    const meta = fakeMeta();
    const lines: string[] = [];
    let stop = false;
    const code = await liveCheck({
      args: ['--yes'],
      env: ENV,
      now: meta.now,
      sleep: async (ms: number) => meta.pass(ms),
      say: (line: string) => lines.push(line),
      interrupted: () => stop,
      send: async (r: Request) => {
        meta.sent.push(r);
        if (pathOf(r).endsWith('/comments')) stop = true;
        return meta.answer(r);
      },
    });
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain('interrupted');
    expect(meta.sent.some((r) => r.url.includes(IG) && r.method === 'POST')).toBe(false);
    expect(deletes(meta).length).toBeGreaterThan(3);
    expect(meta.left()).toEqual([]);
  });

  it('waits for a publishing that is out when it is interrupted, and deletes it', async () => {
    const meta = fakeMeta();
    let stop = false;
    let publishes = 0;
    const code = await liveCheck({
      args: ['--yes', '--only', 'instagram'],
      env: ENV,
      now: meta.now,
      sleep: async (ms: number) => meta.pass(ms),
      say: () => {},
      interrupted: () => stop,
      send: async (r: Request) => {
        meta.sent.push(r);
        if (pathOf(r) === `/${IG}/media_publish`) {
          publishes += 1;
          // The third is the Reel's, with the question for its state beside it.
          if (publishes === 3) {
            stop = true;
            await new Promise((done) => setTimeout(done, 20));
          }
        }
        return meta.answer(r);
      },
    });
    expect(publishes).toBe(3);
    expect(code).toBe(1);
    expect(meta.left()).toEqual([]);
  });

  it('says a second publishing without an answer and without a post, and ends with 1', async () => {
    const done = new Set<string>();
    const { code, lines } = await check({
      override: (r) => {
        if (pathOf(r) !== `/${IG}/media_publish`) return undefined;
        const { creation_id: id } = JSON.parse(r.body as string);
        if (done.has(id)) return 'lost';
        done.add(id);
        return undefined;
      },
    });
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain('not found: instagram publish-twice');
  });

  it('says what a refused delete leaves, with its id, and ends with 1', async () => {
    let refused = '';
    const { code, lines, answers, meta } = await check({
      override: (r) => {
        if (r.method !== 'DELETE') return undefined;
        refused ||= pathOf(r).slice(1);
        return pathOf(r) === `/${refused}` ? refusal(200) : undefined;
      },
    });
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain(`could not delete: facebook post ${refused}`);
    expect(meta.left().map((t) => t.id)).toEqual([refused]);
    expect(answers.get('fb_remove_ours')).toBe('no');
    expect(answers.get('fb_remove_refused')).toBe('yes 200');
    noSecrets(lines);
  });

  it('finds by a look what a lost answer left, and deletes it', async () => {
    let dropped = false;
    const { code, lines, meta } = await check({
      override: (r) => {
        if (dropped || pathOf(r) !== `/${PAGE}/feed` || r.method !== 'POST') return undefined;
        dropped = true;
        return 'after-lost';
      },
    });
    expect(dropped).toBe(true);
    expect(lines.filter((l) => l.includes('not found'))).toEqual([]);
    expect(code).toBe(0);
    expect(meta.left()).toEqual([]);
  });

  it('finds a second Reel and a second Instagram post that no answer named, and leaves others', async () => {
    let reel: Thing | undefined;
    let media: Thing | undefined;
    let strangers: Thing[] = [];
    let finishes = 0;
    let publishes = new Set<string>();
    const { code, answers, meta, lines } = await check({
      override: (r, m) => {
        const body = r.body === undefined ? {} : JSON.parse(r.body);
        if (body.upload_phase === 'finish') {
          finishes += 1;
          const first = m.things.get(body.video_id) as Thing;
          if (first.published && reel === undefined) {
            reel = m.make('video', { text: first.text });
            strangers = [
              m.make('video', { text: 'Somebody else' }),
              m.make('media', { text: 'Somebody else' }),
            ];
          }
        }
        if (pathOf(r) === `/${IG}/media_publish`) {
          if (publishes.has(body.creation_id)) {
            const container = m.things.get(body.creation_id) as Thing;
            media = m.make('media', { text: container.text });
            return 'lost';
          }
          publishes = publishes.add(body.creation_id);
        }
        return undefined;
      },
    });
    expect(finishes).toBeGreaterThan(1);
    expect(reel?.deleted).toBe(true);
    expect(media?.deleted).toBe(true);
    expect(answers.get('fb_reel_twice')).toBe('no');
    expect(answers.get('ig_publish_twice')).toBe('unclear (lost)');
    expect(meta.left().map((t) => t.id)).toEqual(strangers.map((t) => t.id));
    for (const stranger of strangers) {
      expect(lines.join('\n')).toContain(`left alone: ${stranger.id}`);
      expect(deletes(meta)).not.toContain(`/${stranger.id}`);
    }
    expect(code).toBe(0);
  });

  it('says a list that cannot be read and ends with 1', async () => {
    const { code, lines, meta } = await check({
      override: (r) =>
        r.method === 'GET' && pathOf(r) === `/${PAGE}/video_reels` ? refusal(200) : undefined,
    });
    expect(code).toBe(1);
    expect(lines.join('\n')).toContain('the list of reels cannot be read');
    expect(meta.left()).toEqual([]);
  });

  it('goes on when a builder refuses the id of the first comment', async () => {
    let n = 0;
    const { answers, meta, lines } = await check({
      override: (r, m) => {
        if (r.method !== 'POST' || !/^\/3001_\d+\/comments$/.test(pathOf(r))) return undefined;
        n += 1;
        const post = pathOf(r).split('/')[1] as string;
        const id = String(880_000 + n);
        m.make('comment', { text: JSON.parse(r.body as string).message, parent: post }, id);
        return answered({ id });
      },
    });
    expect(answers.get('fb_comment_hidden')).toBe('unclear (not_tried)');
    expect(answers.get('fb_comment_post')).toBe('no');
    expect(answers.get('ig_limit_fifty')).toBe('yes');
    expect(lines.join('\n')).toContain('step hiding: not tried');
    expect(meta.left()).toEqual([]);
  });

  it('answers a video that stays in processing with no', async () => {
    const { answers } = await check({
      override: (r, m) => {
        const thing = m.things.get(pathOf(r).slice(1));
        if (r.method !== 'GET' || thing?.kind !== 'video' || thing.published) return undefined;
        return answered({
          id: thing.id,
          status: {
            video_status: 'processing',
            uploading_phase: { status: 'complete' },
            publishing_phase: { status: 'not_started' },
          },
        });
      },
    });
    expect(answers.get('fb_reel_ready')).toBe('no');
  });

  const facebookOnly = ['--yes', '--only', 'facebook'];
  const instagramOnly = ['--yes', '--only', 'instagram'];
  const bodyOf = (r: Request) => (r.body === undefined ? {} : JSON.parse(r.body));
  const isSecondFinish = (r: Request, m: Meta) =>
    bodyOf(r).upload_phase === 'finish' && m.things.get(bodyOf(r).video_id)?.published === true;
  type Listed = Record<string, unknown>;
  /** The list of an edge as the stand-in gives it, changed on its way. */
  const listed = (r: Request, m: Meta, edge: string, change: (data: Listed[]) => Listed[]) => {
    if (r.method !== 'GET' || !pathOf(r).endsWith(`/${edge}`)) return undefined;
    const json = JSON.parse(new TextDecoder().decode(m.answer(r).body));
    return answered({ ...json, data: change(json.data) });
  };

  it('waits for a second Reel that comes minutes after its finish was taken', async () => {
    let since = 0;
    let late: Thing | undefined;
    const { code, answers, meta } = await check({
      args: facebookOnly,
      override: (r, m) => {
        if (isSecondFinish(r, m)) since = m.now().getTime();
        if (since > 0 && late === undefined && m.now().getTime() - since > 3 * 60_000) {
          const reel = [...m.things.values()].find((t) => t.text.includes('-reel.')) as Thing;
          late = m.make('video', { text: reel.text });
        }
        return undefined;
      },
    });
    expect(late?.deleted).toBe(true);
    expect(answers.get('fb_reel_twice')).toBe('no');
    expect(code).toBe(0);
    expect(meta.left()).toEqual([]);
  });

  it('takes another post_id of a second finish for a second Reel', async () => {
    let finishes = 0;
    const { answers, code, lines } = await check({
      args: facebookOnly,
      override: (r, m) => {
        if (!isSecondFinish(r, m)) return undefined;
        finishes += 1;
        return answered({ success: true, post_id: `${PAGE}_778899` });
      },
    });
    expect(finishes).toBe(1);
    expect(answers.get('fb_reel_twice')).toBe('no');
    expect(lines.join('\n')).toContain('not found: facebook reel-twice');
    expect(code).toBe(1);
  });

  it('takes no list for a proof that does not show the first Reel', async () => {
    const { code, answers, lines, meta } = await check({
      args: facebookOnly,
      override: (r, m) => listed(r, m, 'video_reels', () => []),
    });
    expect(answers.get('fb_reel_twice')).toBe('unclear (not_listed)');
    expect(lines.join('\n')).toContain('no clear answer and not found: facebook reel-twice');
    expect(code).toBe(1);
    expect(meta.left()).toEqual([]);
  });

  it('reads a list on behind an empty page', async () => {
    let second: Thing | undefined;
    const { code, answers } = await check({
      args: facebookOnly,
      override: (r, m) => {
        if (isSecondFinish(r, m) && second === undefined) {
          second = m.make('video', { text: bodyOf(r).description });
        }
        if (r.method !== 'GET' || !pathOf(r).endsWith('/video_reels')) return undefined;
        if (new URL(r.url).searchParams.has('after')) return undefined;
        return answered({
          data: [],
          paging: { next: 'https://x.example', cursors: { after: '0' } },
        });
      },
    });
    expect(second?.deleted).toBe(true);
    expect(answers.get('fb_reel_twice')).toBe('no');
    expect(code).toBe(0);
  });

  it('says a second publishing that succeeds without an id', async () => {
    const { code, answers, lines } = await check({
      args: instagramOnly,
      override: (r, m) =>
        m.things.get(bodyOf(r).creation_id)?.status === 'PUBLISHED' ? answered({}) : undefined,
    });
    expect(answers.get('ig_publish_twice')).toBe('no');
    expect(lines.join('\n')).toContain('not found: instagram publish-twice');
    expect(code).toBe(1);
  });

  it('says an entry without a usable id and a new one without a text', async () => {
    const extra: [Listed, string][] = [
      [{ description: 'x', updated_time: '1' }, 'an entry without a usable id'],
      [{ id: '4711' }, 'a new entry without a text is left alone, check by hand: 4711'],
    ];
    for (const [entry, words] of extra) {
      const { code, lines, meta } = await check({
        args: facebookOnly,
        override: (r, m) =>
          m.sent.some((one) => one.method === 'POST')
            ? listed(r, m, 'video_reels', (data) => [...data, entry])
            : undefined,
      });
      expect(lines.filter((l) => l.includes(words))).toHaveLength(1);
      expect(deletes(meta)).not.toContain('/4711');
      expect(code).toBe(1);
    }
  });

  it('names each id as it is made, and what another run left, whatever its age', async () => {
    const old = {
      id: `${PAGE}_12`,
      message: 'Test, please ignore. tpo10-aaaaaaaaaa-words.',
      created_time: '2020-01-01T00:00:00+0000',
    };
    const { code, lines, meta } = await check({
      args: facebookOnly,
      override: (r, m) => listed(r, m, 'feed', (data) => [...data, old]),
    });
    expect(lines.filter((l) => l.endsWith(`delete it by hand: ${old.id}`))).toHaveLength(1);
    expect(meta.sent.some((r) => pathOf(r).startsWith(`/${old.id}`))).toBe(false);
    expect(code).toBe(1);
    const things = [...meta.things.values()];
    expect(things.length).toBeGreaterThan(10);
    const named = lines
      .filter((l) => l.startsWith('live-meta: made: '))
      .map((l) => l.split(' ')[4]);
    expect(named.sort()).toEqual(things.map((t) => t.id).sort());
  });

  it('remembers a lost second publishing when it is interrupted in the wait behind it', async () => {
    for (const [args, name] of [
      [facebookOnly, 'facebook reel-twice'],
      [instagramOnly, 'instagram publish-twice'],
    ] as const) {
      const meta = fakeMeta();
      const lines: string[] = [];
      let stop = false;
      const code = await liveCheck({
        args: [...args],
        env: ENV,
        now: meta.now,
        sleep: async (ms: number) => meta.pass(ms),
        say: (text: string) => lines.push(text),
        interrupted: () => stop,
        send: async (r: Request) => {
          const isAgain =
            (isSecondFinish(r, meta) && bodyOf(r).description.includes('-reel.')) ||
            meta.things.get(bodyOf(r).creation_id)?.status === 'PUBLISHED';
          if (!isAgain) return meta.answer(r);
          stop = true;
          throw new Error('lost');
        },
      });
      expect(code).toBe(1);
      expect(lines.join('\n')).toContain(`no clear answer and not found: ${name}`);
      expect(meta.left()).toEqual([]);
    }
  });

  it('never touches a copy of our text that another app or Page wrote', async () => {
    for (const sign of [
      { application: { id: '777' }, from: { id: PAGE } },
      { from: { id: '7007' } },
    ]) {
      for (const isLost of [false, true]) {
        let words = '';
        const { code, lines, meta } = await check({
          args: facebookOnly,
          override: (r, m) => {
            if (bodyOf(r).message?.endsWith('-words.')) {
              words = bodyOf(r).message;
              if (isLost) return 'lost';
            }
            if (words === '') return undefined;
            const copy = { ...sign, id: '7007_4712', message: words };
            return listed(r, m, 'feed', (data) => [copy, ...data]);
          },
        });
        expect(meta.sent.filter((r) => pathOf(r).startsWith('/7007_4712'))).toEqual([]);
        expect(lines.join('\n')).toMatch(/not proven ours and left alone: 7007_4712/);
        expect(code).toBe(1);
        expect(meta.left()).toEqual([]);
      }
    }
  });

  it('leaves two entries alone when only one of them can be ours', async () => {
    const copies: Thing[] = [];
    const { code, lines } = await check({
      args: facebookOnly,
      override: (r, m) => {
        if (isSecondFinish(r, m) && copies.length === 0) {
          const text = bodyOf(r).description;
          copies.push(m.make('video', { text }), m.make('video', { text }));
        }
        return undefined;
      },
    });
    expect(copies.map((t) => t.deleted)).toEqual([false, false]);
    for (const { id } of copies) expect(lines.join('\n')).toContain(`left alone: ${id}`);
    expect(code).toBe(1);
  });

  it('leaves a second entry alone when Meta refused the second publishing', async () => {
    let copy: Thing | undefined;
    const { code, answers, lines } = await check({
      args: facebookOnly,
      override: (r, m) => {
        if (!isSecondFinish(r, m)) return undefined;
        copy = m.make('video', { text: bodyOf(r).description });
        return refusal(100);
      },
    });
    expect(copy?.deleted).toBe(false);
    expect(lines.join('\n')).toContain(`left alone: ${copy?.id}`);
    expect(answers.get('fb_reel_twice')).toBe('yes');
    expect(code).toBe(1);
  });

  it('neither changes nor deletes what an answer named and is not ours', async () => {
    const strangers = new Map<string, Thing>();
    const { code, lines, meta } = await check({
      override: (r, m) => {
        const photo = strangers.get('photo');
        // A picture shows by its name alone that it is not ours.
        if (photo && r.method === 'GET' && pathOf(r) === `/${photo.id}`) {
          return answered({ id: photo.id, name: 'Somebody else' });
        }
        const isPost = r.method === 'POST' && pathOf(r) === `/${PAGE}/feed`;
        const isMedia = pathOf(r) === `/${IG}/media_publish`;
        if (!isPost && !isMedia && !(pathOf(r) === `/${PAGE}/photos` && bodyOf(r).is_ai_generated))
          return undefined;
        const kind = isPost ? 'post' : isMedia ? 'media' : 'photo';
        const name = isPost ? (/-([a-z]+)\./.exec(bodyOf(r).message)?.[1] ?? '') : kind;
        if (strangers.has(name) || name === 'over') return undefined;
        const id = isPost ? `${PAGE}_${600 + strangers.size}` : undefined;
        const text = kind === 'photo' ? '' : 'Somebody else';
        const stranger = m.make(kind, { text }, id);
        strangers.set(name, stranger);
        if (kind !== 'photo') m.answer(r);
        return answered({ id: stranger.id });
      },
    });
    expect([...strangers.keys()]).toEqual(
      expect.arrayContaining(['words', 'pictures', 'photo', 'second', 'media']),
    );
    const ids = [...strangers.values()].map((t) => t.id);
    const changed = meta.sent.filter((r) => r.method !== 'GET').map((r) => pathOf(r).split('/')[1]);
    expect(changed.filter((id) => ids.includes(id as string))).toEqual([]);
    for (const id of ids) expect(lines.join('\n')).toContain(`left alone: ${id}`);
    // What the answers did not name was found by its text.
    const left = meta.left().map((t) => t.id);
    expect(left.sort()).toEqual([...ids].sort());
    expect(code).toBe(1);
  });

  it('counts an id that is known already as lost, and never as the other id of a Reel', async () => {
    const { code, answers, meta } = await check({
      args: facebookOnly,
      override: (r, m) => {
        const named = (tag: string) =>
          [...m.things.values()].find((t) => t.text.includes(`-${tag}.`))?.id;
        const isSecond = bodyOf(r).message?.includes('-second.');
        if (!isSecond && bodyOf(r).video_state !== 'PUBLISHED') return undefined;
        m.answer(r);
        return isSecond
          ? answered({ id: named('longest') })
          : answered({ success: true, post_id: named('mention') });
      },
    });
    expect(answers.get('fb_second_step')).toBe('unclear (not_tried)');
    expect(answers.get('fb_reel_as_post')).toBe('unclear (not_tried)');
    expect(meta.sent.some((r) => r.body?.includes('is_published'))).toBe(false);
    expect(meta.left()).toEqual([]);
    expect(code).toBe(1);
  });

  it('leaves a post alone whose text cannot be read, and says it', async () => {
    const { code, lines, meta } = await check({
      args: facebookOnly,
      override: (r, m) => {
        const thing = m.things.get(pathOf(r).slice(1));
        const isUnread = r.method === 'GET' && thing?.text.includes('-longest.');
        if (isUnread) return answered({ id: thing?.id });
        return listed(r, m, 'feed', (data) =>
          data.filter((e) => !String(e.message).includes('-longest.')),
        );
      },
    });
    const [left, ...more] = meta.left();
    expect(more).toEqual([]);
    expect(left?.text).toContain('-longest.');
    expect(lines.join('\n')).toContain(
      `could not delete, not proven ours: facebook post ${left?.id}`,
    );
    expect(code).toBe(1);
  });

  it('answers and hides no comment that does not hold our text', async () => {
    const { meta, answers } = await check({
      override: (r, m) => {
        if (r.method !== 'POST' || !pathOf(r).endsWith('/comments')) return undefined;
        const [, parent = ''] = pathOf(r).split('/');
        const isInstagram = m.things.get(parent)?.kind === 'media';
        const number = String(500_000 + m.things.size);
        const more = { text: 'Somebody else', parent, ...(isInstagram ? { type: 'ig' } : {}) };
        return answered({ id: m.make('comment', more, isInstagram ? number : `1_${number}`).id });
      },
    });
    const comments = [...meta.things.values()].filter((t) => t.kind === 'comment').map((t) => t.id);
    expect(comments).toHaveLength(4);
    const changed = meta.sent.filter((r) => r.method !== 'GET').map((r) => pathOf(r).split('/')[1]);
    expect(changed.filter((id) => comments.includes(id as string))).toEqual([]);
    expect(answers.get('fb_comment_hidden')).toBe('unclear (not_tried)');
  });

  it('says that an upload without a clear answer may have left something', async () => {
    const uploads: [string, (r: Request) => boolean][] = [
      ['photo', (r) => bodyOf(r).is_ai_generated === true && pathOf(r).endsWith('/photos')],
      ['photo', (r) => bodyOf(r).alt_text_custom !== undefined],
      ['video', (r) => bodyOf(r).upload_phase === 'start'],
    ];
    for (const [kind, isIt] of uploads) {
      const { code, lines } = await check({
        args: facebookOnly,
        override: (r) => (isIt(r) ? 'after-lost' : undefined),
      });
      expect(lines.join('\n')).toContain(`an unpublished ${kind} of ours may remain`);
      expect(code).toBe(1);
    }
  });

  it('proves whose a thing is by reads that the guard of the wires knows', async () => {
    const { meta } = await check();
    let proofs = 0;
    for (const r of meta.sent as (Request & { account?: string })[]) {
      const wire = r.account === IG || r.url.includes(IG) ? instagram : facebook;
      const account = wire.accountOf(r as never);
      expect([null, PAGE, IG]).toContain(account);
      if (!/\/[\d_]+\?appsecret_proof=[^&]*$/.test(r.url) || r.method !== 'GET') continue;
      expect(account).toBe(wire === instagram ? IG : PAGE);
      proofs += 1;
    }
    expect(proofs).toBeGreaterThan(8);
  });

  it('looks again after the deletions and deletes what came late', async () => {
    let hidden: Thing | undefined;
    const { code, meta, lines } = await check({
      args: facebookOnly,
      override: (r, m) => {
        if (r.method === 'DELETE' && hidden !== undefined && !deletes(m).includes(`/${PAGE}_55`))
          hidden.deleted = false;
        if (!bodyOf(r).message?.includes('-ai.')) return undefined;
        hidden = m.make('post', { text: bodyOf(r).message, deleted: true }, `${PAGE}_55`);
        return 'lost';
      },
    });
    expect(deletes(meta)).toContain(`/${PAGE}_55`);
    expect(lines.join('\n')).not.toContain('not found: facebook ai');
    expect(meta.left()).toEqual([]);
    expect(code).toBe(0);
  });

  it('says what is still listed although its delete was answered with success', async () => {
    let stays = '';
    const { code, lines } = await check({
      args: facebookOnly,
      override: (r, m) => {
        const thing = m.things.get(pathOf(r).slice(1));
        if (r.method !== 'DELETE' || thing?.kind !== 'video') return undefined;
        stays ||= thing.id;
        return stays === thing.id ? answered({ success: true }) : undefined;
      },
    });
    expect(lines.filter((l) => l.includes('still listed'))).toEqual([
      `live-meta: facebook: still listed a minute after it was deleted, check by hand: ${stays}`,
    ]);
    expect(code).toBe(1);
  });

  it('takes the deletions into account for the token of the Page', async () => {
    const refusing = (code: number, subcode?: number) => (r: Request, m: Meta) =>
      r.method === 'DELETE' && m.things.get(pathOf(r).slice(1))?.kind === 'media'
        ? refusal(code, subcode)
        : undefined;
    const noRight = await check({ override: refusing(200) });
    expect(noRight.answers.get('ig_page_token')).toBe('no');
    // Meta says "not found", and the post can still be read: it is there.
    const unknown = await check({ override: refusing(100, 33) });
    expect(unknown.answers.get('ig_page_token')).toBe('unclear (not_deleted)');
    expect([noRight.code, unknown.code]).toEqual([1, 1]);
  });

  it('draws no answer from a delete whose first answer was lost, and sees that it is gone', async () => {
    let first = '';
    const { code, answers, meta } = await check({
      args: facebookOnly,
      override: (r) => {
        if (r.method !== 'DELETE' || first !== '') return undefined;
        first = pathOf(r);
        return 'after-lost';
      },
    });
    expect(answers.get('fb_remove_ours')).toBe('unclear (lost)');
    expect(answers.get('fb_remove_refused')).toBe('unclear (lost)');
    expect(code).toBe(0);
    expect(meta.left()).toEqual([]);
  });

  it('draws nothing from a limit in answer to a second delete, and tells its number', async () => {
    const { answers } = await check({
      override: (r, m) =>
        r.method === 'DELETE' && m.things.get(pathOf(r).slice(1))?.deleted ? refusal(4) : undefined,
    });
    expect(answers.get('fb_remove_twice')).toBe('unclear (rate) 4');
    expect(answers.get('ig_remove_twice')).toBe('unclear (rate) 4');
  });

  it('is unclear about what stands in an answer that was refused', async () => {
    const { answers } = await check({
      override: (r, m) => {
        const path = pathOf(r);
        if (r.method === 'POST') {
          const isIt = bodyOf(r).upload_phase === 'finish' || bodyOf(r).video_url === PICTURE;
          return isIt ? refusal(200) : undefined;
        }
        // The first comment is read, for without it nothing is answered.
        const thing = m.things.get(path.slice(1));
        const isAnswer = thing?.kind === 'comment' && /-(ig)?answer/.test(thing.text);
        const fields = new URL(r.url).searchParams.get('fields') ?? '';
        const hasReply = m.sent.some((one) => one.body?.includes('-answer2.'));
        // The limit is asked again before each publishing.
        const isLimit = path.endsWith('content_publishing_limit') && !m.sent.some(isContainer);
        const isList = path.endsWith('/replies') || isLimit;
        const isFeed = path.endsWith('/feed') && fields.includes('unshimmed_url') && hasFeed(m);
        return (isAnswer && (hasReply || thing.type === 'ig')) || isList || isFeed
          ? refusal(200)
          : undefined;
      },
    });
    for (const key of [
      'fb_reel_post_id',
      'fb_feed_unpublished',
      'fb_feed_newest_first',
      'fb_comment_answer',
      'fb_comment_own',
      'fb_answer_second',
      'fb_answer_mention',
      'ig_limit_fifty',
      'ig_replies_newest_first',
      'ig_comment_own',
      'ig_status_error',
    ]) {
      expect([key, answers.get(key)]).toEqual([key, 'unclear (no_right)']);
    }
    expect(answers.get('fb_feed_fields')).toBe('no');
    expect(answers.get('ig_replies_fields')).toBe('no');
  });
  const isContainer = (r: Request) => r.method === 'POST' && pathOf(r) === `/${IG}/media`;
  const hasFeed = (m: Meta) => m.sent.some((one) => one.body?.includes('-second.'));

  it('needs an entry for each metric before it says yes', async () => {
    const { answers } = await check({
      args: facebookOnly,
      override: (r) => {
        if (!pathOf(r).endsWith('/insights')) return undefined;
        const id = pathOf(r).split('/')[1];
        const name = new URL(r.url).searchParams.get('metric');
        if (name === 'post_clicks') return answered({ data: [] });
        return answered({ data: [{ name, values: [{ value: 3 }], id: `${id}/insights/${name}` }] });
      },
    });
    expect(answers.get('fb_figures_value')).toBe('unclear (empty)');
    expect(answers.get('fb_reel_as_post')).toBe('unclear (empty)');
  });

  it('says an answer that the wire cannot read', async () => {
    const { lines, meta } = await check({
      args: facebookOnly,
      override: (r) => (pathOf(r).endsWith('/video_insights') ? answered({}) : undefined),
    });
    expect(lines.join('\n')).toContain('the wire reads no figures of a Reel (unknown)');
    expect(meta.left()).toEqual([]);
  });

  it('acts on no post of ours that an answer to another request named', async () => {
    const { code, answers, meta } = await check({
      args: facebookOnly,
      override: (r, m) => {
        const longest = [...m.things.values()].find((t) => t.text.includes('-longest.'))?.id;
        if (bodyOf(r).message?.includes('-longest.')) {
          m.answer(r);
          return answered({});
        }
        if (!bodyOf(r).message?.includes('-second.')) return undefined;
        m.answer(r);
        return answered({ id: longest });
      },
    });
    expect(answers.get('fb_second_step')).toBe('unclear (not_tried)');
    expect(meta.sent.some((r) => r.body?.includes('is_published'))).toBe(false);
    expect(meta.left()).toEqual([]);
    expect(code).toBe(1);
  });

  it('takes a post only by the whole text it was given', async () => {
    let words = '';
    const { code, lines, meta } = await check({
      args: facebookOnly,
      override: (r, m) => {
        if (bodyOf(r).message?.endsWith('-words.')) {
          words = bodyOf(r).message;
          return 'lost';
        }
        const near = { id: '3001_4713', message: `${words} More.`, application: { id: APP } };
        return words === '' ? undefined : listed(r, m, 'feed', (data) => [near, ...data]);
      },
    });
    expect(deletes(meta)).not.toContain('/3001_4713');
    expect(lines.join('\n')).toContain('left alone: 3001_4713');
    expect(code).toBe(1);
  });

  it('leaves a picture alone that is older than the run', async () => {
    let id = '';
    const { code, meta } = await check({
      args: facebookOnly,
      override: (r, m) => {
        if (bodyOf(r).is_ai_generated && pathOf(r).endsWith('/photos')) {
          id = m.make('photo').id;
          return answered({ id });
        }
        return r.method === 'GET' && pathOf(r) === `/${id}`
          ? answered({ id, created_time: '2026-12-01T08:00:00+0000' })
          : undefined;
      },
    });
    expect(meta.left().map((t) => t.id)).toEqual([id]);
    expect(deletes(meta)).not.toContain(`/${id}`);
    expect(code).toBe(1);
  });

  it('leaves a second Instagram post alone when Meta refused the second publishing', async () => {
    let copy: Thing | undefined;
    const { code, answers } = await check({
      args: instagramOnly,
      override: (r, m) => {
        const container = m.things.get(bodyOf(r).creation_id);
        if (container?.status !== 'PUBLISHED') return undefined;
        copy = m.make('media', { text: container.text });
        return refusal(100);
      },
    });
    expect(copy?.deleted).toBe(false);
    expect(answers.get('ig_publish_twice')).toBe('yes');
    expect(code).toBe(1);
  });

  it('neither finishes nor deletes a video that is public before its finish', async () => {
    for (const isUploaded of [true, false]) {
      let asked = 0;
      let id = '';
      const { code, meta, lines } = await check({
        args: facebookOnly,
        override: (r, m) => {
          if (r.url.includes('rupload') && !isUploaded) return refusal(200);
          const thing = m.things.get(pathOf(r).slice(1));
          if (r.method !== 'GET' || thing?.kind !== 'video') return undefined;
          id ||= thing.id;
          if (thing.id !== id) return undefined;
          if (!new URL(r.url).searchParams.get('fields')?.includes('status')) {
            return answered({ id });
          }
          asked += 1;
          if (isUploaded && asked === 1) return undefined;
          return answered({
            id,
            status: { video_status: 'ready', publishing_phase: { publish_status: 'published' } },
          });
        },
      });
      expect(meta.sent.some((r) => bodyOf(r).video_id === id)).toBe(false);
      expect(deletes(meta)).not.toContain(`/${id}`);
      expect(lines.join('\n')).toContain(`not proven ours: facebook video ${id}`);
      expect(code).toBe(1);
    }
  });

  it('says a list that it could not read to its end', async () => {
    const { code, lines } = await check({
      args: facebookOnly,
      override: (r) => {
        if (r.method !== 'GET' || !pathOf(r).endsWith('/video_reels')) return undefined;
        const from = Number(new URL(r.url).searchParams.get('after') ?? 0);
        return answered({
          data: [{ id: String(70_000 + from), description: 'x', updated_time: '1' }],
          paging: { next: 'https://x.example', cursors: { after: String(from + 1) } },
        });
      },
    });
    // Known from before the run and newest first: nothing of ours can stand behind it.
    expect(lines.join('\n')).not.toContain('goes on beyond');
    expect(code).toBe(1);
    const unsorted = await check({
      args: facebookOnly,
      override: (r) => {
        if (r.method !== 'GET' || !pathOf(r).endsWith('/video_reels')) return undefined;
        const from = Number(new URL(r.url).searchParams.get('after') ?? 0);
        return answered({
          data: [{ id: String(70_000 + from), description: 'x', updated_time: String(from + 1) }],
          paging: { next: 'https://x.example', cursors: { after: String(from + 1) } },
        });
      },
    });
    expect(unsorted.lines.join('\n')).toContain('the list of reels goes on beyond what was read');
    expect(unsorted.code).toBe(1);
  });

  it('prints no token, secret, proof or signed address after failures', async () => {
    for (const fail of [() => 'lost' as const, () => refusal(190)]) {
      const { lines } = await check({
        override: (r) => (r.method === 'POST' ? fail() : undefined),
      });
      noSecrets(lines);
    }
  });
});

describe("the tool's own send", () => {
  const env = ENV;
  const proof = createHmac('sha256', SECRET).update(TOKEN).digest('hex');
  const fetchOf = (status = 200, headers: Record<string, string> = {}) =>
    vi.fn(async () => new Response('{"id":"1"}', { status, headers }));
  const graph = {
    method: 'POST',
    url: 'https://graph.facebook.com/v27.0/3001/feed?appsecret_proof={{secret:appSecretProof}}',
    headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
    body: '{"message":"{{secret:oauthAccessToken}}"}',
  };

  it('fills address and headers of a Graph request and never a body', async () => {
    const fetch = fetchOf();
    const answer = await send(graph, { env, fetch });
    expect(answer.status).toBe(200);
    expect(new TextDecoder().decode(answer.body)).toBe('{"id":"1"}');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://graph.facebook.com/v27.0/3001/feed?appsecret_proof=${proof}`);
    expect(init.headers).toEqual({ authorization: `Bearer ${TOKEN}` });
    expect(init.body).toBe(graph.body);
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends an upload to its host with the token and no proof', async () => {
    const fetch = fetchOf();
    await send(
      {
        method: 'POST',
        url: 'https://rupload.facebook.com/video-upload/8001',
        headers: { authorization: 'OAuth {{secret:oauthAccessToken}}', file_url: VIDEO },
        uploadOf: 'reel',
      },
      { env, fetch },
    );
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://rupload.facebook.com/video-upload/8001');
    expect(init.headers).toEqual({ authorization: `OAuth ${TOKEN}`, file_url: VIDEO });
  });

  it('refuses a foreign host and does not follow a redirect', async () => {
    const fetch = fetchOf();
    for (const request of [
      { ...graph, url: 'https://graph.facebook.com.evil.example/v27.0/1' },
      { ...graph, url: 'http://graph.facebook.com/v27.0/1' },
      { ...graph, url: 'https://rupload.facebook.com/video-upload/1' },
      { ...graph, uploadOf: 'reel' },
      { ...graph, url: 'https://x@graph.facebook.com/v27.0/1' },
    ]) {
      await expect(send(request, { env, fetch })).rejects.toThrow(/^send: /);
    }
    expect(fetch).not.toHaveBeenCalled();
    const moved = fetchOf(302, { location: 'https://evil.example/' });
    expect((await send(graph, { env, fetch: moved })).status).toBe(302);
    expect(moved).toHaveBeenCalledTimes(1);
  });

  it('keeps the words of a failed fetch to itself', async () => {
    const fetch = vi.fn(async () => {
      throw new Error(`cannot reach ${TOKEN}`);
    });
    await expect(send(graph, { env, fetch })).rejects.toThrow(/^send: no answer$/);
  });
});
