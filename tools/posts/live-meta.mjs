// The live check of the wire for Meta (`@erp/posts-wire-meta`) against a Page of our own and the Instagram
// account joined to it. It goes the whole wire but for `accounts` and `granted`, and answers each question
// marked `(live tool)` under "For the live check" of docs/research/posting-meta.md, one line each:
// `question <key>: yes | no | unclear (<code of ours>)`.
//
//   node tools/posts/live-meta.mjs                 lists what it would do and what is missing; sends nothing
//   node tools/posts/live-meta.mjs --yes           runs it
//   node tools/posts/live-meta.mjs --only facebook|instagram
//
// The 18 questions marked `(by hand)` in that section are not asked here: they need a person's token, the app
// dashboard, a second person, a look at the Page, a day of waiting, or would change what another part of the
// app needs. They stand there with the careful value that holds until then.
//
// Before a run these must be true:
// - Meta has approved our app (App Review, and the features the research page names);
// - a Page of our own, and an Instagram professional account of our own joined to it;
// - the picture (JPEG) and the video (MP4, 9:16, 3 to 90 s) on a host that lets
//   `facebookexternalhit/1.1` fetch them (no `robots.txt` that keeps it out).
//
// Variables (of this tool, not of the app):
//   POSTS_LIVE_META_PAGE_ID, POSTS_LIVE_META_PAGE_TOKEN, POSTS_LIVE_META_APP_ID,
//   POSTS_LIVE_META_APP_SECRET, POSTS_LIVE_META_PICTURE_URL, POSTS_LIVE_META_VIDEO_URL,
//   POSTS_LIVE_META_INSTAGRAM_ID (without it Instagram is left out)
//
// Everything it posts begins with `Test, please ignore` and carries a code of the run. What it made is
// deleted at the end, also after an error or Ctrl-C; what could not be deleted is printed with its id and the
// exit code is 1. Only ids, codes of ours and Meta's two error numbers are printed: no token, secret, proof,
// signed address or text of Meta.
import { createHmac, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { NO_ACCOUNT_FACTS, NOTHING_PREPARED } from '../../packages/posts/src/index.ts';
import { FIELDS } from '../../packages/posts-wire-meta/src/account-of.ts';
import { API_VERSION, HOST } from '../../packages/posts-wire-meta/src/constants.ts';
import { facebook, instagram } from '../../packages/posts-wire-meta/src/index.ts';
import { readJson } from '../../packages/posts-wire-meta/src/json.ts';
import { at, idOf, objectIdOf, pageOf } from '../../packages/posts-wire-meta/src/read.ts';

export const QUESTIONS = Object.freeze([
  'fb_text_longest',
  'fb_text_over',
  'fb_mention_signs',
  'fb_second_step',
  'fb_feed_unpublished',
  'fb_feed_fields',
  'fb_feed_newest_first',
  'fb_post_id_page',
  'fb_photo_ai',
  'fb_post_ai',
  'fb_edit_ai',
  'fb_remove_ours',
  'fb_remove_refused',
  'fb_remove_twice',
  'fb_upload_address',
  'fb_reel_ready',
  'fb_reel_draft',
  'fb_reel_twice',
  'fb_reel_public',
  'fb_reel_post_id',
  'fb_reel_address',
  'fb_reel_edit',
  'fb_reel_remove',
  'ig_page_token',
  'ig_limit_fifty',
  'ig_ready_not_published',
  'ig_status_error',
  'ig_publish_running',
  'ig_publish_twice',
  'ig_media_fields',
  'ig_media_newest_first',
  'ig_media_time',
  'ig_remove_twice',
  'fb_comments_fields',
  'fb_comments_order',
  'fb_comment_one',
  'fb_comment_post',
  'fb_comment_hidden',
  'fb_comment_object',
  'fb_comment_answer',
  'fb_comment_own',
  'fb_answer_second',
  'fb_answer_mention',
  'ig_comments_fields',
  'ig_replies_fields',
  'ig_replies_newest_first',
  'ig_comment_own',
  'fb_fields_own',
  'fb_page_one',
  'fb_figures_value',
  'fb_figures_empty',
  'fb_reel_plays',
  'fb_reel_plays_first',
  'fb_reel_reached',
  'fb_reel_as_post',
]);

const VARIABLES = {
  pageId: 'POSTS_LIVE_META_PAGE_ID',
  token: 'POSTS_LIVE_META_PAGE_TOKEN',
  appId: 'POSTS_LIVE_META_APP_ID',
  appSecret: 'POSTS_LIVE_META_APP_SECRET',
  picture: 'POSTS_LIVE_META_PICTURE_URL',
  video: 'POSTS_LIVE_META_VIDEO_URL',
  instagramId: 'POSTS_LIVE_META_INSTAGRAM_ID',
};

const MINUTE = 60_000;
const TIMEOUT_MS = 15_000;
const POST_METRICS = ['post_media_view', 'post_total_media_view_unique', 'post_clicks'];
/** The subcodes of the error page (docs/research/posting-meta.md, "Error codes"). */
const IG_SUBCODES = new Set(
  [1, 3, 4, 5, 6, 8, 9, 10, 20, 23, 26, 27, 28, 32, 35, 37, 40, 42, 50, 51, 52, 53, 57, 73].map(
    (n) => 2207000 + n,
  ),
);

const TOKEN_SIGN = '{{secret:oauthAccessToken}}';
const PROOF_SIGN = '{{secret:appSecretProof}}';

/**
 * The only way to Meta. The two placeholders are filled in the address and the headers, never in a body;
 * only the hosts of the wires are reached (with `uploadOf` only their upload hosts), no redirect is
 * followed, and a request takes 15 seconds at most. A failure carries no word of the request.
 */
export async function send(request, { env = process.env, fetch = globalThis.fetch } = {}) {
  const url = new URL(request.url);
  const hosts = [facebook, instagram].flatMap((w) =>
    request.uploadOf === undefined ? w.hosts : w.uploadHosts,
  );
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') {
    throw new Error('send: not an https address of Meta');
  }
  if (!hosts.includes(url.hostname)) throw new Error('send: a foreign host');
  if (request.bodyOf !== undefined) throw new Error('send: no request of these wires sends a file');
  const token = env[VARIABLES.token] ?? '';
  const proof = createHmac('sha256', env[VARIABLES.appSecret] ?? '')
    .update(token)
    .digest('hex');
  const fill = (text) => text.replaceAll(TOKEN_SIGN, () => token).replaceAll(PROOF_SIGN, proof);
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([name, value]) => [name, fill(value)]),
  );
  try {
    const res = await fetch(fill(request.url), {
      method: request.method,
      headers,
      ...(request.body === undefined ? {} : { body: request.body }),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = new Uint8Array(await res.arrayBuffer());
    if (body.length > (request.maxResponseBytes ?? 1_048_576)) throw new Error('too long');
    return { status: res.status, headers: Object.fromEntries(res.headers), body };
  } catch {
    throw new Error('send: no answer');
  }
}

class Stopped extends Error {}
/** A step that could not go on; `code` is ours. */
class Failed extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** A request of the tool's own, in the form of the wire's: never outside the wire's host and version. */
function own(method, path, { query = {}, body } = {}) {
  const parts = Object.entries(query)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([name, value]) => `${name}=${encodeURIComponent(String(value))}`);
  const address = `https://${HOST}/${API_VERSION}${path}?${[...parts, `appsecret_proof=${PROOF_SIGN}`].join('&')}`;
  return {
    method,
    url: address,
    headers: {
      authorization: `Bearer ${TOKEN_SIGN}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    secrets: ['oauthAccessToken', 'appSecretProof'],
  };
}

/**
 * The questions the wire writes no request for, and a few reads of its own: one request for each, in the form
 * of the research page. Each metric is asked alone.
 */
const OWN = {
  fb_text_longest: (c, text) => own('POST', `/${c.page}/feed`, { body: unpublished(text) }),
  fb_text_over: (c, text) => own('POST', `/${c.page}/feed`, { body: unpublished(text) }),
  fb_mention_signs: (c, text) => own('POST', `/${c.page}/feed`, { body: unpublished(text) }),
  fb_second_step: (_c, id) => own('POST', `/${id}`, { body: { is_published: true } }),
  fb_post_id_page: (c) =>
    own('GET', `/${c.page}`, { query: { fields: 'has_transitioned_to_new_page_experience' } }),
  fb_photo_ai: (c, url) =>
    own('POST', `/${c.page}/photos`, { body: { url, published: false, is_ai_generated: true } }),
  fb_post_ai: (c, { text, photo }) =>
    own('POST', `/${c.page}/feed`, {
      body: { message: text, attached_media: [{ media_fbid: photo }], is_ai_generated: true },
    }),
  fb_edit_ai: (_c, id) => own('POST', `/${id}`, { body: { is_ai_generated: true } }),
  fb_reel_ready: (_c, video) => own('GET', `/${video}`, { query: { fields: 'status' } }),
  fb_reel_draft: (c, { video, text }) =>
    own('POST', `/${c.page}/video_reels`, {
      body: { upload_phase: 'finish', video_id: video, video_state: 'DRAFT', description: text },
    }),
  fb_reel_address: (_c, video) => own('GET', `/${video}`, { query: { fields: 'permalink_url' } }),
  fb_reel_edit: (_c, video) => own('GET', `/${video}`, { query: { fields: 'description' } }),
  fb_comment_hidden: (_c, id) => own('GET', `/${id}`, { query: { fields: 'is_hidden' } }),
  fb_comment_object: (_c, id) => own('GET', `/${id}`, { query: { fields: 'object' } }),
  ig_media_fields: (c, { limit, after }) =>
    own('GET', `/${c.ig}/media`, {
      query: { fields: FIELDS.instagram.media.look, limit, after },
    }),
  ig_status_error: (c, { url, text }) =>
    own('POST', `/${c.ig}/media`, {
      body: { media_type: 'REELS', video_url: url, caption: text },
    }),
  fb_figures_value: (_c, { id, metric }) =>
    own('GET', `/${id}/insights`, { query: { metric, period: 'lifetime' } }),
  fb_reel_plays: (_c, video) => reelMetric(video, 'fb_reels_total_plays'),
  fb_reel_plays_first: (_c, video) => reelMetric(video, 'blue_reels_play_count'),
  fb_reel_reached: (_c, video) => reelMetric(video, 'post_impressions_unique'),
};

const unpublished = (message) => ({ message, published: false });
const reelMetric = (video, metric) =>
  own('GET', `/${video}/video_insights`, { query: { metric, period: 'lifetime' } });

/** The first comment: the wire only answers comments that are there, so this is the tool's own request. */
const firstComment = {
  facebook: (post, message) => own('POST', `/${post}/comments`, { body: { message } }),
  instagram: (media, message) => own('POST', `/${media}/comments`, { query: { message } }),
};

const isHttps = (x) => {
  if (typeof x !== 'string' || !/^https:\/\/[\x21-\x7e]+$/.test(x) || x.includes('{{'))
    return false;
  try {
    new URL(x);
    return true;
  } catch {
    return false;
  }
};

/** What is missing or unusable, by variable name; never a value. */
function configOf(env, only) {
  const value = (key) => env[VARIABLES[key]] ?? '';
  const withInstagram =
    only !== 'facebook' && (value('instagramId') !== '' || only === 'instagram');
  const fine = {
    pageId: idOf(value('pageId')) !== null,
    token: value('token') !== '',
    appId: idOf(value('appId')) !== null,
    appSecret: value('appSecret') !== '',
    picture: isHttps(value('picture')),
    video: isHttps(value('video')),
    instagramId: idOf(value('instagramId')) !== null,
  };
  const needed = Object.keys(fine).filter((key) => key !== 'instagramId' || withInstagram);
  return {
    missing: needed.filter((key) => !fine[key]).map((key) => VARIABLES[key]),
    withFacebook: only !== 'instagram',
    withInstagram,
    page: value('pageId'),
    ig: value('instagramId'),
    appId: value('appId'),
    picture: value('picture'),
    video: value('video'),
  };
}

function argumentsOf(args) {
  let yes = false;
  let only = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--yes' && !yes) yes = true;
    else if (
      args[i] === '--only' &&
      only === null &&
      ['facebook', 'instagram'].includes(args[i + 1])
    ) {
      only = args[i + 1];
      i += 1;
    } else return null;
  }
  return { yes, only };
}

const USAGE = 'usage: node tools/posts/live-meta.mjs [--yes] [--only facebook|instagram]';

const PLAN = {
  facebook: [
    'read the Page and its webhook fields (never written)',
    'post words with a link, change their text, post three pictures and a Reel, look for each',
    'post unpublished texts (longest, too long, a mention), a second-step post, and posts with the mark for AI',
    'comment on the post of words, answer it and the answer, hide the comment',
    'read figures and facts, finish a Reel as DRAFT and again, finish a Reel twice',
  ],
  instagram: [
    'read the limit, post a picture, a row and a Reel, look for each',
    'publish a container twice, make a container that fails',
    "comment on the picture, answer twice (hide is not called: the comment is the account's own)",
    'read figures',
  ],
};

export async function liveCheck({
  args,
  send: out,
  env,
  now,
  sleep,
  say: line,
  interrupted = () => false,
}) {
  if (typeof out !== 'function') throw new TypeError('liveCheck needs `send`: there is no default');
  const say = (text) => line(`live-meta: ${text}`);
  const parsed = argumentsOf(args);
  if (parsed === null) {
    say('unknown argument');
    say(USAGE);
    return 2;
  }
  const config = configOf(env, parsed.only);
  if (!parsed.yes) {
    say('this would, against our own Page (nothing is sent without --yes):');
    for (const network of ['facebook', 'instagram']) {
      if (network === 'facebook' ? !config.withFacebook : !config.withInstagram) continue;
      for (const step of PLAN[network]) say(`  ${network}: ${step}`);
    }
    say('  then delete everything it made and answer the open questions');
    if (!config.withInstagram && parsed.only !== 'facebook') {
      say(`Instagram is left out: ${VARIABLES.instagramId} is not set`);
    }
    say(
      config.missing.length === 0 ? 'nothing is missing' : `missing: ${config.missing.join(', ')}`,
    );
    return 0;
  }
  if (config.missing.length > 0) {
    say(`missing: ${config.missing.join(', ')}; nothing was sent`);
    return 2;
  }
  return run({ config, send: out, now, sleep, say, line, interrupted });
}

async function run({ config, send: out, now, sleep, say, line, interrupted }) {
  const code = `tpo10-${randomBytes(5).toString('hex')}`;
  const iso = () => now().toISOString();
  const startedAt = now().getTime() - MINUTE;
  const answers = new Map();
  /** What was made, by id: deleted at the end. */
  const made = new Map();
  /** Creating requests whose outcome is not known, by the tag in their text. */
  const lost = new Map();
  /** Further ids of something in `made`, which are no second post. */
  const aliases = new Set();
  const reported = new Set();
  const igUse = { ok: 0, refused: 0 };
  let failed = false;

  const account = { externalId: config.page, parentExternalId: null, facts: NO_ACCOUNT_FACTS };
  const igAccount = {
    externalId: config.ig,
    parentExternalId: config.page,
    facts: NO_ACCOUNT_FACTS,
  };
  const accountFor = (network) => (network === 'facebook' ? account : igAccount);
  const wireOf = (network) => (network === 'facebook' ? facebook : instagram);

  // ---------- answers ----------
  const answer = (key, value, why, numbers) => {
    answers.set(key, { value, why, numbers });
  };
  const yesNo = (key, is) => answer(key, is ? 'yes' : 'no');
  const unclear = (key, why) => answer(key, 'unclear', why);
  /** A refusal is a "no"; anything else that is no success is unclear. */
  const judge = (key, res, is) => {
    if (res.error === null) yesNo(key, is(res.json));
    else if (res.error.class === 'refused') answer(key, 'no');
    else unclear(key, res.error.code);
  };

  // ---------- sending ----------
  const exchange = async (request, network) => {
    let r;
    try {
      r = await out(request);
    } catch {
      return { r: null, json: undefined, error: { class: 'unclear', code: 'lost' } };
    }
    const json = readJson(r.body);
    const error = wireOf(network).errorOf(r, request);
    if (network === 'instagram') {
      if (error === null) igUse.ok += 1;
      else if (error.class === 'sign_in' || error.code === 'no_right') igUse.refused += 1;
    }
    return { r, json, error };
  };
  /** A request of the work: stops after Ctrl-C. The deletions do not go this way. */
  const call = async (request, network = 'facebook') => {
    if (interrupted()) throw new Stopped();
    return exchange(request, network);
  };
  const pause = async (ms) => {
    if (interrupted()) throw new Stopped();
    await sleep(ms);
    if (interrupted()) throw new Stopped();
  };

  // ---------- what was made ----------
  const remember = (network, kind, value) => {
    const id = objectIdOf(value);
    if (id === null || id === config.page || id === config.ig || aliases.has(id)) return null;
    if (!made.has(id)) made.set(id, { network, kind, deleted: false });
    return id;
  };
  const textOfTag = (tag) => `Test, please ignore. ${code}-${tag}.`;
  const isMaybeMade = (res) => res.error === null || res.error.class === 'unclear';
  /** After a request that makes something public: its id, or a note that it may stand there unnamed. */
  const taken = (res, network, kind, tag, member = 'id') => {
    const id = isMaybeMade(res) ? remember(network, kind, at(res.json, member)) : null;
    if (id === null && isMaybeMade(res)) lost.set(tag, { network });
    return id;
  };

  const step = async (name, work) => {
    try {
      await work();
    } catch (error) {
      if (error instanceof Stopped) throw error;
      if (error instanceof TypeError) say(`step ${name}: not tried, a builder refused its input`);
      else {
        failed = true;
        say(`step ${name}: failed (${error instanceof Failed ? error.code : 'error'})`);
      }
    }
  };
  const must = (res) => {
    if (res.error !== null) throw new Failed(res.error.code);
    return res;
  };
  const need = (value, why = 'not_made') => {
    if (value === null || value === undefined) throw new Failed(why);
    return value;
  };

  // ---------- the walk, as a caller goes ----------
  const media = (kind, n, url) => ({
    mediaId: `${code}-${kind}-${n}`,
    kind,
    format: kind === 'video' ? 'mp4' : 'jpeg',
    width: 1080,
    height: kind === 'video' ? 1920 : 1080,
    bytes: kind === 'video' ? 4_000_000 : 400_000,
    seconds: kind === 'video' ? 10 : null,
    alt: kind === 'video' ? '' : 'A test picture',
    ai: false,
    url,
  });
  const pictures = (count) =>
    Array.from({ length: count }, (_, i) => media('picture', i, config.picture));
  const video = () => [media('video', 0, config.video)];
  const planOf = (network, tag, more = {}) => ({
    account: accountFor(network),
    now: iso(),
    sentAt: null,
    language: 'en',
    text: textOfTag(tag),
    title: null,
    link: null,
    externalId: null,
    linkCode: null,
    appId: config.appId,
    media: [],
    options: {},
    ...more,
  });

  /** `prepare` until it says null; `seen` hears each answer. */
  const prepare = async (network, t, seen = () => {}) => {
    const wire = wireOf(network);
    let done = NOTHING_PREPARED;
    let waits = 0;
    for (let i = 0; i < 60; i += 1) {
      t.now = iso();
      const request = wire.prepare(t, done);
      if (request === null) return done;
      const res = await call(request, network);
      if (request.url.includes('/photos?')) remember(network, 'photo', at(res.json, 'id'));
      remember(network, 'post', at(res.json, 'video_id'));
      const said = res.r === null ? null : wire.readPrepare(res.r, t, done);
      seen(request, res, said);
      if (said === null) throw new Failed('lost');
      if (!said.ok) throw new Failed(said.error.code);
      if (said.value.kind === 'wait') {
        waits += 1;
        if (waits > said.value.most) throw new Failed('still_working');
        await pause(said.value.ms);
      } else {
        waits = 0;
        done = said.value;
      }
    }
    throw new Failed('no_end');
  };

  /** The one call that makes it public; `send` sends the request, so that another can go beside it. */
  const publishOnly = async (network, t, done, tag, sendIt = call) => {
    const wire = wireOf(network);
    t.now = iso();
    const request = wire.publish(t, done, `${code}-${tag}`);
    t.sentAt = t.now;
    const res = await sendIt(request, network);
    const said = res.r === null ? null : wire.readPublish(res.r, t, done);
    const isReel = t.media[0]?.kind === 'video' && network === 'facebook';
    // A Reel is its video, whose id is known from its upload.
    const id = isReel ? done.draftId : taken(res, network, 'post', tag);
    if (said?.ok) {
      t.externalId = said.value.externalId;
      for (const other of said.value.otherIds ?? []) aliases.add(other);
    }
    return { request, res, said, id, at: t.sentAt };
  };

  /** The look of the wire, until it finds the post. Anything else than found is said. */
  const lookOnly = async (network, t, done, tag, seen = () => {}) => {
    const wire = wireOf(network);
    let stepName = null;
    let tries = 0;
    for (let i = 0; i < 40 && tries <= 5; i += 1) {
      t.now = iso();
      const res = await call(wire.look(t, done, stepName), network);
      seen(res);
      const said = res.r === null ? null : wire.readLook(res.r, t, done, stepName);
      if (!said?.ok) break;
      const found = said.value;
      if (found.state === 'published') return found.externalId;
      if (found.state === 'more') {
        stepName = found.step;
        continue;
      }
      if (found.state === 'candidates') {
        const post = found.posts.find(
          (p) => p.externalId === t.externalId || p.text?.includes(`${code}-${tag}.`),
        );
        if (post !== undefined) {
          remember(network, 'post', post.externalId);
          lost.delete(tag);
          return post.externalId;
        }
        if (found.next !== null) {
          stepName = found.next;
          continue;
        }
      } else if (found.state !== 'not_yet' && found.state !== 'not_public') break;
      tries += 1;
      stepName = null;
      await pause(MINUTE);
    }
    failed = true;
    say(`look for ${tag}: not found`);
    return null;
  };

  /** A made thing keeps the tag of its step, for the questions asked at deletion. */
  const tagged = (tag, id) => {
    const item = made.get(id);
    if (item !== undefined) item.tag = tag;
  };
  const publish = async (network, t, done, tag, sendIt) => {
    const result = await publishOnly(network, t, done, tag, sendIt);
    // Only what is public carries the tag; a lost one gets it when the look finds it.
    if (result.res.error === null) tagged(tag, result.id);
    return result;
  };
  const look = async (network, t, done, tag, seen) => {
    const id = await lookOnly(network, t, done, tag, seen);
    tagged(tag, id);
    return id;
  };

  /**
   * The Page's Reels and feed, or the account's media: each entry with this run's code is remembered. One
   * without is never touched; a newer one than the start is printed. Returns how many were new.
   */
  const sweep = async (network, list) => {
    const [path, fields, textName, timeName] = {
      reels: [
        `/${config.page}/video_reels`,
        'id,description,updated_time',
        'description',
        'updated_time',
      ],
      feed: [`/${config.page}/feed`, FIELDS.facebook.feed.look, 'message', 'created_time'],
      media: [`/${config.ig}/media`, FIELDS.instagram.media.look, 'caption', 'timestamp'],
    }[list];
    let after = null;
    let added = 0;
    for (let page = 0; page < 5; page += 1) {
      const res = await exchange(
        own('GET', path, { query: { fields, limit: 50, after } }),
        network,
      );
      const read = res.error === null ? pageOf(res.json, after) : null;
      if (read === null) {
        failed = true;
        say(`the list of ${list} cannot be read (${res.error?.code ?? 'unknown'}): check by hand`);
        return null;
      }
      for (const entry of read.items) {
        const id = objectIdOf(at(entry, 'id'));
        const text = at(entry, textName);
        if (id === null || aliases.has(id)) continue;
        if (typeof text === 'string' && text.includes(code)) {
          for (const tag of lost.keys()) if (text.includes(`${code}-${tag}.`)) lost.delete(tag);
          if (!made.has(id) && remember(network, 'post', id) !== null) added += 1;
        } else if (!made.has(id) && !reported.has(id) && timeOf(at(entry, timeName)) > startedAt) {
          reported.add(id);
          say(`an entry without this run's code, newer than the start, is left alone: ${id}`);
        }
      }
      after = read.after;
      const isOlder = read.items.every((entry) => {
        const time = timeOf(at(entry, timeName));
        return time !== 0 && time < startedAt;
      });
      if (after === null || isOlder) return added;
    }
    failed = true;
    say(`the list of ${list} goes on beyond what was read: check by hand`);
    return added;
  };

  // ---------- Facebook ----------
  const facebookRun = async () => {
    let words = null;
    let wordsPlan = null;
    let picturesPost = null;
    let reel = null;

    await step('page', async () => {
      const res = await call(facebook.facts(account));
      judge('fb_page_one', res, (json) => idOf(at(json, 'id')) === config.page);
    });
    await step('webhook fields', async () => {
      const res = await call(facebook.comments.fields.request(account));
      if (res.r !== null) facebook.comments.fields.read(res.r, config.appId, account);
      const data = at(res.json, 'data');
      if (res.error !== null || !Array.isArray(data))
        return unclear('fb_fields_own', res.error?.code ?? 'unknown');
      if (data.length === 0) return unclear('fb_fields_own', 'not_installed');
      yesNo(
        'fb_fields_own',
        data.some(
          (e) => idOf(at(e, 'id')) === config.appId && Array.isArray(at(e, 'subscribed_fields')),
        ),
      );
    });
    await step('words', async () => {
      const link = { url: `https://example.com/?c=${code}-words`, title: null };
      wordsPlan = planOf('facebook', 'words', { link, linkCode: `${code}-words` });
      const done = await prepare('facebook', wordsPlan);
      const out_ = await publish('facebook', wordsPlan, done, 'words');
      words = (await look('facebook', wordsPlan, done, 'words')) ?? out_.id;
    });
    await step('figures of a new post', async () => {
      need(words);
      const results = [];
      for (const metric of POST_METRICS) {
        results.push(await call(OWN.fb_figures_value(config, { id: words, metric })));
      }
      const bad = results.find((res) => res.error !== null);
      if (bad !== undefined) return judge('fb_figures_empty', bad, () => false);
      const data = results.flatMap((res) => at(res.json, 'data') ?? [null]);
      if (data.length === 0) return answer('fb_figures_empty', 'yes');
      const isZero = data.every((e) => at(e, 'values', 0, 'value') === 0);
      return isZero ? answer('fb_figures_empty', 'no') : unclear('fb_figures_empty', 'has_figures');
    });
    await step('post id', async () => {
      need(words);
      const res = await call(OWN.fb_post_id_page(config));
      if (res.error !== null) return unclear('fb_post_id_page', res.error.code);
      if (at(res.json, 'has_transitioned_to_new_page_experience') !== true) {
        return unclear('fb_post_id_page', 'not_new_page');
      }
      yesNo('fb_post_id_page', words.startsWith(`${config.page}_`));
    });
    await step('change of a text', async () => {
      need(words);
      const request = facebook.edit(account, words, `${textOfTag('words')} Changed.`);
      must(await call(request));
    });
    await step('pictures', async () => {
      const t = planOf('facebook', 'pictures', { media: pictures(3) });
      const done = await prepare('facebook', t);
      const out_ = await publish('facebook', t, done, 'pictures');
      picturesPost = (await look('facebook', t, done, 'pictures')) ?? out_.id;
    });
    await step('mark on a change', async () => {
      need(picturesPost);
      const res = await call(OWN.fb_edit_ai(config, picturesPost));
      judge('fb_edit_ai', res, (json) => at(json, 'success') === true);
    });
    await step('mark on a picture', async () => {
      const res = await call(OWN.fb_photo_ai(config, config.picture));
      remember('facebook', 'photo', at(res.json, 'id'));
      judge('fb_photo_ai', res, (json) => idOf(at(json, 'id')) !== null);
    });
    await step('mark on a post', async () => {
      const upload = await call(
        own('POST', `/${config.page}/photos`, { body: { url: config.picture, published: false } }),
      );
      const photo = need(remember('facebook', 'photo', at(must(upload).json, 'id')));
      const res = await call(OWN.fb_post_ai(config, { text: textOfTag('ai'), photo }));
      taken(res, 'facebook', 'post', 'ai');
      judge('fb_post_ai', res, (json) => objectIdOf(at(json, 'id')) !== null);
    });

    const unpublishedPost = async (key, tag, text) => {
      const res = await call(OWN[key](config, text));
      return { res, id: taken(res, 'facebook', 'post', tag) };
    };
    const messageOfPost = async (id) => {
      const res = await call(own('GET', `/${id}`, { query: { fields: 'message' } }));
      return res.error === null ? at(res.json, 'message') : undefined;
    };
    const sameAsSent = async (key, tag, text, isSame) => {
      const { res, id } = await unpublishedPost(key, tag, text);
      if (res.error !== null || id === null) return judge(key, res, () => false);
      const message = await messageOfPost(id);
      if (typeof message !== 'string') return unclear(key, 'not_read');
      yesNo(key, isSame(message));
    };
    const padded = (tag, length) => textOfTag(tag).padEnd(length, 'a');

    await step('longest text', async () => {
      const text = padded('longest', 63_206);
      await sameAsSent('fb_text_longest', 'longest', text, (m) => m === text);
    });
    await step('too long a text', async () => {
      const { res } = await unpublishedPost('fb_text_over', 'over', padded('over', 63_207));
      if (res.error === null) answer('fb_text_over', 'no');
      else if (res.error.class === 'refused') answer('fb_text_over', 'yes');
      else unclear('fb_text_over', res.error.code);
    });
    await step('mention', async () => {
      const signs = `@[${config.page}]`;
      await sameAsSent('fb_mention_signs', 'mention', `${textOfTag('mention')} ${signs}`, (m) =>
        m.includes(signs),
      );
    });

    let second = null;
    await step('unpublished post', async () => {
      const made_ = await unpublishedPost('fb_text_longest', 'second', textOfTag('second'));
      second = need(made_.id);
    });
    await step('feed', async () => {
      need(wordsPlan);
      const res = await call(facebook.look(wordsPlan, NOTHING_PREPARED, null));
      const data = res.error === null ? at(res.json, 'data') : undefined;
      const keys = ['fb_feed_unpublished', 'fb_feed_fields', 'fb_feed_newest_first'];
      if (!Array.isArray(data)) {
        for (const key of keys) judge(key, res, () => false);
        return;
      }
      if (second !== null) {
        yesNo(
          'fb_feed_unpublished',
          data.some((e) => at(e, 'id') === second),
        );
      }
      const own_ = data.find((e) => at(e, 'id') === words);
      if (own_ === undefined) unclear('fb_feed_fields', 'not_listed');
      else {
        yesNo(
          'fb_feed_fields',
          idOf(at(own_, 'application', 'id')) !== null &&
            idOf(at(own_, 'from', 'id')) === config.page &&
            (at(own_, 'attachments', 'data') ?? []).some(
              (one) => typeof at(one, 'unshimmed_url') === 'string',
            ),
        );
      }
      newestFirst('fb_feed_newest_first', data, 'created_time');
    });
    await step('second step', async () => {
      need(second);
      const res = await call(OWN.fb_second_step(config, second));
      if (res.error !== null) return judge('fb_second_step', res, () => false);
      const read = await call(own('GET', `/${second}`, { query: { fields: 'is_published' } }));
      if (read.error !== null) return unclear('fb_second_step', read.error.code);
      yesNo('fb_second_step', at(read.json, 'is_published') === true);
    });

    await comments(words);

    await step('reel', async () => {
      reel = await reelRun('reel');
    });
    if (reel?.isPublic) await reelQuestions(reel);
    await step('reel as draft', async () => {
      await draftRun();
    });
    await step('reel twice', async () => {
      need(reel?.isPublic ? reel : null);
      const before = await sweep('facebook', 'reels');
      if (before === null) return unclear('fb_reel_twice', 'list');
      const res = await call(reel.publishRequest);
      await pause(MINUTE);
      const added = await sweep('facebook', 'reels');
      if (added === null) return unclear('fb_reel_twice', 'list');
      // It may still come to stand there.
      if (res.error?.class === 'unclear' && added === 0)
        lost.set('reel-twice', { network: 'facebook' });
      if (res.error !== null && res.error.class !== 'refused')
        return unclear('fb_reel_twice', res.error.code);
      yesNo('fb_reel_twice', added === 0);
    });
    await step('figures', async () => {
      need(words);
      const request = facebook.figures.request(account, [words]);
      const wired = await call(request);
      if (wired.r !== null) facebook.figures.read(wired.r, [words]);
      const results = [];
      for (const metric of POST_METRICS) {
        results.push({
          metric,
          res: await call(OWN.fb_figures_value(config, { id: words, metric })),
        });
      }
      figuresValue(results, words);
    });
  };

  const figuresValue = (results, id) => {
    const bad = results.find(({ res }) => res.error !== null);
    if (bad !== undefined) return judge('fb_figures_value', bad.res, () => false);
    const said = results.flatMap(({ res }) => at(res.json, 'data') ?? []);
    if (said.length === 0) return unclear('fb_figures_value', 'empty');
    yesNo(
      'fb_figures_value',
      said.every(
        (e) =>
          typeof at(e, 'values', 0, 'value') === 'number' &&
          String(at(e, 'id')).startsWith(`${id}/`),
      ),
    );
  };

  const newestFirst = (key, data, member) => {
    const times = data.map((e) => timeOf(at(e, member)));
    if (times.length < 2 || times.some((time) => time === 0)) return unclear(key, 'too_few');
    yesNo(
      key,
      times.every((time, i) => i === 0 || times[i - 1] >= time),
    );
  };

  /** Uploads a video and waits until Meta says it is ready, as the finish needs. */
  const reelUpload = async (tag) => {
    const t = planOf('facebook', tag, { media: video() });
    const done = await prepare('facebook', t, (request, res) => {
      if (request.uploadOf !== undefined && tag === 'reel') {
        if (res.error !== null) judge('fb_upload_address', res, () => false);
        else if (/\/v\d+\.\d+\//.test(new URL(request.url).pathname))
          unclear('fb_upload_address', 'versioned');
        else answer('fb_upload_address', at(res.json, 'success') === true ? 'yes' : 'no');
      }
    });
    const videoId = need(done.draftId);
    let status;
    let why = null;
    for (let i = 0; i < 10; i += 1) {
      const res = await call(OWN.fb_reel_ready(config, videoId));
      status = at(res.json, 'status', 'video_status');
      why = res.error?.code ?? null;
      if (why !== null || status === 'ready' || status === 'upload_complete') break;
      if (i < 9) await pause(MINUTE);
    }
    if (tag === 'reel') {
      if (why === null && (status === 'ready' || status === 'upload_complete'))
        answer('fb_reel_ready', 'yes');
      else if (why === null && status === 'processing') answer('fb_reel_ready', 'no');
      else unclear('fb_reel_ready', why ?? 'unknown');
    }
    return { t, done, videoId };
  };

  const reelRun = async (tag) => {
    const { t, done, videoId } = await reelUpload(tag);
    const out_ = await publish('facebook', t, done, tag);
    judge('fb_reel_post_id', out_.res, (json) => objectIdOf(at(json, 'post_id')) !== null);
    const postId = objectIdOf(at(out_.res.json, 'post_id'));
    if (postId !== null) aliases.add(postId);
    let status = null;
    const found = await look('facebook', t, done, tag, (res) => {
      status = at(res.json, 'status', 'publishing_phase', 'publish_status') ?? status;
    });
    if (status === null) unclear('fb_reel_public', 'unknown');
    else yesNo('fb_reel_public', status === 'published' && found !== null);
    return { videoId, postId, publishRequest: out_.request, isPublic: found !== null };
  };

  const reelQuestions = async ({ videoId, postId }) => {
    await step('reel address', async () => {
      const res = await call(OWN.fb_reel_address(config, videoId));
      judge('fb_reel_address', res, (json) => typeof at(json, 'permalink_url') === 'string');
    });
    await step('reel text', async () => {
      const text = `${textOfTag('reel')} Changed.`;
      const res = await call(facebook.edit(account, videoId, text));
      if (res.error !== null) return judge('fb_reel_edit', res, () => false);
      const read = await call(OWN.fb_reel_edit(config, videoId));
      if (read.error !== null) return unclear('fb_reel_edit', read.error.code);
      yesNo('fb_reel_edit', at(read.json, 'description') === text);
    });
    await step('reel figures', async () => {
      const wired = await call(facebook.figures.request(account, [videoId]));
      if (wired.r !== null) facebook.figures.read(wired.r, [videoId]);
      for (const key of ['fb_reel_plays', 'fb_reel_plays_first', 'fb_reel_reached']) {
        const res = await call(OWN[key](config, videoId));
        const value = at(res.json, 'data', 0, 'values', 0, 'value');
        if (res.error !== null) judge(key, res, () => false);
        else if ((at(res.json, 'data') ?? []).length === 0) unclear(key, 'empty');
        else yesNo(key, typeof value === 'number');
      }
    });
    await step('reel as post', async () => {
      need(postId, 'no_post_id');
      const results = [];
      for (const metric of POST_METRICS) {
        results.push(await call(OWN.fb_figures_value(config, { id: postId, metric })));
      }
      const bad = results.find((res) => res.error !== null);
      if (bad !== undefined) return judge('fb_reel_as_post', bad, () => false);
      const said = results.flatMap((res) => at(res.json, 'data') ?? []);
      if (said.length === 0) return unclear('fb_reel_as_post', 'empty');
      yesNo(
        'fb_reel_as_post',
        said.every((e) => typeof at(e, 'values', 0, 'value') === 'number'),
      );
    });
  };

  const draftRun = async () => {
    const { t, done, videoId } = await reelUpload('draft');
    const draft = await call(
      OWN.fb_reel_draft(config, { video: videoId, text: textOfTag('draft') }),
    );
    if (draft.error !== null) {
      unclear('fb_reel_draft', draft.error.code);
    } else {
      const out_ = await publish('facebook', t, done, 'draft');
      if (out_.res.error !== null) judge('fb_reel_draft', out_.res, () => false);
      else {
        let status;
        for (let i = 0; i < 6; i += 1) {
          const res = await call(OWN.fb_reel_ready(config, videoId));
          status = at(res.json, 'status', 'publishing_phase', 'publish_status');
          if (status === 'published' || res.error !== null) break;
          if (i < 5) await pause(MINUTE);
        }
        if (status === 'published') answer('fb_reel_draft', 'yes');
        else unclear('fb_reel_draft', 'not_published');
      }
    }
    if ((await sweep('facebook', 'reels')) === null) unclear('fb_reel_draft', 'list');
  };

  /** The comments under the post of words: never under a Reel, whose id has no second number. */
  const comments = async (post) => {
    const wire = facebook.comments;
    let first = null;
    let newer = null;
    let reply = null;
    let reply2 = null;
    const list = async (under) => {
      const res = await call(wire.list.request(account, post, under, null));
      if (res.r !== null) wire.list.read(res.r, account, post, under, null);
      return res;
    };
    const readComment = (id) =>
      call(wire.one.request(account, id)).then((res) => {
        if (res.r !== null) wire.one.read(res.r, account, id);
        return res;
      });
    const answerTo = async (comment, tag) => {
      const res = await call(
        wire.answer.request(account, { post, comment }, `${textOfTag(tag)} @[${config.page}]`),
      );
      if (res.r !== null) wire.answer.read(res.r);
      return objectIdOf(at(must(res).json, 'id'));
    };

    await step('first comment', async () => {
      need(post);
      for (const tag of ['comment', 'comment2']) {
        const res = await call(firstComment.facebook(post, textOfTag(tag)));
        const id = need(objectIdOf(at(must(res).json, 'id')), 'no_id');
        if (first === null) first = id;
        else newer = id;
        await pause(MINUTE / 12);
      }
      const numbers = first.split('_');
      yesNo('fb_comment_post', numbers.length === 2 && numbers[0] === post.split('_')[1]);
    });
    await step('answer to the comment', async () => {
      need(first);
      reply = await answerTo(first, 'answer');
      need(reply, 'no_id');
    });
    await step('answer to the answer', async () => {
      need(reply);
      reply2 = await answerTo(reply, 'answer2');
      need(reply2, 'no_id');
    });
    await step('comment list', async () => {
      need(first);
      const top = await list(null);
      const below = reply === null ? null : await list(first);
      const data = at(top.json, 'data');
      if (top.error !== null || !Array.isArray(data)) judge('fb_comments_fields', top, () => false);
      else {
        const paged = await call(
          own('GET', `/${post}/comments`, {
            query: { fields: FIELDS.facebook.comments.comments, limit: 1 },
          }),
        );
        const cursor = at(paged.json, 'paging', 'cursors', 'after');
        const nextPage =
          typeof cursor === 'string'
            ? await call(
                own('GET', `/${post}/comments`, {
                  query: { fields: FIELDS.facebook.comments.comments, limit: 1, after: cursor },
                }),
              )
            : paged;
        const entry = data.find((e) => at(e, 'id') === first);
        const child = at(below?.json, 'data') ?? [];
        yesNo(
          'fb_comments_fields',
          entry !== undefined &&
            typeof at(entry, 'message') === 'string' &&
            typeof at(entry, 'created_time') === 'string' &&
            at(entry, 'from') !== undefined &&
            child.some((e) => at(e, 'parent', 'id') === first) &&
            paged.error === null &&
            nextPage.error === null,
        );
      }
      const ordered = await call(
        own('GET', `/${post}/comments`, {
          query: { fields: 'id', order: 'reverse_chronological', limit: 50 },
        }),
      );
      const ids = (at(ordered.json, 'data') ?? []).map((e) => at(e, 'id'));
      if (ordered.error !== null) judge('fb_comments_order', ordered, () => false);
      else if (!ids.includes(first) || !ids.includes(newer))
        unclear('fb_comments_order', 'not_listed');
      else yesNo('fb_comments_order', ids.indexOf(newer) < ids.indexOf(first));
    });
    await step('one comment', async () => {
      need(first);
      const res = await readComment(first);
      judge(
        'fb_comment_one',
        res,
        (json) =>
          typeof at(json, 'message') === 'string' &&
          typeof at(json, 'created_time') === 'string' &&
          at(json, 'from') !== undefined,
      );
    });
    await step('comment object', async () => {
      need(first);
      const res = await call(OWN.fb_comment_object(config, first));
      judge('fb_comment_object', res, (json) => {
        const id = objectIdOf(at(json, 'object', 'id'));
        return id === post || id === post.split('_')[1];
      });
    });
    await step('where the answers stand', async () => {
      need(reply);
      const res = await readComment(reply);
      judge('fb_comment_answer', res, (json) => at(json, 'parent', 'id') === first);
      judge('fb_comment_own', res, (json) => idOf(at(json, 'from', 'id')) === config.page);
      judge('fb_answer_mention', res, (json) =>
        String(at(json, 'message')).includes(`@[${config.page}]`),
      );
      need(reply2);
      judge(
        'fb_answer_second',
        await readComment(reply2),
        (json) => at(json, 'parent', 'id') === reply,
      );
    });
    await step('hiding', async () => {
      need(first);
      const request = wire.hide(account, first, true);
      const res = await call(request);
      if (res.error !== null) return unclear('fb_comment_hidden', res.error.code);
      const read = await call(OWN.fb_comment_hidden(config, first));
      judge('fb_comment_hidden', read, (json) => at(json, 'is_hidden') === true);
    });
  };

  // ---------- Instagram ----------
  const instagramRun = async () => {
    let picture = null;

    await step('instagram limit', async () => {
      const res = await call(instagram.facts(igAccount), 'instagram');
      if (res.r !== null) instagram.readFacts(res.r, igAccount);
      judge('ig_limit_fifty', res, (json) => at(json, 'data', 0, 'config', 'quota_total') === 50);
    });

    /** `prepare` with what it shows of a container: finished and not published. */
    const prepareIg = (t, seen = () => {}) =>
      prepare('instagram', t, (request, res, said) => {
        if (request.method === 'GET') {
          if (said?.ok === false && said.error.code === 'already_public')
            answer('ig_ready_not_published', 'no');
          else if (
            at(res.json, 'status_code') === 'FINISHED' &&
            !answers.has('ig_ready_not_published')
          ) {
            answer('ig_ready_not_published', 'yes');
          }
        }
        seen(request, res);
      });

    await step('picture', async () => {
      const t = planOf('instagram', 'picture', { media: pictures(1) });
      let containerAt = 0;
      const done = await prepareIg(t, (request) => {
        if (request.method === 'POST') containerAt = now().getTime();
      });
      await pause(2 * MINUTE);
      const out_ = await publish('instagram', t, done, 'picture');
      const id = (await look('instagram', t, done, 'picture')) ?? out_.id;
      picture = {
        t,
        done,
        id,
        containerAt,
        publishedAt: Date.parse(out_.at),
        publishRequest: out_.request,
      };
    });
    await step('row', async () => {
      const t = planOf('instagram', 'row', { media: pictures(3) });
      const done = await prepareIg(t);
      await publish('instagram', t, done, 'row');
      await look('instagram', t, done, 'row');
    });
    await step('instagram reel', async () => {
      const t = planOf('instagram', 'igreel', { media: video() });
      const done = await prepareIg(t);
      const beside = async (request) => {
        let isAnswered = false;
        const publishing = call(request, 'instagram').then((res) => {
          isAnswered = true;
          return res;
        });
        try {
          const state = await call(
            own('GET', `/${done.draftId}`, { query: { fields: FIELDS.instagram[''].container } }),
            'instagram',
          );
          if (isAnswered) unclear('ig_publish_running', 'publish_first');
          else if (state.error !== null) unclear('ig_publish_running', state.error.code);
          else if (at(state.json, 'status_code') === 'IN_PROGRESS')
            answer('ig_publish_running', 'yes');
          else if (at(state.json, 'status_code') === 'FINISHED') answer('ig_publish_running', 'no');
          else unclear('ig_publish_running', 'unknown');
        } catch (error) {
          // The publishing is out: its answer is waited for, whatever stopped the question beside it.
          if (!(error instanceof Stopped)) throw error;
        }
        return publishing;
      };
      await publish('instagram', t, done, 'igreel', beside);
      await look('instagram', t, done, 'igreel');
    });
    await step('publishing twice', async () => {
      need(picture?.id);
      if ((await sweep('instagram', 'media')) === null) return unclear('ig_publish_twice', 'list');
      const res = await call(picture.publishRequest, 'instagram');
      if (res.error === null) remember('instagram', 'post', at(res.json, 'id'));
      await pause(MINUTE);
      const added = await sweep('instagram', 'media');
      if (added === null) return unclear('ig_publish_twice', 'list');
      if (res.error?.class === 'unclear' && added === 0) {
        lost.set('publish-twice', { network: 'instagram' });
      }
      if (res.error !== null && res.error.class !== 'refused')
        return unclear('ig_publish_twice', res.error.code);
      yesNo('ig_publish_twice', res.error !== null && added === 0);
    });
    await step('media list', async () => {
      need(picture?.id);
      const page = await call(OWN.ig_media_fields(config, { limit: 50 }), 'instagram');
      const data = at(page.json, 'data');
      if (page.error !== null || !Array.isArray(data)) {
        for (const key of ['ig_media_fields', 'ig_media_newest_first', 'ig_media_time'])
          judge(key, page, () => false);
        return;
      }
      const small = await call(OWN.ig_media_fields(config, { limit: 1 }), 'instagram');
      const cursor = at(small.json, 'paging', 'cursors', 'after');
      const next =
        typeof cursor === 'string'
          ? await call(OWN.ig_media_fields(config, { limit: 1, after: cursor }), 'instagram')
          : small;
      const entry = data.find((e) => at(e, 'id') === picture.id);
      if (entry === undefined) {
        unclear('ig_media_fields', 'not_listed');
        unclear('ig_media_time', 'not_listed');
      } else {
        yesNo(
          'ig_media_fields',
          ['caption', 'permalink', 'timestamp'].every(
            (name) => typeof at(entry, name) === 'string',
          ) &&
            small.error === null &&
            next.error === null,
        );
        const stamp = timeOf(at(entry, 'timestamp'));
        const fromPublish = Math.abs(stamp - picture.publishedAt);
        const fromContainer = Math.abs(stamp - picture.containerAt);
        if (stamp === 0 || fromPublish === fromContainer) unclear('ig_media_time', 'unknown');
        else yesNo('ig_media_time', fromPublish < fromContainer && fromPublish <= MINUTE);
      }
      newestFirst('ig_media_newest_first', data, 'timestamp');
    });
    await step('failing container', async () => {
      const res = await call(
        OWN.ig_status_error(config, { url: config.picture, text: textOfTag('error') }),
        'instagram',
      );
      const draft = need(idOf(at(must(res).json, 'id')), 'no_id');
      for (let i = 0; i < 10; i += 1) {
        const state = await call(
          own('GET', `/${draft}`, { query: { fields: FIELDS.instagram[''].container } }),
          'instagram',
        );
        if (state.error !== null) return unclear('ig_status_error', state.error.code);
        const status = at(state.json, 'status');
        if (at(state.json, 'status_code') === 'ERROR') {
          return yesNo(
            'ig_status_error',
            /^\d+$/.test(String(status)) && IG_SUBCODES.has(Number(status)),
          );
        }
        if (at(state.json, 'status_code') !== 'IN_PROGRESS') break;
        await pause(MINUTE);
      }
      unclear('ig_status_error', 'no_error');
    });
    await step('instagram comments', async () => {
      need(picture?.id);
      await instagramComments(picture.id);
    });
    await step('instagram figures', async () => {
      need(picture?.id);
      const res = await call(instagram.figures.request(igAccount, [picture.id]), 'instagram');
      if (res.r !== null) instagram.figures.read(res.r, [picture.id]);
      must(res);
    });
    say("instagram: hide is not called: the comment is the account's own, which Meta always shows");
    if (igUse.refused > 0) answer('ig_page_token', 'no');
    else if (picture?.id && igUse.ok > 0) answer('ig_page_token', 'yes');
    else unclear('ig_page_token', 'not_tried');
  };

  const instagramComments = async (medium) => {
    const wire = instagram.comments;
    const list = async (under) => {
      const res = await call(wire.list.request(igAccount, medium, under, null), 'instagram');
      if (res.r !== null) wire.list.read(res.r, igAccount, medium, under, null);
      return res;
    };
    const made_ = [];
    for (const tag of ['igcomment', 'igcomment2']) {
      const res = await call(firstComment.instagram(medium, textOfTag(tag)), 'instagram');
      made_.push(need(idOf(at(must(res).json, 'id')), 'no_id'));
      await pause(MINUTE / 12);
    }
    const [first] = made_;
    const replies = [];
    for (const tag of ['iganswer', 'iganswer2']) {
      const res = await call(
        wire.answer.request(igAccount, { post: medium, comment: first }, textOfTag(tag)),
        'instagram',
      );
      if (res.r !== null) wire.answer.read(res.r);
      replies.push(need(idOf(at(must(res).json, 'id')), 'no_id'));
      await pause(MINUTE / 12);
    }
    const paged = async (path, fields) => {
      const small = await call(own('GET', path, { query: { fields, limit: 1 } }), 'instagram');
      const cursor = at(small.json, 'paging', 'cursors', 'after');
      if (small.error !== null || typeof cursor !== 'string') return small;
      return call(own('GET', path, { query: { fields, limit: 1, after: cursor } }), 'instagram');
    };
    const has = (data, id) =>
      (at(data, 'data') ?? []).some(
        (e) =>
          at(e, 'id') === id &&
          typeof at(e, 'text') === 'string' &&
          typeof at(e, 'timestamp') === 'string' &&
          (typeof at(e, 'username') === 'string' || at(e, 'from') !== undefined),
      );
    const top = await list(null);
    const topPaged = await paged(`/${medium}/comments`, FIELDS.instagram.comments.comments);
    judge('ig_comments_fields', top.error !== null ? top : topPaged, () => has(top.json, first));
    const below = await list(first);
    const belowPaged = await paged(`/${first}/replies`, FIELDS.instagram.replies.replies);
    judge('ig_replies_fields', below.error !== null ? below : belowPaged, () =>
      has(below.json, replies[0]),
    );
    const ids = (at(below.json, 'data') ?? []).map((e) => at(e, 'id'));
    if (below.error !== null) judge('ig_replies_newest_first', below, () => false);
    else if (!replies.every((id) => ids.includes(id)))
      unclear('ig_replies_newest_first', 'not_listed');
    else yesNo('ig_replies_newest_first', ids.indexOf(replies[1]) < ids.indexOf(replies[0]));
    const res = await call(wire.one.request(igAccount, replies[0]), 'instagram');
    if (res.r !== null) wire.one.read(res.r, igAccount, replies[0]);
    judge(
      'ig_comment_own',
      res,
      (json) => at(json, 'user') !== undefined || idOf(at(json, 'from', 'id')) === config.ig,
    );
  };

  // ---------- the deletions ----------
  const numbersOf = (res) => {
    const code_ = at(res.json, 'error', 'code');
    const sub = at(res.json, 'error', 'error_subcode');
    if (!Number.isSafeInteger(code_)) return undefined;
    return Number.isSafeInteger(sub) ? `${code_}/${sub}` : `${code_}`;
  };
  const is100_33 = (res) =>
    at(res.json, 'error', 'code') === 100 && at(res.json, 'error', 'error_subcode') === 33;
  const twice = async (key, request, network) => {
    const res = await exchange(request, network);
    if (res.r === null) return unclear(key, 'lost');
    answer(key, is100_33(res) ? 'yes' : 'no', undefined, numbersOf(res));
  };

  const remove = async (id, item) => {
    const wire = wireOf(item.network);
    let request;
    try {
      request = wire.remove(accountFor(item.network), id);
    } catch {
      return { res: null, request: null };
    }
    let res = await exchange(request, item.network);
    if (res.error?.class === 'unclear' || res.error?.class === 'later') {
      await sleep(MINUTE);
      res = await exchange(request, item.network);
    }
    item.deleted = res.error === null;
    return { res, request };
  };

  const measure = async (item, res, request) => {
    const words = item.tag === 'words';
    if (words) {
      judge('fb_remove_ours', res, (json) => at(json, 'success') === true);
      if (res.error?.class === 'refused') {
        const c = at(res.json, 'error', 'code');
        const is = c === 10 || (Number.isSafeInteger(c) && c >= 200 && c <= 299);
        answer('fb_remove_refused', is ? 'yes' : 'no', undefined, numbersOf(res));
      } else unclear('fb_remove_refused', 'not_refused');
      if (item.deleted && !interrupted()) await twice('fb_remove_twice', request, 'facebook');
    }
    if (item.tag === 'reel') judge('fb_reel_remove', res, (json) => at(json, 'success') === true);
    if (item.tag === 'picture' && item.network === 'instagram' && item.deleted && !interrupted()) {
      await twice('ig_remove_twice', request, 'instagram');
    }
  };

  const cleanUp = async () => {
    const lists = [
      ...(config.withFacebook
        ? [
            ['facebook', 'reels'],
            ['facebook', 'feed'],
          ]
        : []),
      ...(config.withInstagram ? [['instagram', 'media']] : []),
    ];
    for (let round = 0; round < 3; round += 1) {
      for (const [network, list] of lists) await sweep(network, list);
      if (lost.size === 0) break;
      if (round < 2) await sleep(MINUTE);
    }
    // Posts first, then the pictures they held.
    const items = [...made].sort(
      ([, a], [, b]) => Number(a.kind === 'photo') - Number(b.kind === 'photo'),
    );
    for (const [id, item] of items) {
      if (aliases.has(id)) continue;
      try {
        const { res, request } = await remove(id, item);
        if (res !== null) await measure(item, res, request);
      } catch {
        failed = true;
      }
      if (!item.deleted) {
        failed = true;
        say(`could not delete: ${item.network} ${item.kind} ${id}`);
      }
    }
    for (const [tag, { network }] of lost) {
      failed = true;
      say(`no clear answer and not found: ${network} ${tag}; look for the code ${code} by hand`);
    }
  };

  say(`run code ${code}`);
  try {
    if (config.withFacebook) await facebookRun();
    if (config.withInstagram) await instagramRun();
    else
      say(
        `Instagram is left out${config.ig === '' ? `: ${VARIABLES.instagramId} is not set` : ''}`,
      );
  } catch (error) {
    failed = true;
    say(
      error instanceof Stopped
        ? 'interrupted; deleting what was made'
        : 'the run failed; deleting what was made',
    );
  } finally {
    try {
      await cleanUp();
    } catch {
      failed = true;
      say('the deleting failed');
      for (const [id, item] of made)
        if (!item.deleted) say(`could not delete: ${item.network} ${item.kind} ${id}`);
    }
  }
  for (const key of QUESTIONS) {
    const { value, why, numbers } = answers.get(key) ?? { value: 'unclear', why: 'not_tried' };
    const reason = value === 'unclear' ? ` (${why})` : '';
    line(`question ${key}: ${value}${reason}${numbers === undefined ? '' : ` ${numbers}`}`);
  }
  return failed ? 1 : 0;
}

/** An instant as Meta writes it (a text or seconds since 1970), in milliseconds; 0: none. */
function timeOf(value) {
  if (typeof value === 'number' || /^\d+$/.test(String(value))) return Number(value) * 1000;
  const time = Date.parse(String(value));
  return Number.isNaN(time) ? 0 : time;
}

async function main() {
  let stop = false;
  const wake = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      stop = true;
      wake.abort();
    });
  }
  // A reader that goes away must not end the run before the deleting.
  process.stdout.on('error', () => {});
  return liveCheck({
    args: process.argv.slice(2),
    send: (request) => send(request),
    env: process.env,
    now: () => new Date(),
    // Ctrl-C ends the wait of the work once; the waits of the deleting are kept.
    sleep: (ms) =>
      stop ? delay(ms) : delay(ms, undefined, { signal: wake.signal }).catch(() => {}),
    say: (text) => console.log(text),
    interrupted: () => stop,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      console.log('live-meta: failed');
      process.exitCode = 1;
    },
  );
}
