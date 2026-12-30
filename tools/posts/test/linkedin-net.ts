// The made-up LinkedIn of both tests of tools/posts/live-linkedin.mjs: the small LinkedIn of
// @erp/posts-wire-linkedin (strict, written from LinkedIn's pages and not from the wire), and what it does
// not know: a new comment on a post, the name of a person, a duplicate within ten minutes. Nothing here can
// reach a network. Time is made up: `sleep` moves the clock and returns at once.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WireRequest, WireResponse } from '../../../packages/posts/src/index.ts';
import { NO_ACCOUNT_FACTS } from '../../../packages/posts/src/index.ts';
import { json, mediaOf, planOf } from '../../../packages/posts/test/walk/run.ts';
import { linkedin } from '../../../packages/posts-wire-linkedin/src/index.ts';
import { smallLinkedIn } from '../../../packages/posts-wire-linkedin/test/rest/front.ts';
import { liveCheck } from '../live-linkedin.mjs';

export { json };
export const CODE = 'run0code';
export const PAGE = '1000001';
export const TOKEN = 'AQX-planted_token.value';
/** Of the sign-in; LinkedIn's answers name him. */
export const PERSON = 'Paula Plantedname';
export const START = Date.parse('2027-01-04T08:00:00.000Z');
/** Of the picture and of the video, which goes in three parts. */
export const BYTES = { picture: 400_000, video: 11_000_000 };

// biome-ignore lint/suspicious/noExplicitAny: bodies of the made-up LinkedIn, read by their members
export type Json = Record<string, any>;
export interface Call {
  method: string;
  /** The decoded path, `/rest/posts/urn:li:share:1`. */
  path: string;
  query: string;
  // biome-ignore lint/suspicious/noExplicitAny: as above
  body: any;
  at: number;
  request: WireRequest;
}
/** An answer in the place of the made-up one; `act` does what LinkedIn would have done. */
export type Hook = (
  call: Call,
  act: () => WireResponse,
) => WireResponse | 'throw' | 'never' | undefined;

export const isPublish = (c: Call) => c.method === 'POST' && c.path === '/rest/posts';
export const isEdit = (c: Call) => c.method === 'POST' && c.path.startsWith('/rest/posts/');
export const isDelete = (c: Call) => c.method === 'DELETE';
export const isList = (c: Call) => c.method === 'GET' && c.path === '/rest/posts';
export const isLook = (c: Call) => c.method === 'GET' && c.path.startsWith('/rest/posts/');
export const isRoles = (c: Call) => c.path === '/rest/organizationAcls';
export const isUpload = (c: Call) => c.method === 'PUT';
/** Counted by LinkedIn. */
export const isCounted = (c: Call) => c.request.url.startsWith('https://api.linkedin.com/');
export const isSpoken = (c: Call) => c.method === 'POST' && c.path.endsWith('/comments');
/** A comment on a post, in the tool's own request. */
export const isNewComment = (c: Call) =>
  isSpoken(c) && !c.path.startsWith('/rest/socialActions/urn:li:comment:');
export const bodyOf = (r: WireResponse): Json => JSON.parse(new TextDecoder().decode(r.body));
/** LinkedIn's error with the planted secrets in its words. */
export const problem = (status: number, code?: string): WireResponse =>
  json(status, {
    status,
    message: `${TOKEN} ${PERSON} https://www.linkedin.com/dms-uploads/planted?sau=signed`,
    ...(code === undefined ? {} : { code }),
    serviceErrorCode: 65_600,
  });
/** The `n`th call that `test` takes, counted from 1. */
export function nth(test: (call: Call) => boolean, n: number) {
  let seen = 0;
  return (call: Call) => test(call) && ++seen === n;
}

const dirs: string[] = [];
export function files() {
  const dir = mkdtempSync(join(tmpdir(), 'live-linkedin-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'planted-path'));
  const picture = join(dir, 'planted-path', 'picture.jpg');
  const video = join(dir, 'planted-path', 'video.mp4');
  const jpeg = Buffer.alloc(BYTES.picture);
  jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
  writeFileSync(picture, jpeg);
  const mp4 = Buffer.alloc(BYTES.video);
  mp4.write('ftypmp42', 4, 'latin1');
  writeFileSync(video, mp4);
  return { dir, picture, video };
}
export function removeFiles() {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}
export const envOf = ({ picture, video }: { picture: string; video: string }) => ({
  POSTS_LIVE_LINKEDIN_ORGANIZATION_ID: PAGE,
  POSTS_LIVE_LINKEDIN_TOKEN: TOKEN,
  POSTS_LIVE_LINKEDIN_PICTURE: picture,
  POSTS_LIVE_LINKEDIN_VIDEO: video,
});

export interface Options {
  picturesTakeMs?: number;
  /** Whether the same words within ten minutes are refused with 422. */
  refusesDuplicates?: boolean;
}
export function pretended(env: Json, options: Options = {}) {
  const small = smallLinkedIn({
    accounts: [PAGE, '1000002'].map((externalId) => ({
      externalId,
      parentExternalId: null,
      name: `Page of ${externalId}`,
      token: TOKEN,
      facts: NO_ACCOUNT_FACTS,
    })),
    files: [
      mediaOf({ mediaId: 'picture', bytes: BYTES.picture }),
      mediaOf({
        mediaId: 'video',
        kind: 'video',
        format: 'mp4',
        bytes: BYTES.video,
        seconds: 20,
      }),
    ],
    worksForMs: 90_000,
    picturesTakeMs: options.picturesTakeMs ?? 3_000,
    secret: 'unused',
    refusesDuplicates: options.refusesDuplicates ?? true,
  });
  const calls: Call[] = [];
  const state = { time: START, hook: undefined as Hook | undefined };
  const now = () => new Date(state.time).toISOString();

  const real = (request: WireRequest): WireResponse => {
    const [first] = small.handle(request, { now: now(), token: TOKEN });
    if (first === undefined) throw new Error('no answer');
    return first.response;
  };
  /** "For a comment: actor, object, message.text"; the page of the comments, not the small LinkedIn. */
  function newComment({ path, body }: Call): WireResponse {
    const post = path.split('/')[3] as string;
    const { actor, object, message, ...more } = body;
    const isWhole =
      actor === `urn:li:organization:${PAGE}` &&
      object === post &&
      typeof message?.text === 'string' &&
      Object.keys(more).length === 0;
    if (!isWhole) return problem(400);
    const { text } = message;
    const notice = small.comment(post, { text, author: { ref: PAGE, name: null }, now: now() });
    small.setFigures(post, { comments: 1 });
    const id = /(\d+)\)$/.exec(notice.externalId)?.[1] as string;
    const said = { actor, agent: 'urn:li:person:aB3dEf', commentUrn: notice.externalId, id };
    return json(201, { ...said, object, message }, { 'x-restli-id': id });
  }
  const person = (): WireResponse => {
    const [localizedFirstName, localizedLastName] = PERSON.split(' ');
    const one = { id: 'aB3dEf', localizedFirstName, localizedLastName };
    return json(200, { results: { '(id:aB3dEf)': one }, statuses: {}, errors: {} });
  };
  const answer = (call: Call): WireResponse => {
    if (isNewComment(call)) return newComment(call);
    if (call.path === '/v2/people') return person();
    return real(call.request);
  };

  const send = async (request: WireRequest) => {
    const url = new URL(request.url);
    const call: Call = {
      method: request.method,
      path: decodeURIComponent(url.pathname),
      query: url.search,
      body: typeof request.body === 'string' ? JSON.parse(request.body) : undefined,
      at: state.time,
      request,
    };
    calls.push(call);
    let acted: WireResponse | undefined;
    const act = () => {
      acted ??= answer(call);
      return acted;
    };
    const told = state.hook?.(call, act) ?? act();
    if (told === 'throw') {
      const words = `failed with Bearer ${TOKEN} at ${request.url} for ${PERSON}`;
      const error = new Error(words, { cause: new Error(words) });
      error.stack = words;
      throw error;
    }
    if (told === 'never') return new Promise<never>(() => {});
    return told;
  };

  const lines: string[] = [];
  const stop = new AbortController();
  const check = (args: string[], more: Json = {}): Promise<number> =>
    liveCheck({
      send,
      env,
      args,
      now: () => new Date(state.time),
      // Behind every answer that is on its way.
      sleep: (ms: number) =>
        new Promise<void>((done) => {
          state.time += ms;
          setImmediate(done);
        }),
      say: (line: string) => lines.push(line),
      code: CODE,
      stop: stop.signal,
      ...more,
    });
  const standing = () => small.standing('2100-01-01T00:00:00.000Z', PAGE);
  const mine = () => standing().filter(({ text }) => text.includes(CODE));
  return {
    calls,
    lines,
    state,
    stop,
    check,
    part: (part: 1 | 2, more: Json = {}) => check([`--yes=${PAGE}`, `--part=${part}`], more),
    standing,
    mine,
    count: (test: (call: Call) => boolean) => calls.filter(test).length,
    counted: () => calls.filter(isCounted).length,
    said: () => lines.join('\n'),
    answered: (key: string) => {
      const begin = `question ${key}: `;
      return lines.find((line) => line.startsWith(begin))?.slice(begin.length);
    },
    /** A post of the page that is none of the run. */
    foreign(text: string) {
      const plan = planOf(PAGE, { text });
      const r = real(
        linkedin.publish(
          plan,
          { kind: 'prepared', values: {}, draftId: null, addresses: {}, keptUntil: null },
          'x',
        ),
      );
      return r.headers['x-restli-id'] as string;
    },
  };
}
export type Pretended = ReturnType<typeof pretended>;
