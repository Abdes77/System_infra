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
// exit code is 1. Each id is printed the moment it is made, so that a killed run leaves them; the next run
// names what it finds of an earlier one and leaves it alone. Nothing is changed or deleted before it is
// proven ours: a text with the run's code was read there (what has no text has a rule in `examine`). What is
// in doubt stays, is said, and the exit code is 1. Only ids, codes of ours and Meta's two error numbers are printed: no token, secret, proof,
// signed address or text of Meta.
import { createHmac, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { NO_ACCOUNT_FACTS, NOTHING_PREPARED } from '../../packages/posts/src/index.ts';
import { FIELDS } from '../../packages/posts-wire-meta/src/account-of.ts';
import { API_VERSION, HOST } from '../../packages/posts-wire-meta/src/constants.ts';
import { reelState } from '../../packages/posts-wire-meta/src/facebook/reel.ts';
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
  /**
   * What Meta named or a list showed as ours, by id. `key` names the request that made it, `tag` its text;
   * `proof`: 'ours' once a text with this run's code was read there (or, for what has no text by design,
   * nothing speaks against it), 'foreign', or null: not known yet. Only 'ours' is changed or deleted.
   */
  const made = new Map();
  /** Requests of which something may stand there that is not proven yet, by key. */
  const lost = new Map();
  /** The tags of posts that were published a second time on purpose, with the key of that request. */
  const seconds = new Map();
  /** Where a post of a tag stands, and each text it was given. */
  const tags = new Map();
  /** Further ids of something in `made`, which are no second post. */
  const aliases = new Set();
  /** What stood in a list before anything was made, and the entries another app wrote: never ours. */
  const baseline = new Set();
  const baselineOf = new Set();
  const denied = new Set();
  /** Entries without a usable id that were seen, and ids that were said. */
  const odd = new Set();
  const reported = new Set();
  const igUse = { ok: 0, refused: 0, isWhole: false };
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
  /** For a question about what stands in an answer: one that was refused says nothing of it. */
  const judgeSaid = (key, res, is) =>
    res.error === null ? yesNo(key, is(res.json)) : unclear(key, res.error.code);
  /** What a reader of the wire makes of an answer; one it cannot read is said. */
  const heard = (name, res, read) => {
    const said = res.r === null ? null : read(res.r);
    if (!said?.ok) say(`the wire reads no ${name} (${said?.error.code ?? 'lost'})`);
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
      // `by_hand` is what a missing right is called in answer to a delete.
      else if (error.class === 'sign_in' || ['no_right', 'by_hand'].includes(error.code))
        igUse.refused += 1;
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
  const isMaybeMade = (res) => res.error === null || res.error.class === 'unclear';
  /** The text of a post, remembered whole: a list shows a post without a name of Meta's by it alone. */
  const know = (tag, list, text) => {
    const known = tags.get(tag) ?? { list, texts: new Set() };
    known.texts.add(text);
    tags.set(tag, known);
    return text;
  };
  const textOfTag = (tag) => `Test, please ignore. ${code}-${tag}.`;
  const changed = (tag, list) => know(tag, list, `${textOfTag(tag)} Changed.`);
  const tagIn = (text) => new RegExp(`${code}-([a-z0-9]+)\\.`).exec(text)?.[1] ?? null;
  const sayFailed = (text) => {
    failed = true;
    say(text);
  };
  const sayOnce = (id, text) => {
    if (reported.has(id)) return;
    reported.add(id);
    sayFailed(`${text}: ${id}`);
  };

  /** Written down and said at once, so that a run that is killed leaves the ids. */
  const add = (id, item) => {
    made.set(id, { deleted: false, isTried: false, wasRead: false, proof: null, ...item });
    say(`made: ${item.network} ${item.kind} ${id}${item.key === null ? '' : ` (${item.key})`}`);
    return id;
  };
  /** An id that can be new: not the account's, not known, and not there before the run. */
  const newId = (value) => {
    const id = objectIdOf(value);
    const isKnown = [made, aliases, baseline, denied].some((ids) => ids.has(id));
    return id === null || id === config.page || id === config.ig || isKnown ? null : id;
  };
  /**
   * After a request that makes something public: the id its answer names. The key stays in `lost` until a
   * post is proven to be the one.
   */
  const claim = (res, network, value, tag, key = tag) => {
    if (!isMaybeMade(res)) return null;
    lost.set(key, { network });
    const id = newId(value);
    return id === null ? null : add(id, { network, kind: 'post', tag, key });
  };
  /** The same for a picture or a video, which nobody sees before it is published and no list shows. */
  const claimHidden = (res, kind, value, key = null) => {
    if (!isMaybeMade(res)) return null;
    const id = newId(value);
    if (id !== null) return add(id, { network: 'facebook', kind, tag: key, key });
    sayFailed(
      `an upload got no clear answer: an unpublished ${kind} of ours may remain on the Page`,
    );
    return null;
  };
  /** The other id of a Reel. One that is something else of ours, or was there before, is none. */
  const alias = (value) => {
    const id = newId(value);
    if (id !== null) aliases.add(id);
    return id;
  };

  // ---------- what is proven ours ----------
  /** A text with this run's code was read at the id. */
  const prove = (item, text) => {
    item.proof = 'ours';
    const tag = tagIn(text);
    if (tag === null || tag === item.tag) lost.delete(item.key);
    else {
      // The answer named another post of ours than the one it made, which is still to be found.
      lost.delete(tag);
      item.tag = tag;
      item.key = tag;
    }
  };
  /** The object with the fields Meta gives by itself; no list of fields, so nothing in it can be refused. */
  const readObject = (id, network) => ({
    ...own('GET', `/${id}`),
    ...(network === 'facebook' && id.startsWith(`${config.page}_`)
      ? {}
      : { account: accountFor(network).externalId }),
  });
  const isGone = (res) =>
    at(res.json, 'error', 'code') === 100 && at(res.json, 'error', 'error_subcode') === 33;
  /**
   * Reads what stands at an id that an answer named. Never the last word for Instagram, where only the list
   * gives the text. A picture has no text of ours: one with a name, or older than the run, is not ours. A
   * video has none before its finish: then it must be unpublished.
   */
  const examine = async (id, item) => {
    if (denied.has(id) || baseline.has(id)) item.proof = 'foreign';
    if (item.proof !== null) return item.proof;
    if (item.network === 'instagram') {
      await sweep('instagram', 'media');
      return item.proof;
    }
    const res = await exchange(readObject(id, 'facebook'), 'facebook');
    if (res.error !== null) return null;
    item.wasRead = true;
    if (item.kind === 'photo') {
      const time = timeOf(at(res.json, 'created_time'));
      const isOld = time !== 0 && time < startedAt - 60 * MINUTE;
      item.proof = isOld || isText(at(res.json, 'name')) ? 'foreign' : 'ours';
      return item.proof;
    }
    const member = item.kind === 'video' ? 'description' : 'message';
    let text = at(res.json, member);
    if (!isText(text)) {
      const asked = await exchange(own('GET', `/${id}`, { query: { fields: member } }), 'facebook');
      text = at(asked.json, member);
    }
    if (isText(text)) {
      if (text.includes(code)) prove(item, text);
      else item.proof = 'foreign';
      return item.proof;
    }
    if (item.kind !== 'video') return null;
    // Not remembered: once it is finished it has to show its text.
    const state = await exchange(OWN.fb_reel_ready(config, id), 'facebook');
    const isPublic = [undefined, 'public'].includes(reelState(state.json)?.state);
    return state.error === null && !isPublic ? 'ours' : null;
  };
  /**
   * The id when it is proven ours; null: it is left alone, and that is said. With a `key` it must be the
   * very post that request made: an answer can name another one of ours.
   */
  const ours = async (id, key = null) => {
    const item = made.get(id);
    if (item === undefined) return null;
    if ((await examine(id, item)) === 'ours') return key === null || item.key === key ? id : null;
    if (item.proof === 'foreign') {
      if (item.key !== null) lost.set(item.key, { network: item.network });
      sayOnce(id, 'an answer named what is not ours; it is left alone');
    }
    return null;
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
  const listOf = (network, files = []) => {
    if (network === 'instagram') return 'media';
    return files[0]?.kind === 'video' ? 'reels' : 'feed';
  };
  const planOf = (network, tag, more = {}) => ({
    account: accountFor(network),
    now: iso(),
    sentAt: null,
    language: 'en',
    text: know(tag, listOf(network, more.media), textOfTag(tag)),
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
  const prepare = async (network, t, tag, seen = () => {}) => {
    const wire = wireOf(network);
    let done = NOTHING_PREPARED;
    let waits = 0;
    for (let i = 0; i < 60; i += 1) {
      t.now = iso();
      const request = wire.prepare(t, done);
      if (request === null) return done;
      const res = await call(request, network);
      if (request.url.includes('/photos?')) claimHidden(res, 'photo', at(res.json, 'id'));
      if (request.url.includes('/video_reels?')) {
        if (claimHidden(res, 'video', at(res.json, 'video_id'), tag) === null && res.error === null)
          throw new Failed('not_new');
      }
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
    const id = isReel ? done.draftId : claim(res, network, at(res.json, 'id'), tag);
    if (said?.ok) {
      if (id !== null) t.externalId = id;
      for (const other of said.value.otherIds ?? []) alias(other);
    }
    return { request, res, said, id, at: t.sentAt };
  };

  /** The look of the wire, until it finds a post that is proven ours. Anything else than found is said. */
  const look = async (network, t, done, tag, seen = () => {}) => {
    const wire = wireOf(network);
    let stepName = null;
    let tries = 0;
    let entries = [];
    for (let i = 0; i < 40 && tries <= 5; i += 1) {
      t.now = iso();
      const res = await call(wire.look(t, done, stepName), network);
      seen(res);
      const said = res.r === null ? null : wire.readLook(res.r, t, done, stepName);
      if (!said?.ok) break;
      const found = said.value;
      if (found.state === 'published') {
        const id = await ours(found.externalId, tag);
        if (id === null) break;
        return id;
      }
      if (found.state === 'more') {
        stepName = found.step;
        continue;
      }
      if (found.state === 'candidates') {
        entries.push(...at(res.json, 'data'));
        if (found.next !== null) {
          stepName = found.next;
          continue;
        }
        const { shown } = weigh(network, listOf(network, t.media), entries);
        entries = [];
        for (const [id, item] of made) {
          if (item.key === tag && shown.has(id) && (await ours(id)) !== null) return id;
        }
      } else if (found.state !== 'not_yet' && found.state !== 'not_public') break;
      tries += 1;
      stepName = null;
      await pause(MINUTE);
    }
    sayFailed(`look for ${tag}: not found`);
    return null;
  };

  /** Publishes and looks: the id of the post once it is proven ours, else null. */
  const publish = async (network, t, done, tag, { seen, sendIt } = {}) => {
    const out_ = await publishOnly(network, t, done, tag, sendIt);
    // An id that is not ours is known before the look, which then goes by the text.
    if (out_.id !== null && network === 'facebook') await ours(out_.id);
    const id = await look(network, t, done, tag, seen);
    return { ...out_, id: id ?? (out_.id === null ? null : await ours(out_.id, tag)) };
  };

  const LISTS = {
    reels: {
      path: `/${config.page}/video_reels`,
      fields: 'id,description,updated_time',
      text: 'description',
      time: 'updated_time',
    },
    feed: {
      path: `/${config.page}/feed`,
      fields: FIELDS.facebook.feed.look,
      text: 'message',
      time: 'created_time',
    },
    media: {
      path: `/${config.ig}/media`,
      fields: FIELDS.instagram.media.look,
      text: 'caption',
      time: 'timestamp',
    },
  };

  /**
   * What the entries of a list say. The id Meta named goes before any text. An entry nobody named is ours
   * only when a request of its tag is `lost`, or was sent a second time, and it stands in the right list with
   * the whole text we sent, by our app and for our Page where Meta says so, and is the only such one. Every
   * other doubtful entry is said and never touched. `when`: 'before' anything was made, 'after' the
   * deletions, or between. Returns the ids shown and how many entries were taken for ours.
   */
  const weigh = (network, list, entries, when = 'between') => {
    const { text: textName, time: timeName } = LISTS[list];
    const shown = new Set();
    const found = new Map();
    for (const entry of entries) {
      const id = objectIdOf(at(entry, 'id'));
      const text = at(entry, textName);
      const time = timeOf(at(entry, timeName));
      const hasCode = isText(text) && text.includes(code);
      if (id === null) {
        const sign = `${list} ${isText(text) ? text : ''} ${time}`;
        if (when !== 'before' && !odd.has(sign))
          sayFailed(`the list of ${list} holds an entry without a usable id: check by hand`);
        odd.add(sign);
        continue;
      }
      shown.add(id);
      if (!hasCode && isText(text) && /tpo10-[0-9a-f]{10}-/.test(text))
        sayOnce(
          id,
          `${network}: a post of another run stands there and is left alone, delete it by hand`,
        );
      if (when === 'before') {
        baseline.add(id);
        continue;
      }
      if (baseline.has(id)) continue;
      const app = idOf(at(entry, 'application', 'id'));
      if (app !== null && app !== config.appId) denied.add(id);
      const item = made.get(id);
      if (item !== undefined || aliases.has(id)) {
        if (when === 'after' && (item === undefined || item.deleted))
          sayOnce(id, `${network}: still listed a minute after it was deleted, check by hand`);
        if (item === undefined || item.proof === 'foreign') continue;
        if (denied.has(id)) item.proof = 'foreign';
        else if (hasCode) prove(item, text);
        else if (isText(text) && item.proof === null) item.proof = 'foreign';
        continue;
      }
      if (reported.has(id)) continue;
      if (hasCode) {
        const tag = tagIn(text);
        const known = tags.get(tag);
        // The entry of a Reel in the feed goes with the Reel; after the deletions it must be gone.
        if (known?.list === 'reels' && list === 'feed' && when !== 'after') continue;
        const from = idOf(at(entry, 'from', 'id'));
        const isOurs =
          !denied.has(id) &&
          (from === null || from === config.page || network === 'instagram') &&
          known?.list === list &&
          known.texts.has(text.trim());
        if (isOurs) found.set(tag, [...(found.get(tag) ?? []), id]);
        else
          sayOnce(
            id,
            `${network}: an entry with this run's code is not proven ours and left alone`,
          );
      } else if (!baselineOf.has(list) && time !== 0 && time <= startedAt) {
        // Without the list from before the run only the time tells what is old.
      } else if (!isText(text)) {
        sayOnce(id, `${network}: a new entry without a text is left alone, check by hand`);
      } else {
        reported.add(id);
        say(`an entry without this run's code, newer than the start, is left alone: ${id}`);
      }
    }
    let added = 0;
    for (const [tag, ids] of found) {
      const isNamed = (key) => [...made.values()].some((i) => i.key === key && i.proof === null);
      const isMade = (key) => [...made.values()].some((i) => i.key === key && i.proof === 'ours');
      const second = seconds.get(tag);
      const keys = [
        ...(lost.has(tag) && !isMade(tag) ? [tag] : []),
        ...(second !== undefined && !isMade(second) ? [second] : []),
      ];
      // An id that Meta named for it is asked first.
      if (when !== 'after' && keys.some(isNamed)) continue;
      ids.forEach((id, i) => {
        if (ids.length > keys.length)
          sayOnce(id, `${network}: more entries than we made have our text; left alone`);
        else {
          add(id, { network, kind: list === 'reels' ? 'video' : 'post', tag, key: keys[i] });
          prove(made.get(id), textOfTag(tag));
          lost.delete(keys[i]);
          added += 1;
        }
      });
    }
    return { shown, added };
  };

  /**
   * The Page's Reels or feed, or the account's media, to the end: no order and no time is believed. A list
   * longer than what is read must have ended among what was there before the run, newest first. null: it
   * could not be read, which is said.
   */
  const sweep = async (network, list, when = 'between') => {
    const { path, fields, time } = LISTS[list];
    const entries = [];
    let after = null;
    let last = [];
    for (let page = 0; page < 20; page += 1) {
      const res = await exchange(
        own('GET', path, { query: { fields, limit: 50, after } }),
        network,
      );
      const read = res.error === null ? pageOf(res.json, after) : null;
      if (read === null) {
        sayFailed(
          `the list of ${list} cannot be read (${res.error?.code ?? 'unknown'}): check by hand`,
        );
        return null;
      }
      last = read.items;
      entries.push(...last);
      after = read.after;
      if (after === null) break;
    }
    const times = entries.map((entry) => timeOf(at(entry, time)));
    const isSorted = times.every((t, i) => t !== 0 && (i === 0 || times[i - 1] >= t));
    const isKnown =
      last.length > 0 && last.every((entry) => baseline.has(objectIdOf(at(entry, 'id'))));
    if (after === null) {
      if (when === 'before') baselineOf.add(list);
    } else if (when !== 'before' && !(isSorted && isKnown)) {
      sayFailed(`the list of ${list} goes on beyond what was read: check by hand`);
    }
    return weigh(network, list, entries, when);
  };
  /** After a second publishing: until a list shows the second post, `rounds` minutes at most. */
  const waitForSecond = async (network, list, key, rounds) => {
    let seen = null;
    for (let i = 0; i < rounds; i += 1) {
      await pause(MINUTE);
      seen = await sweep(network, list);
      if (seen === null) return null;
      if ([...made.values()].some((item) => item.key === key && item.proof === 'ours')) break;
    }
    return seen;
  };

  // ---------- Facebook ----------
  const facebookRun = async () => {
    let words = null;
    let wordsPlan = null;
    let picturesPost = null;
    let reel = null;

    await step('page', async () => {
      const res = await call(facebook.facts(account));
      heard('facts of the Page', res, (a) => facebook.readFacts(a, account));
      judge('fb_page_one', res, (json) => idOf(at(json, 'id')) === config.page);
    });
    await step('webhook fields', async () => {
      const res = await call(facebook.comments.fields.request(account));
      heard('webhook fields', res, (a) => facebook.comments.fields.read(a, config.appId, account));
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
      const done = await prepare('facebook', wordsPlan, 'words');
      words = (await publish('facebook', wordsPlan, done, 'words')).id;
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
      const request = facebook.edit(account, words, changed('words', 'feed'));
      must(await call(request));
    });
    await step('pictures', async () => {
      const t = planOf('facebook', 'pictures', { media: pictures(3) });
      const done = await prepare('facebook', t, 'pictures');
      picturesPost = (await publish('facebook', t, done, 'pictures')).id;
    });
    await step('mark on a change', async () => {
      need(picturesPost);
      const res = await call(OWN.fb_edit_ai(config, picturesPost));
      judge('fb_edit_ai', res, (json) => at(json, 'success') === true);
    });
    await step('mark on a picture', async () => {
      const res = await call(OWN.fb_photo_ai(config, config.picture));
      claimHidden(res, 'photo', at(res.json, 'id'));
      judge('fb_photo_ai', res, (json) => idOf(at(json, 'id')) !== null);
    });
    await step('mark on a post', async () => {
      const upload = await call(
        own('POST', `/${config.page}/photos`, { body: { url: config.picture, published: false } }),
      );
      const photo = need(claimHidden(upload, 'photo', at(upload.json, 'id')));
      const res = await call(
        OWN.fb_post_ai(config, { text: know('ai', 'feed', textOfTag('ai')), photo }),
      );
      claim(res, 'facebook', at(res.json, 'id'), 'ai');
      judge('fb_post_ai', res, (json) => objectIdOf(at(json, 'id')) !== null);
    });

    const unpublishedPost = async (key, tag, text) => {
      const res = await call(OWN[key](config, know(tag, 'feed', text)));
      const id = claim(res, 'facebook', at(res.json, 'id'), tag);
      return { res, id: id === null ? null : await ours(id, tag) };
    };
    const messageOfPost = async (id) => {
      const res = await call(own('GET', `/${id}`, { query: { fields: 'message' } }));
      return res.error === null ? at(res.json, 'message') : undefined;
    };
    const sameAsSent = async (key, tag, text, isSame) => {
      const { res, id } = await unpublishedPost(key, tag, text);
      if (res.error !== null) return judge(key, res, () => false);
      if (id === null) return unclear(key, 'not_proven');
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
      if (!Array.isArray(data)) {
        judge('fb_feed_fields', res, () => false);
        for (const key of ['fb_feed_unpublished', 'fb_feed_newest_first'])
          unclear(key, res.error?.code ?? 'unknown');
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
      if ((await sweep('facebook', 'reels')) === null) return unclear('fb_reel_twice', 'list');
      const { isFound, isShown, isOther, res } = await finishAgain('reel', reel);
      if (isShown === null) unclear('fb_reel_twice', 'list');
      else if (res.error !== null && res.error.class !== 'refused')
        unclear('fb_reel_twice', res.error.code);
      else if (isFound || isOther) answer('fb_reel_twice', 'no');
      else if (isShown || res.error !== null) answer('fb_reel_twice', 'yes');
      else unclear('fb_reel_twice', 'not_listed');
    });
    await step('figures', async () => {
      need(words);
      const request = facebook.figures.request(account, [words]);
      const wired = await call(request);
      heard('figures of a post', wired, (a) => facebook.figures.read(a, [words]));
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

  /** Each metric is asked alone, so one without an entry is one that was not answered. */
  const isEmpty = (res) => (at(res.json, 'data') ?? []).length === 0;
  const figuresValue = (results, id) => {
    const bad = results.find(({ res }) => res.error !== null);
    if (bad !== undefined) return judge('fb_figures_value', bad.res, () => false);
    if (results.some(({ res }) => isEmpty(res))) return unclear('fb_figures_value', 'empty');
    const said = results.flatMap(({ res }) => at(res.json, 'data'));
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
    const done = await prepare('facebook', t, tag, (request, res) => {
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
      if (reelState(res.json)?.state === 'public') throw new Failed('already_public');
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

  /**
   * A second finish of the same video. Its key stays in `lost` until the second Reel is found, or until a
   * list that shows the first one shows no second, minutes after Meta took the finish and named no other.
   */
  const finishAgain = async (tag, { videoId, postId, publishRequest }) => {
    const key = `${tag}-twice`;
    const res = await call(publishRequest);
    // After a refusal nothing explains a second one.
    if (isMaybeMade(res)) {
      seconds.set(tag, key);
      lost.set(key, { network: 'facebook' });
    }
    const named = objectIdOf(at(res.json, 'post_id'));
    // A draft has no post yet, so the first name that its publishing gives is no second one.
    const isFirst = tag === 'draft' && postId === null;
    const isOther = res.error === null && named !== null && named !== postId && !isFirst;
    if (alias(named) !== null && isOther) {
      say(`a second finish of ${tag} names another post: ${named}`);
    }
    const seen = await waitForSecond('facebook', 'reels', key, isMaybeMade(res) ? 5 : 1);
    const isFound = [...made.values()].some((item) => item.key === key);
    const isShown = seen === null ? null : seen.shown.has(videoId);
    if (res.error === null && !isOther && !isFound && isShown) lost.delete(key);
    return { isFound, isShown, isOther, res };
  };

  const reelRun = async (tag) => {
    const { t, done, videoId } = await reelUpload(tag);
    let status = null;
    const { id, res, request } = await publish('facebook', t, done, tag, {
      seen: (r) => {
        status = at(r.json, 'status', 'publishing_phase', 'publish_status') ?? status;
      },
    });
    judgeSaid('fb_reel_post_id', res, (json) => objectIdOf(at(json, 'post_id')) !== null);
    const named = objectIdOf(at(res.json, 'post_id'));
    const postId = aliases.has(named) ? named : null;
    if (status === null) unclear('fb_reel_public', 'unknown');
    else yesNo('fb_reel_public', status === 'published');
    return { videoId, postId, publishRequest: request, isPublic: id !== null };
  };

  const reelQuestions = async ({ videoId, postId }) => {
    await step('reel address', async () => {
      const res = await call(OWN.fb_reel_address(config, videoId));
      judge('fb_reel_address', res, (json) => typeof at(json, 'permalink_url') === 'string');
    });
    await step('reel text', async () => {
      const text = changed('reel', 'reels');
      const res = await call(facebook.edit(account, videoId, text));
      if (res.error !== null) return judge('fb_reel_edit', res, () => false);
      const read = await call(OWN.fb_reel_edit(config, videoId));
      if (read.error !== null) return unclear('fb_reel_edit', read.error.code);
      yesNo('fb_reel_edit', at(read.json, 'description') === text);
    });
    await step('reel figures', async () => {
      const wired = await call(facebook.figures.request(account, [videoId]));
      heard('figures of a Reel', wired, (a) => facebook.figures.read(a, [videoId]));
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
      if (results.some(isEmpty)) return unclear('fb_reel_as_post', 'empty');
      const said = results.flatMap((res) => at(res.json, 'data'));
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
    if (draft.error !== null) unclear('fb_reel_draft', draft.error.code);
    else {
      t.now = iso();
      const { isShown, res } = await finishAgain('draft', {
        videoId,
        postId: alias(at(draft.json, 'post_id')),
        publishRequest: facebook.publish(t, done, `${code}-draft`),
      });
      if (res.error !== null) judge('fb_reel_draft', res, () => false);
      else {
        const state = await call(OWN.fb_reel_ready(config, videoId));
        const status = at(state.json, 'status', 'publishing_phase', 'publish_status');
        if (status === 'published') answer('fb_reel_draft', 'yes');
        else unclear('fb_reel_draft', 'not_published');
      }
      if (isShown === null) unclear('fb_reel_draft', 'list');
      else return;
    }
    await sweep('facebook', 'reels');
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
      heard('comments', res, (a) => wire.list.read(a, account, post, under, null));
      return res;
    };
    const readComment = (id) =>
      call(wire.one.request(account, id)).then((res) => {
        heard('comment', res, (a) => wire.one.read(a, account, id));
        return res;
      });
    const answerTo = async (comment, tag) => {
      const res = await call(
        wire.answer.request(account, { post, comment }, `${textOfTag(tag)} @[${config.page}]`),
      );
      heard('answer to a comment', res, wire.answer.read);
      const id = objectIdOf(at(must(res).json, 'id'));
      if (id !== null) say(`made: facebook comment ${id} (${tag})`);
      return id;
    };

    /** A comment is answered or hidden only when it holds a text of this run. */
    const isOurComment = (res) => {
      const text = at(res.json, 'message');
      return res.error === null && isText(text) && text.includes(code);
    };

    await step('first comment', async () => {
      need(post);
      for (const tag of ['comment', 'comment2']) {
        const res = await call(firstComment.facebook(post, textOfTag(tag)));
        const id = need(objectIdOf(at(must(res).json, 'id')), 'no_id');
        say(`made: facebook comment ${id} (${tag})`);
        if (first === null) first = id;
        else newer = id;
        await pause(MINUTE / 12);
      }
      const numbers = first.split('_');
      yesNo('fb_comment_post', numbers.length === 2 && numbers[0] === post.split('_')[1]);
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
      if (!isOurComment(res)) {
        first = null;
        throw new Failed('not_ours');
      }
    });
    await step('answer to the comment', async () => {
      need(first);
      const id = need(await answerTo(first, 'answer'), 'no_id');
      if (!isOurComment(await readComment(id))) throw new Failed('not_ours');
      reply = id;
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
      judgeSaid('fb_comment_answer', res, (json) => at(json, 'parent', 'id') === first);
      judgeSaid('fb_comment_own', res, (json) => idOf(at(json, 'from', 'id')) === config.page);
      judgeSaid('fb_answer_mention', res, (json) =>
        String(at(json, 'message')).includes(`@[${config.page}]`),
      );
      need(reply2);
      judgeSaid(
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
      heard('limit of the account', res, (a) => instagram.readFacts(a, igAccount));
      judgeSaid(
        'ig_limit_fifty',
        res,
        (json) => at(json, 'data', 0, 'config', 'quota_total') === 50,
      );
    });

    /** `prepare` with what it shows of a container: finished and not published. */
    const prepareIg = (t, tag, seen = () => {}) =>
      prepare('instagram', t, tag, (request, res, said) => {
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
      const done = await prepareIg(t, 'picture', (request) => {
        if (request.method === 'POST') containerAt = now().getTime();
      });
      await pause(2 * MINUTE);
      const out_ = await publish('instagram', t, done, 'picture');
      picture = {
        t,
        done,
        id: out_.id,
        containerAt,
        publishedAt: Date.parse(out_.at),
        publishRequest: out_.request,
      };
    });
    await step('row', async () => {
      const t = planOf('instagram', 'row', { media: pictures(3) });
      const done = await prepareIg(t, 'row');
      await publish('instagram', t, done, 'row');
    });
    await step('instagram reel', async () => {
      const t = planOf('instagram', 'igreel', { media: video() });
      const done = await prepareIg(t, 'igreel');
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
      await publish('instagram', t, done, 'igreel', { sendIt: beside });
    });
    await step('publishing twice', async () => {
      need(picture?.id);
      if ((await sweep('instagram', 'media')) === null) return unclear('ig_publish_twice', 'list');
      const key = 'publish-twice';
      const res = await call(picture.publishRequest, 'instagram');
      if (isMaybeMade(res)) seconds.set('picture', key);
      claim(res, 'instagram', at(res.json, 'id'), 'picture', key);
      const seen = await waitForSecond('instagram', 'media', key, isMaybeMade(res) ? 3 : 1);
      if (seen === null) unclear('ig_publish_twice', 'list');
      else if (res.error !== null && res.error.class !== 'refused')
        unclear('ig_publish_twice', res.error.code);
      else yesNo('ig_publish_twice', res.error !== null);
    });
    await step('media list', async () => {
      need(picture?.id);
      const page = await call(OWN.ig_media_fields(config, { limit: 50 }), 'instagram');
      const data = at(page.json, 'data');
      if (page.error !== null || !Array.isArray(data)) {
        judge('ig_media_fields', page, () => false);
        for (const key of ['ig_media_newest_first', 'ig_media_time'])
          unclear(key, page.error?.code ?? 'unknown');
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
      if (res.error !== null) return unclear('ig_status_error', res.error.code);
      const draft = need(idOf(at(res.json, 'id')), 'no_id');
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
      heard('figures of a picture', res, (a) => instagram.figures.read(a, [picture.id]));
      must(res);
    });
    say("instagram: hide is not called: the comment is the account's own, which Meta always shows");
    igUse.isWhole = Boolean(picture?.id);
  };
  /** Asked after the deletions: they are requests too, and Meta's page wants a person's token for them. */
  const pageToken = () => {
    if (igUse.refused > 0) return answer('ig_page_token', 'no');
    if (!igUse.isWhole) return unclear('ig_page_token', 'not_tried');
    const isAllDeleted = [...made.values()].every((i) => i.network !== 'instagram' || i.deleted);
    if (isAllDeleted) answer('ig_page_token', 'yes');
    else unclear('ig_page_token', 'not_deleted');
  };

  const instagramComments = async (medium) => {
    const wire = instagram.comments;
    const list = async (under) => {
      const res = await call(wire.list.request(igAccount, medium, under, null), 'instagram');
      heard('comments', res, (a) => wire.list.read(a, igAccount, medium, under, null));
      return res;
    };
    const made_ = [];
    for (const tag of ['igcomment', 'igcomment2']) {
      const res = await call(firstComment.instagram(medium, textOfTag(tag)), 'instagram');
      made_.push(need(idOf(at(must(res).json, 'id')), 'no_id'));
      say(`made: instagram comment ${made_.at(-1)} (${tag})`);
      await pause(MINUTE / 12);
    }
    const [first] = made_;
    // It is answered only when it holds a text of this run.
    const read = must(await call(wire.one.request(igAccount, first), 'instagram'));
    if (!String(at(read.json, 'text')).includes(code)) throw new Failed('not_ours');
    const replies = [];
    for (const tag of ['iganswer', 'iganswer2']) {
      const res = await call(
        wire.answer.request(igAccount, { post: medium, comment: first }, textOfTag(tag)),
        'instagram',
      );
      heard('answer to a comment', res, wire.answer.read);
      replies.push(need(idOf(at(must(res).json, 'id')), 'no_id'));
      say(`made: instagram comment ${replies.at(-1)} (${tag})`);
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
    if (below.error !== null) unclear('ig_replies_newest_first', below.error.code);
    else if (!replies.every((id) => ids.includes(id)))
      unclear('ig_replies_newest_first', 'not_listed');
    else yesNo('ig_replies_newest_first', ids.indexOf(replies[1]) < ids.indexOf(replies[0]));
    const res = await call(wire.one.request(igAccount, replies[0]), 'instagram');
    heard('comment', res, (a) => wire.one.read(a, igAccount, replies[0]));
    judgeSaid(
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
  const twice = async (key, request, network) => {
    const res = await exchange(request, network);
    // A limit or a trouble that passes says nothing of a second delete.
    if (res.error !== null && res.error.class !== 'refused')
      return answer(key, 'unclear', res.error.code, numbersOf(res));
    answer(key, isGone(res) ? 'yes' : 'no', undefined, numbersOf(res));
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
    const wasUnclear = res.error?.class === 'unclear';
    if (wasUnclear || res.error?.class === 'later') {
      await sleep(MINUTE);
      res = await exchange(request, item.network);
    }
    item.deleted = res.error === null;
    // 100/33 alone can be a missing right. What this token read before and reads no more is gone: by a first
    // delete whose answer was lost, or a picture with its post.
    if (isGone(res) && item.wasRead)
      item.deleted = isGone(await exchange(readObject(id, item.network), item.network));
    // The first delete may have gone through: then this refusal is that of a second one.
    return { res, request, isSecond: wasUnclear && isGone(res) };
  };

  const measure = async (item, { res, request, isSecond }) => {
    const isDone = (json) => at(json, 'success') === true;
    const ask = (key) => (isSecond ? unclear(key, 'lost') : judge(key, res, isDone));
    if (item.key === 'words') {
      ask('fb_remove_ours');
      if (res.error === null) unclear('fb_remove_refused', 'not_refused');
      else if (isSecond) unclear('fb_remove_refused', 'lost');
      else if (res.error.class !== 'refused')
        answer('fb_remove_refused', 'unclear', res.error.code, numbersOf(res));
      else {
        const c = at(res.json, 'error', 'code');
        const is = c === 10 || (Number.isSafeInteger(c) && c >= 200 && c <= 299);
        answer('fb_remove_refused', is ? 'yes' : 'no', undefined, numbersOf(res));
      }
      if (res.error === null && !interrupted()) await twice('fb_remove_twice', request, 'facebook');
    }
    if (item.key === 'reel') ask('fb_reel_remove');
    if (item.key === 'picture' && res.error === null && !interrupted()) {
      await twice('ig_remove_twice', request, 'instagram');
    }
  };

  /** All in `made` that is proven ours and was not deleted yet: posts first, then the pictures they held. */
  const removeAll = async () => {
    const items = [...made]
      .filter(([, item]) => !item.isTried)
      .sort(([, a], [, b]) => Number(a.kind === 'photo') - Number(b.kind === 'photo'));
    for (const [id, item] of items) {
      const state = await examine(id, item);
      // What is foreign was said and stays; what is not known stays, and is asked again in the next round.
      if (state === 'foreign') await ours(id);
      if (state !== 'ours') continue;
      item.isTried = true;
      item.wasRead ||= (await exchange(readObject(id, item.network), item.network)).error === null;
      try {
        const removed = await remove(id, item);
        if (removed.res !== null) await measure(item, removed);
      } catch {
        failed = true;
      }
      if (!item.deleted) {
        failed = true;
        say(`could not delete: ${item.network} ${item.kind} ${id}`);
      }
    }
  };

  const lists = [
    ...(config.withFacebook
      ? [
          ['facebook', 'reels'],
          ['facebook', 'feed'],
        ]
      : []),
    ...(config.withInstagram ? [['instagram', 'media']] : []),
  ];
  const cleanUp = async () => {
    for (let round = 0; round < 3; round += 1) {
      for (const [network, list] of lists) await sweep(network, list);
      const states = [];
      for (const [id, item] of made) states.push(await examine(id, item));
      if (lost.size === 0 && !states.includes(null)) break;
      if (round < 2) await sleep(MINUTE);
    }
    await removeAll();
    // A list can lag behind, and an answer is no proof: what came late is deleted, what stayed is said.
    if (made.size > 0) {
      await sleep(MINUTE);
      for (const [network, list] of lists) await sweep(network, list, 'after');
      await removeAll();
    }
    for (const [id, item] of made) {
      if (!item.isTried && item.proof !== 'foreign')
        sayFailed(`could not delete, not proven ours: ${item.network} ${item.kind} ${id}`);
    }
    for (const [key, { network }] of lost)
      sayFailed(
        `no clear answer and not found: ${network} ${key}; look for the code ${code} by hand`,
      );
  };

  say(`run code ${code}`);
  try {
    for (const [network, list] of lists) await sweep(network, list, 'before');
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
  if (config.withInstagram) pageToken();
  for (const key of QUESTIONS) {
    const { value, why, numbers } = answers.get(key) ?? { value: 'unclear', why: 'not_tried' };
    const reason = value === 'unclear' ? ` (${why})` : '';
    line(`question ${key}: ${value}${reason}${numbers === undefined ? '' : ` ${numbers}`}`);
  }
  return failed ? 1 : 0;
}

const isText = (x) => typeof x === 'string' && x.trim() !== '';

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
