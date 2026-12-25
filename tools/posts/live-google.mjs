// node tools/posts/live-google.mjs [--yes | --clean <code>]: the wire of @erp/posts-wire-google against
// a place of our own at Google Business Profile, once Google has approved our project (12.TPO-8 of
// docs/HUMAN_TODO.md). Posts are made on a real profile that the public sees. Every one begins
// `Test, please ignore (<code>)` and is deleted again.
//
//   no argument      lists what would be done and which variables are missing; sends nothing
//   --yes            runs it and answers the questions marked `(live tool)` in
//                    docs/research/posting-google.md, one line `question <key>: yes|no|unclear` each
//   --clean <code>   deletes the posts of an earlier run that carry this code, nothing else
//
// Variables of this tool, not of the app (so they are not in .env.example):
//   POSTS_LIVE_GOOGLE_ACCOUNT      accounts/...
//   POSTS_LIVE_GOOGLE_PLACE        locations/...
//   POSTS_LIVE_GOOGLE_PLACE_NAME   the name of the place at Google, sign for sign
//   POSTS_LIVE_GOOGLE_TOKEN        an access token with the scope
//                                  https://www.googleapis.com/auth/business.manage
//   POSTS_LIVE_GOOGLE_PICTURE_URL  a JPEG picture at an https address
//   POSTS_LIVE_GOOGLE_PNG_URL      a PNG picture at an https address
//   POSTS_LIVE_GOOGLE_LINK_URL     an https page to link to
//
// Answered by hand, not by this tool (same section of the research page): not_approved, list_empty,
// places_empty, remove_no_right, unverified, place_gone, edits_per_minute, picture_number,
// picture_largest, picture_fetch, ai_field, whole_day, day_zone, no_words, managed_places,
// place_by_name, place_no_right, offer_button_shown.
//
// Exit code: 0 when the run was whole and nothing stayed; 1 when it ended early or a post may stand
// there; 2 when nothing was posted because of the arguments, the variables, the place or the posts of
// an earlier run. No token, signed address or text of an error is printed.
import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { google } from '../../packages/posts-wire-google/src/index.ts';
import {
  accountName,
  pageToken,
  placeName,
  postName,
} from '../../packages/posts-wire-google/src/read.ts';
import { checkOptions } from '../backup/args.mjs';

export const QUESTIONS = [
  'text_max',
  'heading_max',
  'code_max',
  'terms_max',
  'picture_png',
  'look_order',
  'edit_state',
  'call_state',
  'id_form',
  'offer_button',
];

const PREFIX = 'POSTS_LIVE_GOOGLE_';
const VARIABLES = [
  'ACCOUNT',
  'PLACE',
  'PLACE_NAME',
  'TOKEN',
  'PICTURE_URL',
  'PNG_URL',
  'LINK_URL',
].map((name) => PREFIX + name);
const USAGE = 'node tools/posts/live-google.mjs [--yes | --clean <code>]';
const CODE = /^[a-z0-9]{8}$/;
const OURS = /^Test, please ignore \(([a-z0-9]{8})\)/;

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
/** So long after its start the tool makes nothing more: the token ends some time. */
const MAKING_ENDS = 20 * MINUTE;
const BETWEEN_WRITES = 7 * SECOND;
const BETWEEN_LOOKS = 15 * SECOND;
const LOOKS_END = 5 * MINUTE;
const ANSWER_WITHIN = 15 * SECOND;
const BUTTON_STAYS = 2 * MINUTE;
const DELETES_AGAIN = 3;
const MOST_PAGES = 200;

const NOTHING_PREPARED = {
  kind: 'prepared',
  values: {},
  draftId: null,
  addresses: {},
  keptUntil: null,
};
const NO_FACTS = {
  paying: null,
  textMax: null,
  perDay: null,
  postedToday: null,
  videoSecondsTo: null,
  options: {},
};

/** The requests the wire writes none of, by question: each changes one the wire wrote. */
const OWN_REQUESTS = {
  // The wire refuses a button beside an offer (`Ignored for topic type OFFER`).
  offer_button: (wireRequest, link) => ({
    ...wireRequest,
    body: JSON.stringify({
      ...JSON.parse(wireRequest.body),
      callToAction: { actionType: 'LEARN_MORE', url: link },
    }),
  }),
};

/** Ends the making; `code` is one of ours. */
class Halt extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const codeOf = (error) => (error instanceof Halt ? error.code : 'tool_error');

const jsonOf = (response) => {
  try {
    return JSON.parse(new TextDecoder().decode(response.body));
  } catch {
    return undefined;
  }
};
const isEmptyObject = (x) =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && Object.keys(x).length === 0;

/** An address that may be printed: a page of Google that carries no signature or key. */
function isPrintable(address) {
  try {
    const url = new URL(address);
    return (
      url.protocol === 'https:' &&
      /(^|\.)google\.com$/.test(url.hostname) &&
      url.username === '' &&
      [...url.searchParams.keys()].every((name) => !/sig|token|key|secret|auth|cred/i.test(name))
    );
  } catch {
    return false;
  }
}

/** Every line passes here: neither the token nor an address of a variable or a signed one gets out. */
function scrubberOf(env) {
  const secrets = ['TOKEN', 'PICTURE_URL', 'PNG_URL', 'LINK_URL']
    .map((name) => env[PREFIX + name])
    .filter((value) => typeof value === 'string' && value.length > 3)
    .flatMap((value) => [value, encodeURIComponent(value)]);
  return (line) => {
    let clean = String(line);
    for (const secret of secrets) clean = clean.replaceAll(secret, '[hidden]');
    return clean.replace(/https?:\/\/[^\s"'<>]+/gi, (found) =>
      isPrintable(found) ? found : '[an address]',
    );
  };
}

function missingOf(env) {
  return VARIABLES.filter((name) => typeof env[name] !== 'string' || env[name] === '');
}

/** The names of the variables whose value cannot be used. */
function unusableOf(env) {
  const bad = [];
  if (accountName(env[`${PREFIX}ACCOUNT`]) === null) bad.push(`${PREFIX}ACCOUNT`);
  if (placeName(env[`${PREFIX}PLACE`]) === null) bad.push(`${PREFIX}PLACE`);
  // `fetch` puts a header it cannot send, token and all, into its error.
  if (!/^[\x21-\x7e]+$/.test(env[`${PREFIX}TOKEN`])) bad.push(`${PREFIX}TOKEN`);
  for (const name of ['PICTURE_URL', 'PNG_URL', 'LINK_URL']) {
    if (!/^https:\/\/[^\s@]+$/.test(env[PREFIX + name])) bad.push(PREFIX + name);
  }
  return bad;
}

/** One run: what it remembers of the posts and the requests, and the steps that share it. */
function runOf({ wire, send, env, now, sleep, say, code, stop }) {
  const scrub = scrubberOf(env);
  const print = (line) => say(scrub(line));
  const account = {
    externalId: env[`${PREFIX}PLACE`],
    parentExternalId: env[`${PREFIX}ACCOUNT`],
    facts: NO_FACTS,
  };
  const words = `Test, please ignore (${code})`;
  const time = () => now().getTime();
  const start = time();
  const stopped = new Promise((done) => {
    if (stop.aborted) done();
    else stop.addEventListener('abort', () => done(), { once: true });
  });

  const state = {
    halted: null,
    bad: false,
    /** An answer did not come, or cannot be told from one that did not. */
    lost: false,
    /** A create was sent and no answer says for certain what became of it. */
    openCreate: false,
    lastWrite: null,
    misfit: false,
    named: false,
    made: new Set(),
    standing: new Set(),
    /** Posts a delete was sent for that was done, or that nobody knows the end of. */
    deleted: new Set(),
    strange: new Map(),
    answers: new Map(),
  };

  const fail = (line) => {
    state.bad = true;
    print(line);
  };
  const halt = (why) => {
    state.bad = true;
    if (state.halted !== null) return;
    state.halted = why;
    print(`no further post is made (${why})`);
  };
  const mayMake = () => {
    if (state.halted === null && stop.aborted) halt('stopped');
    if (state.halted === null && time() - start >= MAKING_ENDS) halt('time_up');
    return state.halted === null;
  };
  /** A wait of the making, which `stop` ends. */
  const wait = (ms) => Promise.race([sleep(ms), stopped]);

  /** Whether the names and page tokens of an answer are what the wire takes them for. */
  function scan(json) {
    if (typeof json !== 'object' || json === null) return;
    const token = json.nextPageToken;
    if (token !== undefined && pageToken(token, null) === undefined) state.misfit = true;
    for (const [list, fits] of [
      ['accounts', accountName],
      ['locations', placeName],
      ['localPosts', postName],
    ]) {
      if (!Array.isArray(json[list])) continue;
      for (const entry of json[list]) {
        if (entry?.name === undefined || fits(entry.name) !== null) continue;
        state.misfit = true;
        if (list === 'localPosts') strange(entry);
      }
    }
    if (json.name !== undefined && json.error === undefined) {
      if (postName(json.name) !== null) state.named = true;
      else if (placeName(json.name) === null && accountName(json.name) === null) {
        state.misfit = true;
        strange(json);
      }
    }
  }

  /** A post the wire cannot delete: it is named as Google names it. */
  function strange(entry) {
    const name = typeof entry.name === 'string' ? entry.name : '(no text)';
    if (state.strange.has(name)) return;
    state.strange.set(name, typeof entry.searchUrl === 'string' ? entry.searchUrl : '');
    printStrange(name);
    halt('strange_id');
  }
  function printStrange(name) {
    // Cleaned before it is quoted and cut: afterwards a secret would no longer be found.
    const shown = JSON.stringify(scrub(name).slice(0, 300));
    const url = scrub(state.strange.get(name)).slice(0, 300);
    fail(`a post the tool cannot delete, look at the profile: name ${shown} searchUrl ${url}`);
  }

  /**
   * One request. `own`: it is one of the place, which is checked before it goes. `make`: it makes or
   * changes a post. Answers the response, null for none, undefined for a make that was not sent.
   */
  async function ask(request, { own = true, make = false } = {}) {
    if (own && wire.accountOf(request) !== account.externalId) throw new Halt('foreign_request');
    const writes = request.method !== 'GET';
    if (writes && state.lastWrite !== null) {
      const due = state.lastWrite + BETWEEN_WRITES - time();
      if (due > 0) await sleep(due);
    }
    if (make && !mayMake()) return undefined;
    if (writes) state.lastWrite = time();
    // Before it is sent: also an error on the way back leaves it open.
    if (request.method === 'POST') state.openCreate = true;
    let response;
    try {
      let settled = false;
      const sent = send(request);
      // A create under way when `stop` comes is waited for, but not for ever.
      response = await (request.method === 'POST'
        ? Promise.race([
            sent,
            stopped.then(() => (settled ? null : sleep(ANSWER_WITHIN))).then(() => null),
          ])
        : sent);
      settled = true;
    } catch {
      // Never its words: the token can stand in them.
      response = null;
    }
    if (response === null) {
      state.lost = true;
      return null;
    }
    scan(jsonOf(response));
    return response;
  }

  /** Google's status and its word, never its sentences. */
  const statusWords = (response) => {
    const word = jsonOf(response)?.error?.status;
    return typeof word === 'string' && /^[A-Z_]{1,40}$/.test(word)
      ? ` ${response.status} ${word}`
      : ` ${response.status}`;
  };

  /** The place with this account and this name; null: it is another, or none. */
  async function findPlace() {
    let page = null;
    const seen = new Set();
    for (let i = 0; i < MOST_PAGES; i++) {
      const response = await ask(wire.accounts(page), { own: false });
      if (response === null) throw new Halt('lost');
      const said = wire.readAccounts(response, page);
      if (!said.ok) throw new Halt(said.error.code);
      const found = said.value.items.find(
        (item) =>
          item.externalId === account.externalId &&
          item.parentExternalId === account.parentExternalId,
      );
      if (found) return found;
      page = said.value.next;
      if (page === null || seen.has(page)) return null;
      seen.add(page);
    }
    return null;
  }

  const planOf = (more = {}) => ({
    account,
    now: now().toISOString(),
    sentAt: null,
    language: 'en',
    text: words,
    title: null,
    link: null,
    externalId: null,
    linkCode: null,
    appId: null,
    media: [],
    options: {},
    ...more,
  });

  const picture = (name, format) => ({
    mediaId: 'live',
    kind: 'picture',
    format,
    width: 1080,
    height: 1080,
    bytes: 100_000,
    seconds: null,
    alt: '',
    ai: false,
    url: env[PREFIX + name],
  });
  const link = () => ({ url: env[`${PREFIX}LINK_URL`], title: null });
  /** Exactly `length` characters; the last one is no blank, which could be cut away on the way. */
  const long = (start, length) => `${`${start} ${'test '.repeat(length)}`.slice(0, length - 1)}.`;

  /** The plans of all posts, made before the first is sent. */
  function plans() {
    const day = (ahead) => new Date(time() + ahead * 86_400_000).toISOString().slice(0, 10);
    const days = { from: day(0), to: day(1) };
    const offer = { topic: 'offer', heading: 'Test', ...days };
    const redeem = env[`${PREFIX}LINK_URL`];
    return {
      plain: planOf({ link: link(), media: [picture('PICTURE_URL', 'jpeg')] }),
      call: planOf({ options: { button: 'call' } }),
      offer: planOf({ options: { ...offer, redeem_at: redeem } }),
      event: planOf({ options: { topic: 'event', heading: 'Test', ...days } }),
      text_max: planOf({ text: long(words, 1501) }),
      heading_max: planOf({ options: { topic: 'event', heading: long('Test', 200), ...days } }),
      code_max: planOf({ options: { ...offer, code: 'T'.repeat(100) } }),
      terms_max: planOf({ options: { ...offer, terms: long('Test', 1501) } }),
      picture_png: planOf({ media: [picture('PNG_URL', 'png')] }),
      offer_button: planOf({ options: { ...offer, redeem_at: redeem } }),
    };
  }

  function requestOf(key, plan) {
    const request = wire.publish(plan, NOTHING_PREPARED, 'live');
    return Object.hasOwn(OWN_REQUESTS, key)
      ? OWN_REQUESTS[key](request, env[`${PREFIX}LINK_URL`])
      : request;
  }

  const isOurs = (name) => postName(name)?.place === account.externalId;

  /** The list of the place, to its end. `posts` holds what could be seen also when it is unreadable. */
  async function readList() {
    const posts = [];
    const unreadable = (why, emptyObject = false) => ({
      readable: false,
      posts,
      why,
      emptyObject,
    });
    const plan = planOf();
    const seen = new Set();
    let step = null;
    for (let i = 0; i < MOST_PAGES; i++) {
      const response = await ask(wire.look(plan, NOTHING_PREPARED, step));
      if (response === null) return unreadable('lost');
      const json = jsonOf(response);
      if (response.status === 200 && Array.isArray(json?.localPosts)) {
        for (const entry of json.localPosts) {
          const found = typeof entry?.summary === 'string' ? OURS.exec(entry.summary) : null;
          posts.push({ name: entry?.name, code: found?.[1] ?? null });
        }
      }
      const said = wire.readLook(response, plan, NOTHING_PREPARED, step);
      if (!said.ok) {
        const empty = step === null && response.status === 200 && isEmptyObject(json);
        if (said.error.class === 'sign_in') halt(said.error.code);
        return unreadable(said.error.code, empty);
      }
      if (said.value.state !== 'candidates') return unreadable('unreadable');
      step = said.value.next;
      if (step === null) return { readable: true, posts };
      if (seen.has(step)) return unreadable('unreadable');
      seen.add(step);
    }
    return unreadable('unreadable');
  }

  /** A look by id: the state, the error and the raw answer. Halts on what cannot be read. */
  async function lookById(id) {
    const plan = planOf({ externalId: id });
    const response = await ask(wire.look(plan, NOTHING_PREPARED, null));
    if (response === null) {
      halt('lost');
      return { state: null, error: null, raw: undefined };
    }
    const said = wire.readLook(response, plan, NOTHING_PREPARED, null);
    if (said.ok) return { state: said.value.state, error: null, raw: jsonOf(response) };
    if (!['later', 'not_found'].includes(said.error.class)) halt(said.error.code);
    return { state: null, error: said.error, raw: undefined };
  }

  /** Looks by id and by list until both show the post; null when the making ended on the way. */
  async function watch(id) {
    const until = time() + LOOKS_END;
    for (;;) {
      const byId = await lookById(id);
      if (!mayMake()) return null;
      const list = await readList();
      if (!list.readable) halt('list_unreadable');
      if (!mayMake()) return null;
      const found = list.posts.some((post) => post.name === id);
      const settled = byId.state === 'published' || byId.state === 'refused';
      const isOver = time() >= until;
      if (found && (settled || (isOver && byId.state !== null))) {
        return { ...byId, posts: list.posts };
      }
      if (isOver) {
        fail(
          found
            ? `a post did not answer by its id within five minutes: ${id}`
            : `a post was not found by the list within five minutes: ${id}`,
        );
        halt(found ? 'not_found_by_id' : 'not_found_in_list');
        return null;
      }
      await wait(BETWEEN_LOOKS);
    }
  }

  /** `kind`: made, refused (nothing was made), later (the same), unclear, not_tried. */
  async function create(key, plan) {
    if (!mayMake()) return { kind: 'not_tried' };
    const response = await ask(requestOf(key, plan), { make: true });
    if (response === undefined) return { kind: 'not_tried' };
    if (response === null) {
      halt('lost');
      return { kind: 'unclear', why: 'lost' };
    }
    const said = wire.readPublish(response, plan, NOTHING_PREPARED);
    const google = statusWords(response);
    if (said.ok) {
      state.openCreate = false;
      const id = said.value.externalId;
      state.made.add(id);
      state.standing.add(id);
      return { kind: 'made', id };
    }
    const { class: kind, code: why } = said.error;
    // These say that nothing was made.
    if (['refused', 'later', 'sign_in'].includes(kind)) state.openCreate = false;
    if (kind === 'refused' && why === 'invalid') return { kind: 'refused', why, google };
    if (kind === 'later') return { kind: 'later', why, google };
    if (kind === 'unclear' || kind === 'not_found') {
      state.lost = true;
      // A name that is not ours has been printed: no list could show it to the wire.
      if (state.strange.size > 0) state.openCreate = false;
    }
    halt(why);
    return { kind: 'unclear', why, google };
  }

  /** `gone`: the post was not there. A 429 is the one answer after which a delete is asked again. */
  async function remove(id) {
    for (let again = 0; ; again++) {
      const request = wire.remove(account, id);
      const response = await ask(request);
      if (response === null) {
        state.deleted.add(id);
        return { ok: false, why: 'lost' };
      }
      const error = wire.errorOf(response, request);
      if (error === null) {
        state.deleted.add(id);
        return { ok: true, gone: false };
      }
      if (error.class === 'not_found') return { ok: true, gone: true };
      if (error.class !== 'later' || again >= DELETES_AGAIN) {
        if (error.class === 'unclear') {
          state.lost = true;
          state.deleted.add(id);
        }
        return { ok: false, why: error.code };
      }
      await sleep(error.retryAfterMs ?? MINUTE);
    }
  }

  /** Deletes and forgets a post; one that could not be deleted stays remembered and is named. */
  async function drop(id) {
    let done;
    try {
      done = await remove(id);
    } catch (error) {
      done = { ok: false, why: codeOf(error) };
    }
    if (done.gone && state.standing.has(id) && !state.deleted.has(id)) {
      // Made, and not there at its first delete: it may only not be there yet. So it is a lost one,
      // which `findLost` looks for.
      state.standing.delete(id);
      state.made.delete(id);
      state.lost = true;
      state.openCreate = true;
      fail(`a post was not there when it was deleted: ${id}`);
      halt('gone_too_early');
      return { ok: false, why: 'gone_too_early' };
    }
    if (done.ok) state.standing.delete(id);
    else {
      fail(`a post could not be deleted (${done.why}): ${id}`);
      halt(done.why === 'lost' ? 'lost' : 'delete_failed');
    }
    return done;
  }

  const answer = (key, value) => state.answers.set(key, value);
  const unclear = (why, google = '') => `unclear (${why})${google}`;
  /** The answer to a question that is settled by whether the create was taken. */
  function taken(key, made) {
    if (made.kind === 'made') answer(key, 'yes');
    else if (made.kind === 'refused') answer(key, `no${made.google}`);
    else if (made.kind !== 'not_tried') answer(key, unclear(made.why, made.google));
  }

  /** The first post proves that the tool can find and delete what it makes. */
  async function firstPost(plan) {
    const made = await create('plain', plan);
    if (made.kind !== 'made') return halt('first_post');
    if (!(await watch(made.id))) return halt('first_post');
    if (!(await drop(made.id)).ok) return;
    const look = await lookById(made.id);
    if (look.error?.class !== 'not_found') {
      fail(`a deleted post still answers by its id: ${made.id}`);
      return halt('still_there');
    }
    const second = await remove(made.id);
    if (!second.ok || !second.gone) {
      fail(`a post deleted twice did not answer not_found the second time: ${made.id}`);
      halt('second_delete');
    }
  }

  /** `held`: the post that waits for a newer one, for the order of the list. */
  async function orderedPost(key, plan, held) {
    const made = await create(key, plan);
    if (key === 'call' && made.kind === 'refused') answer('call_state', `no${made.google}`);
    else if (key === 'call' && made.kind !== 'made' && made.kind !== 'not_tried') {
      answer('call_state', unclear(made.why, made.google));
    }
    if (made.kind !== 'made') return held;
    const seen = await watch(made.id);
    if (!seen) return held;
    if (key === 'call') {
      if (seen.state === 'published') answer('call_state', 'yes');
      else if (seen.state === 'refused') answer('call_state', 'no');
      else answer('call_state', unclear('not_live_yet'));
    }
    if (key === 'event') await change(made.id, seen.state);
    if (state.halted !== null) return held;
    if (!state.answers.has('look_order')) {
      if (held === null) return made.id;
      const places = [made.id, held].map((id) => seen.posts.findIndex((post) => post.name === id));
      if (places.every((place) => place >= 0)) {
        answer('look_order', places[0] < places[1] ? 'yes' : 'no');
      }
      await drop(held);
    }
    await drop(made.id);
    return null;
  }

  async function change(id, before) {
    if (before !== 'published') return answer('edit_state', unclear('not_live'));
    const request = wire.edit(account, id, `${words} Changed.`);
    const response = await ask(request, { make: true });
    if (response === undefined) return;
    if (response === null) {
      answer('edit_state', unclear('lost'));
      return halt('lost');
    }
    const error = wire.errorOf(response, request);
    if (error !== null) {
      answer('edit_state', unclear(error.code, statusWords(response)));
      if (error.class === 'later' || (error.class === 'refused' && error.code === 'invalid'))
        return;
      if (error.class === 'unclear') state.lost = true;
      return halt(error.code);
    }
    await wait(BETWEEN_LOOKS);
    if (!mayMake()) return;
    const after = await lookById(id);
    if (after.state === 'published') answer('edit_state', 'yes');
    else if (after.state !== null) answer('edit_state', 'no');
    else answer('edit_state', unclear(after.error?.code ?? 'lost'));
  }

  async function limitPost(key, plan) {
    const made = await create(key, plan);
    taken(key, made);
    if (made.kind === 'made') await drop(made.id);
  }

  async function offerButton(plan) {
    const made = await create('offer_button', plan);
    if (made.kind !== 'made') return taken('offer_button', made);
    const seen = await watch(made.id);
    if (!seen) return;
    const kept = seen.raw?.callToAction?.url === env[`${PREFIX}LINK_URL`];
    answer('offer_button', kept ? 'yes' : 'no');
    if (seen.state === 'published') {
      const url = typeof seen.raw?.searchUrl === 'string' ? seen.raw.searchUrl : '';
      print(
        `look for the button "Learn more" on the offer now, the post stays for two more minutes: ${url}`,
      );
      await wait(BUTTON_STAYS);
    }
    await drop(made.id);
  }

  async function making() {
    const all = plans();
    await firstPost(all.plain);
    let held = null;
    for (const key of ['call', 'offer', 'event']) {
      if (mayMake()) held = await orderedPost(key, all[key], held);
    }
    if (held !== null && state.halted === null) await drop(held);
    for (const key of ['text_max', 'heading_max', 'code_max', 'terms_max', 'picture_png']) {
      await limitPost(key, all[key]);
    }
    await offerButton(all.offer_button);
  }

  const mineIn = (list) =>
    list.posts.filter((post) => post.code === code && isOurs(post.name)).map((post) => post.name);

  /** A create without an answer: its post may show up in the list later. */
  async function findLost() {
    const until = time() + LOOKS_END;
    for (;;) {
      const list = await readList();
      // Not a post the tool knows already: one that could not be deleted is no sign of the lost one.
      const found = mineIn(list).filter((id) => !state.made.has(id));
      let areDeleted = found.length > 0;
      for (const id of found) {
        const done = await drop(id);
        // Listed, but its delete finds nothing: it is looked for further.
        if (done.gone && !state.deleted.has(id)) areDeleted = false;
      }
      if (areDeleted) return;
      if (time() >= until || list.why === 'signed_out') break;
      await sleep(BETWEEN_LOOKS);
    }
    fail(
      `the post of a lost answer was not seen (code ${code}): it may still appear; look at the profile, or run --clean ${code} later`,
    );
  }

  async function allGone(ids) {
    for (const id of ids) {
      if ((await lookById(id)).error?.class !== 'not_found') return false;
    }
    return true;
  }

  async function lastList() {
    let list = await readList();
    let doubted = [];
    for (const id of mineIn(list)) {
      if ((await drop(id)).gone) doubted.push(id);
    }
    // Listed and yet not there: looked at once more before it is believed.
    if (list.readable && doubted.length > 0) {
      await sleep(BETWEEN_LOOKS);
      list = await readList();
      doubted = doubted.filter((id) => mineIn(list).includes(id));
      for (const id of doubted) fail(`a post is still listed and may stand there: ${id}`);
    }
    if (list.readable) return;
    if (list.emptyObject && !state.lost && !state.openCreate && (await allGone(state.made))) {
      print('list_empty: the empty list is {}');
      return;
    }
    fail(`the list of the place cannot be read at the end (${list.why}), code ${code}`);
  }

  async function safely(step) {
    try {
      await step();
    } catch (error) {
      halt(codeOf(error));
      fail(`a part of the run failed (${codeOf(error)})`);
    }
  }

  async function run() {
    const before = await readList();
    const earlier = before.posts.filter((post) => post.code !== null);
    for (const post of earlier) print(`a post of an earlier run: ${post.name} code ${post.code}`);
    if (earlier.length > 0) {
      print('nothing is posted: run --clean <code> for each code first');
      return 2;
    }
    if (!before.readable && !before.emptyObject) {
      print(`nothing is posted: the list of the place cannot be read (${before.why})`);
      return 1;
    }
    print(`the code of this run: ${code}`);
    await safely(making);
    for (const id of [...state.standing]) await safely(() => drop(id));
    if (state.openCreate) await safely(findLost);
    await safely(lastList);
    for (const id of state.standing) fail(`a post may still stand: ${id} code ${code}`);
    for (const name of state.strange.keys()) printStrange(name);
    if (state.misfit) answer('id_form', 'no');
    else if (state.named) answer('id_form', 'yes');
    for (const key of QUESTIONS) {
      print(`question ${key}: ${state.answers.get(key) ?? unclear('not_tried')}`);
    }
    return state.bad ? 1 : 0;
  }

  async function clean(wanted) {
    const list = await readList();
    for (const post of list.posts) {
      if (post.code !== null && post.code !== wanted) {
        print(`left alone, a post of another run: ${post.name} code ${post.code}`);
      }
    }
    const matching = (from) =>
      from.posts.filter((post) => post.code === wanted && isOurs(post.name)).map((p) => p.name);
    const deleted = matching(list);
    for (const id of deleted) {
      if ((await drop(id)).ok) print(`deleted: ${id}`);
    }
    const after = await readList();
    const left = after.posts.filter((post) => post.code === wanted);
    for (const post of left) {
      fail(
        `a post with the code ${wanted} is still there: ${scrub(String(post.name)).slice(0, 300)}`,
      );
    }
    if (!after.readable && !(after.emptyObject && (await allGone(deleted)))) {
      fail(`the list of the place cannot be read (${after.why})`);
    }
    // Stopping the making says nothing about a clean-up.
    const isDone = left.length === 0 && state.standing.size === 0 && !state.bad;
    if (isDone) print(`no post with the code ${wanted} is left`);
    return isDone ? 0 : 1;
  }

  return { print, findPlace, plans, requestOf, run, clean };
}

/**
 * The tool without a way out of its own: `send(request)` is the only one. Resolves to the exit code.
 * Nothing has a default.
 */
export async function liveCheck({ wire, send, env, now, sleep, say, args, code, stop }) {
  const isCall = [send, now, sleep, say].every((member) => typeof member === 'function');
  if (!isCall || !wire || !env || !Array.isArray(args) || !stop || !CODE.test(code ?? '')) {
    throw new TypeError('liveCheck needs wire, send, env, now, sleep, say, args, code and stop');
  }
  const scrub = scrubberOf(env);
  const print = (line) => say(scrub(line));
  const isClean = args[0] === '--clean';
  const words = isClean ? [args[0], ...args.slice(2)] : args;
  if (!checkOptions(words, ['--yes', '--clean'], USAGE, print)) return 2;
  const isWhole = isClean
    ? args.length === 2 && CODE.test(args[1])
    : args.length === 0 || (args.length === 1 && args[0] === '--yes');
  if (!isWhole) {
    print(`usage: ${USAGE}`);
    return 2;
  }
  const missing = missingOf(env);
  if (args.length === 0) {
    print('With --yes this tool would, on the place of the variables below:');
    print('- check that the place has this account and this name, and no post of an earlier run;');
    print('- make test posts one after the other, at most two at a time, and delete each again;');
    print(`- answer: ${QUESTIONS.join(', ')}.`);
    print(missing.length === 0 ? 'no variable is missing' : `missing: ${missing.join(', ')}`);
    print(`usage: ${USAGE}`);
    return 0;
  }
  if (env.CI !== undefined) {
    print('not in CI: this posts on a real profile');
    return 2;
  }
  if (missing.length > 0) {
    print(`missing: ${missing.join(', ')}`);
    return 2;
  }
  const unusable = unusableOf(env);
  if (unusable.length > 0) {
    print(`not of the form asked for: ${unusable.join(', ')}`);
    return 2;
  }
  try {
    const run = runOf({ wire, send, env, now, sleep, say, code, stop });
    // What the wire refuses to build is refused before anything is sent.
    for (const [key, plan] of Object.entries(run.plans())) run.requestOf(key, plan);
    const place = await run.findPlace();
    if (place === null || place.blocked !== null || place.name !== env[`${PREFIX}PLACE_NAME`]) {
      print('nothing is done: the account has no such place with this name that may be posted to');
      return 2;
    }
    return await (isClean ? run.clean(args[1]) : run.run());
  } catch (error) {
    print(`stopped (${codeOf(error)})`);
    return 1;
  }
}

/**
 * Ties what ends a program to `stop`, so that it cleans up first. Its output is one of them: without a
 * listener a closed pipe (`| tee` ends with the same Ctrl-C) ends the program at once, and a post stays.
 */
export function tieToStop(program, stop) {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) program.on(signal, () => stop.abort());
  program.stdout.on('error', () => stop.abort());
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const env = process.env;
  const send = async (request) => {
    const url = new URL(request.url);
    if (url.protocol !== 'https:' || !google.hosts.includes(url.host)) {
      throw new Error('not a host of the wire');
    }
    const token = env[`${PREFIX}TOKEN`];
    const response = await fetch(url, {
      method: request.method,
      headers: {
        ...request.headers,
        authorization: request.headers.authorization.replace(
          '{{secret:oauthAccessToken}}',
          () => token,
        ),
      },
      body: request.body,
      redirect: 'error',
      signal: AbortSignal.timeout(ANSWER_WITHIN),
    });
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: new Uint8Array(await response.arrayBuffer()),
    };
  };
  const signs = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const stop = new AbortController();
  tieToStop(process, stop);
  process.exit(
    await liveCheck({
      wire: google,
      send,
      env,
      now: () => new Date(),
      sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
      say: (line) => console.log(line),
      args: process.argv.slice(2),
      code: Array.from({ length: 8 }, () => signs[randomInt(signs.length)]).join(''),
      stop: stop.signal,
    }).catch(() => {
      console.log('stopped (tool_error)');
      return 1;
    }),
  );
}
