// node tools/posts/live-linkedin.mjs [--yes=<number> --part=1|2]: the wire of @erp/posts-wire-linkedin
// against a page of our own at LinkedIn (12.TPO-8 of docs/HUMAN_TODO.md). Posts are made in public. Every
// one begins `Test, please ignore`, carries the code of the run and is deleted again.
//
//   no --yes          lists what would be done, how many calls it needs at most and which variables are
//                     missing; sends nothing
//   --yes=<number>    the number of the page, the same as in POSTS_LIVE_LINKEDIN_ORGANIZATION_ID; only then,
//   --part=1|2        and only with a part, anything is sent. Part 1: texts, forms, pictures, a video,
//                     states, looks, change and delete. Part 2: comments, notices, names, accounts, figures.
//
// Before a run these must be true:
//   - LinkedIn has approved our application for the Community Management API;
//   - the page is one of our own, made for this, WITHOUT FOLLOWERS;
//   - the token is of a fresh sign-in of an administrator of that page.
// An application in development has 100 calls a day for a member, reset at midnight UTC. So each part has a
// day of its own, and nothing else uses the application on that day. A part takes up to about 40 minutes.
//
// Variables of this tool, not of the app (so they are not in .env.example):
//   POSTS_LIVE_LINKEDIN_ORGANIZATION_ID   the number of the page, digits only
//   POSTS_LIVE_LINKEDIN_TOKEN             the access token
//   POSTS_LIVE_LINKEDIN_PICTURE           path of a JPEG, at most 6,291,456 bytes
//   POSTS_LIVE_LINKEDIN_VIDEO             path of an MP4 of 5 to 20 MB and at least three seconds
//
// The questions are those marked `(live tool)` in docs/research/posting-linkedin.md, "For the live check";
// `live-linkedin-questions.mjs` has them, one line `question <key>: yes | no | unclear (<code>)` each. Those
// marked `(by hand)` there are not asked here: they need a second person, a public webhook or weeks.
//
// Exit code: 0 when nothing of the run stands on the page, also when the run ended early (then questions
// are `not_tried`); 1 when a post of the run may stand there or appear, or the tool itself failed; 2 when
// nothing was made because of the arguments, the variables or the page. No token, upload address, name of a
// person or text of LinkedIn's is printed, but for the name of the page.
import { randomInt } from 'node:crypto';
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NO_ACCOUNT_FACTS, NOTHING_PREPARED } from '../../packages/posts/src/index.ts';
import { isReadable } from '../../packages/posts-wire-linkedin/src/errors.ts';
import {
  commentOf,
  isPostUrn,
  organizationUrn,
} from '../../packages/posts-wire-linkedin/src/ids.ts';
import { linkedin } from '../../packages/posts-wire-linkedin/src/index.ts';
import { readJson } from '../../packages/posts-wire-linkedin/src/json.ts';
import { mayBeBy } from '../../packages/posts-wire-linkedin/src/look.ts';
import { at } from '../../packages/posts-wire-linkedin/src/read.ts';
import { get, list, post, value } from '../../packages/posts-wire-linkedin/src/request.ts';
import { tieToStop } from './live-google.mjs';
import { answersOf, callsOf, stepsOf, TABLE } from './live-linkedin-questions.mjs';

/** The questions of the research page that this tool asks, in its order. */
export const QUESTIONS = Object.keys(TABLE);

const PREFIX = 'POSTS_LIVE_LINKEDIN_';
const VARIABLES = ['ORGANIZATION_ID', 'TOKEN', 'PICTURE', 'VIDEO'].map((name) => PREFIX + name);
const USAGE = 'node tools/posts/live-linkedin.mjs [--yes=<number of the page> --part=1|2]';
const CODE = /^[a-z0-9]{8}$/;
const PARTS = ['1', '2'];

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const ANSWER_WITHIN = MINUTE;
/** Calls a day that LinkedIn gives a member while the application is in development. */
const MOST_CALLS = 100;
/** Kept for the end: so many deletes for each post, and so many calls for the lists. */
const DELETES = 2;
const LISTS = 10;
/** Before the first post: the roles, the names and the facts of the page. */
const FIRST_CALLS = 3;
/** After a post: one look at once, then so many more. */
const LOOKS_AGAIN = 5;
const BETWEEN_LOOKS = 30 * SECOND;
const VIDEO_QUESTIONS = 10;
const PICTURE_QUESTIONS = 5;
const MOST_PAGES = 5;
/** So often a delete that is told to wait is tried again. */
const DELETES_AGAIN = 3;
/** So often the end deletes and reads the list twice; with the first list that is seven calls. */
const ROUNDS = 3;
const MOST_PICTURE = 6_291_456;
const VIDEO_BYTES = [5_000_000, 20 * 1_048_576];

/** The wire's own request for another piece of the same list. */
const cutOf = (request, start, count) => ({
  ...request,
  url: request.url
    .replace(/([?&]count=)\d+/, `$1${count}`)
    .replace(/([?&]start=)\d+/, `$1${start}`),
});

/**
 * The requests of this tool that the wire does not write, by name. `accountOf` may not know them, so the tool
 * compares whom they name itself (`namesUsAlone`).
 */
const OWN_REQUESTS = {
  /** The wire only answers comments that are there. */
  first_comment: ({ organization }, target, text) =>
    post(['rest', 'socialActions', value(target), 'comments'], {
      actor: organization,
      object: target,
      message: { text },
    }),
  comments_page: ({ account }, target, start, count) =>
    cutOf(linkedin.comments.list.request(account, target, null, null), start, count),
  notices_page: ({ account }, since, start, count) =>
    cutOf(linkedin.comments.notices.request(account, since, null), start, count),
  notices_without_time: ({ account }, since) => {
    const request = linkedin.comments.notices.request(account, since, null);
    return { ...request, url: request.url.replace(/&timeRange=\([^)]*\)/, '') };
  },
  lookup_unknown: (_page, number) =>
    get(['rest', 'organizationsLookup'], { ids: list([value(number)]) }),
  figures_many: ({ organization }, shares) =>
    get(['rest', 'organizationalEntityShareStatistics'], {
      q: value('organizationalEntity'),
      organizationalEntity: value(organization),
      shares: list(shares.map(value)),
    }),
  picture_invalid: () => get(['rest', 'images', value('urn:li:image:0')], {}),
};

/** Ends the making; `code` is one of ours. */
class Halt extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const codeOf = (error) => (error instanceof Halt ? error.code : 'tool_error');

const isAnswer = (x) =>
  typeof x === 'object' &&
  x !== null &&
  Number.isInteger(x.status) &&
  typeof x.headers === 'object' &&
  x.headers !== null &&
  x.body instanceof Uint8Array;

/** Every line passes here: neither the token nor a path of a file nor any address gets out. */
function scrubberOf(env) {
  const secrets = ['TOKEN', 'PICTURE', 'VIDEO']
    .map((name) => env[PREFIX + name])
    .filter((secret) => typeof secret === 'string' && secret.length > 3)
    .flatMap((secret) => [secret, encodeURIComponent(secret)]);
  return (line) => {
    let clean = String(line);
    for (const secret of secrets) clean = clean.replaceAll(secret, '[hidden]');
    return clean.replace(/https?:\/\/\S+/gi, '[an address]');
  };
}
/** Prints cleaned lines. A closed output must not keep the end from deleting. */
function printerOf(say, env) {
  const scrub = scrubberOf(env);
  return (line) => {
    try {
      say(scrub(line));
    } catch {
      // Nobody is there to read it.
    }
  };
}

/** The value of `--yes` (`null`: not there) and the part; null for anything else. Never what was typed. */
function askedFor(args) {
  const found = new Map();
  for (const arg of args) {
    const [, name, , said = ''] = /^--(yes|part)(=(.*))?$/s.exec(String(arg)) ?? [];
    if (name === undefined || found.has(name)) return null;
    found.set(name, said);
  }
  const part = found.get('part') ?? null;
  if (part !== null && !PARTS.includes(part)) return null;
  return { yes: found.get('yes') ?? null, part };
}

/** Bytes `from` to `to` of a file; throws when they are not all there. */
function bytesOf(path, from, to) {
  const file = openSync(path, 'r');
  try {
    const bytes = new Uint8Array(to - from);
    let done = 0;
    while (done < bytes.length) {
      const read = readSync(file, bytes, done, bytes.length - done, from + done);
      if (read === 0) throw new Error('the file is too short');
      done += read;
    }
    return bytes;
  } finally {
    closeSync(file);
  }
}

/** How many bytes the file has, or null when it cannot be read or `fits` says no. */
function sizeOf(path, [least, most], fits) {
  try {
    const { size } = statSync(path);
    return size >= least && size <= most && fits(bytesOf(path, 0, 12)) ? size : null;
  } catch {
    return null;
  }
}
const isJpeg = ([a, b, c]) => a === 0xff && b === 0xd8 && c === 0xff;
const isMp4 = (bytes) => new TextDecoder('latin1').decode(bytes.subarray(4, 8)) === 'ftyp';

/** The sizes of the two files, and the names of the variables whose value cannot be used. */
function usableOf(env) {
  const picture = sizeOf(env[`${PREFIX}PICTURE`], [12, MOST_PICTURE], isJpeg);
  const video = sizeOf(env[`${PREFIX}VIDEO`], VIDEO_BYTES, isMp4);
  const bad = [];
  if (!/^\d{1,25}$/.test(env[`${PREFIX}ORGANIZATION_ID`])) bad.push(`${PREFIX}ORGANIZATION_ID`);
  // `fetch` puts a header it cannot send, token and all, into its error.
  if (!/^[\x21-\x7e]+$/.test(env[`${PREFIX}TOKEN`])) bad.push(`${PREFIX}TOKEN`);
  if (picture === null) bad.push(`${PREFIX}PICTURE`);
  if (video === null) bad.push(`${PREFIX}VIDEO`);
  return { bad, sizes: { picture, video } };
}

/** Whom address and body name as the one acted for, at any depth. */
function namedIn({ url, body }) {
  const names = ['author', 'actor', 'owner', 'organizationalEntity'];
  const holders = [Object.fromEntries(new URL(url).searchParams)];
  if (body !== undefined) holders.push(JSON.parse(body));
  // The list grows while it is walked.
  for (const holder of holders) {
    if (typeof holder !== 'object' || holder === null) continue;
    for (const inner of Object.values(holder)) holders.push(inner);
  }
  return holders.flatMap((x) => names.map((name) => at(x, name))).filter((x) => x !== undefined);
}

/** One run: what it remembers of its posts and calls, and the steps that share it. */
function runOf({ send, env, sizes, now, sleep, print, code, stop, part }) {
  const externalId = env[`${PREFIX}ORGANIZATION_ID`];
  const account = { externalId, parentExternalId: null, facts: NO_ACCOUNT_FACTS };
  const organization = organizationUrn(externalId);
  const page = { account, organization };
  const time = () => now().getTime();
  const start = now().toISOString();
  const OURS = `Test, please ignore. Code ${code}, `;
  const words = (n) => `${OURS}post ${n}.`;
  const NUMBER = new RegExp(`Code ${code}, post (\\d{1,3})\\.`);
  const stopped = new Promise((done) => {
    if (stop.aborted) done();
    else stop.addEventListener('abort', () => done(), { once: true });
  });

  const state = {
    calls: 0,
    ending: false,
    /** Why nothing more is made; null while things are. */
    halted: null,
    /** The tool itself went wrong. */
    failed: false,
    /** Whether the list has ever shown a post of this run: else no lost one could be found. */
    isListed: false,
    /** By id, every post of this run: its number in the text, and whether it is known to be deleted. */
    posts: new Map(),
    /** Sent, and neither an id nor a readable refusal came back, nor did a list show it: `{ n }`. */
    open: [],
    /** The numbers at the end of the URNs of this run's comments. */
    comments: new Set(),
  };
  /** What the answers said, for the questions. */
  const got = { code, organization, start, sizes, errors: [], rolePages: [] };
  got.persons = new Set();
  got.commentIds = new Set();

  const halt = (why) => {
    if (why === 'tool_error' || why === 'foreign_request') state.failed = true;
    if (state.ending || state.halted !== null) return;
    state.halted = why;
    print(`nothing more is made (${why})`);
  };
  const reserve = () => DELETES * (state.posts.size + state.open.length) + LISTS;
  /** Calls the making may still use. */
  const left = () => MOST_CALLS - state.calls - reserve();
  /** A wait of the making, which `stop` ends. */
  const wait = (ms) => Promise.race([sleep(ms), stopped]);

  // ---------- the only way out ----------

  /** A write goes to a post or a comment of this run only, and with words of this run only. */
  function touchesOurs({ url, body }) {
    const [, resource, name, below, ...more] = new URL(url).pathname.slice(1).split('/');
    const json = body === undefined ? undefined : JSON.parse(body);
    const isOurs = (text) => typeof text === 'string' && text.startsWith(OURS);
    const id = name === undefined ? undefined : decodeURIComponent(name);
    if (more.length > 0) return false;
    if (resource === 'posts' && below === undefined) {
      if (id === undefined) return isOurs(at(json, 'commentary'));
      if (!state.posts.has(id)) return false;
      return json === undefined || isOurs(at(json, 'patch', '$set', 'commentary'));
    }
    if (resource === 'socialActions' && below === 'comments') {
      const isKnown = state.posts.has(id) || state.comments.has(commentOf(id)?.id);
      return isKnown && isOurs(at(json, 'message', 'text'));
    }
    // A file nobody sees.
    return (resource === 'images' || resource === 'videos') && id === undefined;
  }

  /** Whether a request may go: it acts for the page that was given, and for nobody else. */
  function isAllowed(request, as, done) {
    const { protocol, host, pathname } = new URL(request.url);
    const named = linkedin.accountOf(request);
    if (protocol !== 'https:') return false;
    if (as === 'upload') {
      const isHandedOut = done?.addresses[request.uploadOf] === request.url;
      return isHandedOut && named === null && linkedin.uploadHosts.includes(host);
    }
    if (!linkedin.hosts.includes(host) || request.uploadOf !== undefined) return false;
    if (as === 'accounts') {
      const isList = ['/rest/organizationAcls', '/rest/organizationsLookup'].includes(pathname);
      return isList && named === null && request.method === 'GET';
    }
    if (Object.hasOwn(OWN_REQUESTS, as)) {
      const names = namedIn(request);
      const isUs = names.every((name) => name === organization);
      if (!isUs || (named !== null && named !== externalId)) return false;
      if (request.method !== 'GET' && names.length === 0) return false;
    } else if (named !== externalId) return false;
    return request.method === 'GET' || touchesOurs(request);
  }

  /** The answer, or null for none, whatever `send` does. Nothing of what it throws is kept. */
  async function answerTo(request) {
    try {
      let isSettled = false;
      const wasStopped = stop.aborted;
      const sent = Promise.resolve(send(request)).finally(() => {
        isSettled = true;
      });
      // A request under way when `stop` comes is waited for, but not for ever. `send` ends the others.
      const told = await (wasStopped
        ? sent
        : Promise.race([
            sent,
            stopped.then(() => (isSettled ? null : sleep(ANSWER_WITHIN))).then(() => null),
          ]));
      return isAnswer(told) ? told : null;
    } catch {
      return null;
    }
  }

  /**
   * One request. `as`: `wire`, `accounts`, `upload` (with `done`, which has its address) or a name of
   * `OWN_REQUESTS`. `makes`: the entry of `state.open` for a request that makes a post. While things are
   * made it throws a `Halt` in the place of sending once there is a reason to stop.
   */
  async function ask(request, { as = 'wire', done = null, makes = null } = {}) {
    let isFine = false;
    try {
      isFine = isAllowed(request, as, done);
    } catch {
      // Two accounts in one request, or a body nobody can read.
    }
    if (!isFine) {
      halt('foreign_request');
      throw new Halt('foreign_request');
    }
    const isCounted = as !== 'upload';
    if (!state.ending) {
      if (stop.aborted) halt('stopped');
      const needs = (isCounted ? 1 : 0) + (makes === null ? 0 : DELETES);
      if (left() < needs) halt('calls');
      if (state.halted !== null) throw new Halt(state.halted);
    }
    if (isCounted) state.calls += 1;
    // Before it is sent: whatever goes wrong now, the post may stand there.
    if (makes !== null) state.open.push(makes);
    const response = await answerTo(request);
    if (response === null) return null;
    const { status } = response;
    if (status >= 400 && status < 500) got.errors.push(response);
    if (status === 429) halt('rate');
    else if (linkedin.errorOf(response, request)?.class === 'sign_in') halt('signed_out');
    return response;
  }
  const askOwn = (name, ...of) => ask(OWN_REQUESTS[name](page, ...of), { as: name });

  // ---------- posts ----------

  const planOf = (more = {}) => ({
    account,
    now: now().toISOString(),
    sentAt: null,
    language: 'en',
    text: '',
    title: null,
    link: null,
    externalId: null,
    linkCode: code,
    appId: null,
    media: [],
    options: {},
    ...more,
  });
  /** `picture` or `video`: the name of the file that `send` reads. The wire does not look at the edges. */
  const fileOf = (kind) => ({
    mediaId: kind,
    kind,
    format: kind === 'video' ? 'mp4' : 'jpeg',
    width: 1080,
    height: 1080,
    bytes: sizes[kind],
    seconds: null,
    alt: 'Test, please ignore',
    ai: false,
    url: null,
  });

  /** A post of this run that a list showed: known from now on, and the one that was missing if it is it. */
  function remember(id, n) {
    if (state.posts.has(id)) return;
    state.posts.set(id, { n, isGone: false, why: null, waits: 0 });
    const place = state.open.findIndex((one) => one.n === n);
    if (place >= 0) state.open.splice(place, 1);
  }

  /** What shows the code, in whatever state, also on a page that the wire does not believe. */
  function scan(response, shown) {
    let strange = 0;
    const entries = response.status === 200 ? at(readJson(response.body), 'elements') : null;
    for (const entry of Array.isArray(entries) ? entries : []) {
      const commentary = at(entry, 'commentary');
      if (typeof commentary !== 'string' || !commentary.includes(code)) continue;
      const id = at(entry, 'id');
      if (!isPostUrn(id) || !mayBeBy(at(entry, 'author'), externalId)) {
        strange += 1;
        continue;
      }
      shown.set(id, entry);
      remember(id, Number(NUMBER.exec(commentary)?.[1] ?? 0));
    }
    return strange;
  }

  /**
   * The posts of the page back to the start of the run. `shown`: the raw entries with the code, by id;
   * `entries`: what the wire reads; `strange`: entries with the code that the tool cannot delete.
   */
  async function readList() {
    const plan = planOf({ sentAt: start });
    const told = { isReadable: false, why: null, shown: new Map(), entries: new Map(), strange: 0 };
    let step = null;
    for (let i = 0; i < MOST_PAGES; i++) {
      const response = await ask(linkedin.look(plan, NOTHING_PREPARED, step));
      if (response === null) return { ...told, why: 'lost' };
      told.strange += scan(response, told.shown);
      const said = linkedin.readLook(response, plan, NOTHING_PREPARED, step);
      if (!said.ok) return { ...told, why: said.error.code };
      if (said.value.state !== 'candidates') return { ...told, why: 'unclear' };
      for (const entry of said.value.posts) told.entries.set(entry.externalId, entry);
      step = said.value.next;
      if (step === null) return { ...told, isReadable: true };
    }
    return { ...told, why: 'too_long' };
  }

  /** The post in the list of the page: what the wire reads of it, or null. At most `most` lists. */
  async function findInList(id, most) {
    for (let i = 0; ; i++) {
      const entry = (await readList()).entries.get(id);
      if (entry !== undefined) {
        state.isListed = true;
        return entry;
      }
      if (i + 1 >= most) return null;
      await wait(BETWEEN_LOOKS);
    }
  }

  async function lookAt(id) {
    const plan = planOf({ externalId: id });
    const response = await ask(linkedin.look(plan, NOTHING_PREPARED, null));
    const said = response && linkedin.readLook(response, plan, NOTHING_PREPARED, null);
    const raw = said?.ok ? readJson(response.body) : undefined;
    return { response, state: said?.ok ? said.value.state : null, raw };
  }
  const isSettled = (look) => look.state === 'published' || look.state === 'refused';
  /** One look at once (`first`) and then more until the post is public or refused; `last` is the last one. */
  async function settle(id, note) {
    note.first = await lookAt(id);
    note.last = note.first;
    for (let i = 0; i < LOOKS_AGAIN && !isSettled(note.last); i++) {
      await wait(BETWEEN_LOOKS);
      note.last = await lookAt(id);
    }
  }

  /** Goes to `prepare` null. `watch` sees each answer, null for none; `until` ends it before the request it says yes to. */
  async function prepare(plan, { watch, until } = {}) {
    let done = NOTHING_PREPARED;
    const most = plan.media[0]?.kind === 'video' ? VIDEO_QUESTIONS : PICTURE_QUESTIONS;
    for (let questions = 0; ; ) {
      const request = linkedin.prepare(plan, done);
      if (request === null || until?.(request)) return { done, why: null };
      const as = request.uploadOf === undefined ? 'wire' : 'upload';
      const response = await ask(request, { as, done });
      watch?.(request, response);
      if (response === null) return { done: null, why: 'lost' };
      const said = linkedin.readPrepare(response, plan, done);
      if (!said.ok) return { done: null, why: said.error.code };
      if (said.value.kind === 'prepared') done = said.value;
      else {
        questions += 1;
        if (questions >= most) return { done: null, why: 'not_ready' };
        await wait(plan.media[0]?.kind === 'video' ? BETWEEN_LOOKS : said.value.ms);
      }
    }
  }

  /**
   * Sends one post, the `n`th text of the run. `made` with its id, also where only a list showed it
   * (`isLost`); `refused` by a readable answer; else `lost`, and the making ends: it may still appear.
   */
  async function create(plan, n, done = NOTHING_PREPARED) {
    const before = new Set(state.posts.keys());
    const entry = { n };
    const response = await ask(linkedin.publish(plan, done, 'live'), { makes: entry });
    const close = () => {
      state.open = state.open.filter((one) => one !== entry);
    };
    const said = response && linkedin.readPublish(response, plan, done);
    if (said?.ok) {
      close();
      remember(said.value.externalId, n);
      return { kind: 'made', id: said.value.externalId, response, isLost: false };
    }
    // No text is sent twice but for the one question about it, so a readable 422 is a refusal here.
    const isRefused =
      said &&
      (['refused', 'later', 'sign_in'].includes(said.error.class) ||
        (response.status === 422 && isReadable(response)));
    if (isRefused) {
      close();
      return { kind: 'refused', why: said.error.code, response };
    }
    print(`post ${n}: no clear answer, the list of the page is read`);
    for (let i = 0; ; i++) {
      await readList();
      if (!state.open.includes(entry)) {
        const id = [...state.posts].find(([one, { n: own }]) => own === n && !before.has(one))?.[0];
        return { kind: 'made', id, response, isLost: true };
      }
      if (i >= LOOKS_AGAIN) break;
      await wait(BETWEEN_LOOKS);
    }
    halt('lost');
    return { kind: 'lost', why: 'lost', response };
  }

  /** A change, answered by the wire's `errorOf`. */
  async function edit(id, text) {
    const request = linkedin.edit(account, id, text);
    const response = await ask(request);
    return {
      response,
      why: response === null ? 'lost' : (linkedin.errorOf(response, request)?.code ?? null),
    };
  }

  /** Deletes one post; what became of it stands in `state.posts`. */
  async function remove(id) {
    const known = state.posts.get(id);
    const wasGone = known.isGone;
    known.why = 'lost';
    const request = linkedin.remove(account, id);
    const response = await ask(request);
    if (response === null) return null;
    const error = linkedin.errorOf(response, request);
    // Whatever a second delete is answered, the first one was done; the list has the last word.
    known.isGone = error === null || wasGone;
    known.why = error?.code ?? null;
    return response;
  }

  // ---------- the end ----------

  const standing = () => [...state.posts].filter(([, one]) => !one.isGone).map(([id]) => id);

  /** One delete each; those told to wait are tried again a minute later. */
  async function removeAll(ids) {
    for (let left = ids; left.length > 0; ) {
      const later = [];
      for (const id of left) {
        const known = state.posts.get(id);
        let response = null;
        try {
          response = await remove(id);
        } catch (error) {
          known.why = codeOf(error);
        }
        if (response?.status !== 429) continue;
        known.waits += 1;
        if (known.waits <= DELETES_AGAIN) later.push(id);
      }
      if (later.length > 0) {
        print(`${later.length} deletes are asked again in 60 seconds`);
        await sleep(MINUTE);
      }
      left = later;
    }
  }

  async function lastList() {
    try {
      return await readList();
    } catch (error) {
      halt(codeOf(error));
      return { isReadable: false, why: codeOf(error), shown: new Map(), strange: 0 };
    }
  }

  /** Deletes everything of this run and looks whether it is gone. True when nothing is left to say. */
  async function end() {
    state.ending = true;
    await lastList();
    let list;
    for (let round = 1; ; round++) {
      await removeAll(standing());
      await lastList();
      await sleep(MINUTE);
      list = await lastList();
      // Deleted, it was said, and it stands there still.
      for (const id of list.shown.keys()) {
        const known = state.posts.get(id);
        if (known.isGone) Object.assign(known, { isGone: false, why: 'still_there' });
      }
      const isClean =
        list.isReadable && list.strange === 0 && standing().length + state.open.length === 0;
      if (isClean) {
        print(`nothing of this run stands on the page (code ${code})`);
        return true;
      }
      if (round >= ROUNDS) break;
    }
    // Tried once more, and named all the same: no list proves any longer that they are gone.
    const doubted = standing();
    await removeAll(doubted);
    for (const id of doubted) {
      print(
        `a post may still stand: ${id} code ${code} (${state.posts.get(id).why ?? 'still_there'})`,
      );
    }
    if (state.open.length > 0) print(`a post may still appear: look for the code ${code}`);
    if (list.strange > 0) print(`an entry with the code ${code} is not one the tool can delete`);
    if (!list.isReadable) print(`the list of the page cannot be read (${list.why}), code ${code}`);
    const ids = [...state.posts.keys()].join(' ') || 'none';
    print(`look at the page and delete what has the code ${code}; ids known: ${ids}`);
    return false;
  }

  // ---------- the page ----------

  /** Why nothing is done, or null. */
  async function wrongPage() {
    let found = null;
    let step = null;
    for (let i = 0; ; i++) {
      if (i >= MOST_PAGES) return 'the list of accounts is too long';
      const request = linkedin.accounts(step);
      const response = await ask(request, { as: 'accounts' });
      if (response === null) return 'the list of accounts gave no answer';
      const said = linkedin.readAccounts(response, step);
      if (!said.ok) return `the list of accounts cannot be read (${said.error.code})`;
      const json = readJson(response.body);
      if (new URL(request.url).pathname.endsWith('/organizationAcls')) {
        got.rolePages.push({ start: Number(/start=(\d+)/.exec(request.url)?.[1]), json });
        for (const row of json.elements) {
          if (typeof at(row, 'roleAssignee') === 'string') got.persons.add(row.roleAssignee);
        }
      }
      found ??= said.value.items.find((one) => one.externalId === externalId) ?? null;
      step = said.value.next;
      if (step === null) break;
    }
    if (found === null) return `the page ${externalId} is not among those of this sign-in`;
    if (found.blocked !== null) return `the page ${externalId} cannot be used (${found.blocked})`;
    const response = await ask(linkedin.facts(account));
    const said = response && linkedin.readFacts(response, account);
    if (!said?.ok) return `the page cannot be looked up (${said?.error.code ?? 'lost'})`;
    // Cleaned before it is quoted and cut: afterwards a secret would no longer be found.
    const name = JSON.stringify(scrubberOf(env)(found.name).slice(0, 100));
    print(`the page: ${externalId} ${name}`);
    return null;
  }

  // ---------- the run ----------

  /** The ways of a part, one after the other, as long as the calls of the next one are there. */
  async function walkPart() {
    for (const step of stepsOf(run, part)) {
      if (state.halted !== null) return;
      if (left() < callsOf(step) + DELETES * step.posts) return halt('calls');
      try {
        await step.go();
      } catch (error) {
        halt(codeOf(error));
      }
    }
  }

  async function whole() {
    let wrong;
    try {
      wrong = await wrongPage();
    } catch (error) {
      wrong = codeOf(error);
    }
    if (wrong !== null) {
      print(`nothing is made: ${wrong}`);
      return 2;
    }
    print(`the code of this run: ${code}. A post that holds it may be deleted by hand.`);
    await walkPart();
    const isClean = await end();
    print(`calls to LinkedIn: ${state.calls}`);
    for (const line of answersOf(got, part)) print(line);
    return isClean && !state.failed ? 0 : 1;
  }

  const run = {
    got,
    page,
    print,
    time,
    wait,
    halt,
    words,
    comment: (n) => `${OURS}comment ${n}.`,
    planOf,
    fileOf,
    ask,
    askOwn,
    prepare,
    create,
    settle,
    lookAt,
    readList,
    findInList,
    edit,
    remove,
    isListed: () => state.isListed,
    ownComment: (urn) => {
      const { id } = commentOf(urn) ?? {};
      if (id !== undefined) state.comments.add(id);
    },
  };
  return whole();
}

function printPlan(print, env, part) {
  print('With --yes=<number of the page> and a part this tool would, on that page:');
  print(`- check that the sign-in may post for it (${FIRST_CALLS} calls or more);`);
  for (const one of PARTS.filter((x) => part === null || x === part)) {
    const steps = stepsOf(null, one);
    const most = steps.reduce((sum, step) => sum + callsOf(step), 0);
    const asked = QUESTIONS.filter((key) => `${TABLE[key].part}` === one).length;
    print(`- part ${one}, ${asked} questions, at most ${most} calls while it makes things:`);
    for (const step of steps) {
      print(`    ${step.name} (at most ${callsOf(step)} calls, ${step.posts} posts)`);
    }
  }
  print(
    `- read the list of the page and delete every post of the run (at most ${MOST_CALLS} calls`,
  );
  print('  in all; the making stops as long as enough of them are left for the end).');
  const missing = missingOf(env);
  print(missing.length === 0 ? 'no variable is missing' : `missing: ${missing.join(', ')}`);
  print(`usage: ${USAGE}`);
}
const missingOf = (env) =>
  VARIABLES.filter((name) => typeof env[name] !== 'string' || env[name] === '');

/**
 * The tool without a way out of its own: `send(request)` is the only one. Resolves to the exit code.
 * Nothing has a default.
 */
export async function liveCheck({ send, env, args, now, sleep, say, code, stop }) {
  const isCall = [send, now, sleep, say].every((member) => typeof member === 'function');
  if (!isCall || !env || !Array.isArray(args) || !stop || !CODE.test(code ?? '')) {
    throw new TypeError('liveCheck needs send, env, args, now, sleep, say, code and stop');
  }
  const print = printerOf(say, env);
  const asked = askedFor(args);
  if (asked === null) {
    print('an argument is not known');
    print(`usage: ${USAGE}`);
    return 2;
  }
  const { yes, part } = asked;
  if (yes === null) {
    printPlan(print, env, part);
    return 0;
  }
  const refuse = (why) => {
    print(`nothing is sent: ${why}`);
    return 2;
  };
  if (env.CI !== undefined) return refuse('not in CI, this posts on a real page');
  const missing = missingOf(env);
  if (missing.length > 0) return refuse(`missing: ${missing.join(', ')}`);
  if (yes !== env[`${PREFIX}ORGANIZATION_ID`]) {
    return refuse(`--yes must name the page of ${PREFIX}ORGANIZATION_ID`);
  }
  if (part === null) return refuse('--part=1 or --part=2 is needed');
  const { bad, sizes } = usableOf(env);
  if (bad.length > 0) return refuse(`not of the form asked for: ${bad.join(', ')}`);
  try {
    return await runOf({ send, env, sizes, now, sleep, print, code, stop, part });
  } catch (error) {
    print(`stopped (${codeOf(error)}); look at the page for the code ${code}`);
    return 1;
  }
}

/**
 * The way out of the program: `fetchIt` with the token put in, 60 seconds, no redirect, and only to hosts of
 * the wire. null for no answer: nothing of an error or of the request is handed on.
 */
export function sendOf(env, fetchIt) {
  const paths = { picture: env[`${PREFIX}PICTURE`], video: env[`${PREFIX}VIDEO`] };
  return async (request) => {
    try {
      const url = new URL(request.url);
      const hosts = request.uploadOf === undefined ? linkedin.hosts : linkedin.uploadHosts;
      // `host` has the port, so another one is another host.
      if (url.protocol !== 'https:' || !hosts.includes(url.host)) return null;
      const headers = { ...request.headers };
      if (headers.authorization !== undefined) {
        headers.authorization = headers.authorization.replace(
          '{{secret:oauthAccessToken}}',
          () => env[`${PREFIX}TOKEN`],
        );
      }
      const { bodyOf } = request;
      const response = await fetchIt(url, {
        method: request.method,
        headers,
        body: bodyOf ? bytesOf(paths[bodyOf.mediaId], bodyOf.from, bodyOf.to) : request.body,
        redirect: 'error',
        signal: AbortSignal.timeout(ANSWER_WITHIN),
      });
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: new Uint8Array(await response.arrayBuffer()),
      };
    } catch {
      return null;
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const signs = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const stop = new AbortController();
  tieToStop(process, stop);
  // What is thrown beside the run would else be printed with its stack and end the program before the end.
  for (const event of ['uncaughtException', 'unhandledRejection']) {
    process.on(event, () => stop.abort());
  }
  process.exit(
    await liveCheck({
      send: sendOf(process.env, fetch),
      env: process.env,
      args: process.argv.slice(2),
      now: () => new Date(),
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      say: (line) => console.log(line),
      code: Array.from({ length: 8 }, () => signs[randomInt(signs.length)]).join(''),
      stop: stop.signal,
    }).catch(() => {
      console.log('stopped (tool_error)');
      return 1;
    }),
  );
}
