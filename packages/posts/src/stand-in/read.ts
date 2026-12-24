// A request as a pretended network reads it: strictly, so that a member too many or a second body shows at
// once. What it asks for (`Call`) is plain JSON, because a late one is kept until it takes place.
import { OUR_LIMITS } from '../limits.ts';
import type { Network } from '../rules.ts';
import { msOf } from '../time.ts';
import type { WireRequest } from '../wire.ts';
import { hostOf, lastPartPublishes, type PostBody, uploadHostOf } from './form.ts';
import type { PretendedOp } from './network.ts';
import type { Refusal } from './refusals.ts';

export interface PartCall {
  do: 'part';
  file: string;
  from: number;
  to: number;
  total: number;
  /** The file the bytes are of, where the request still says it. */
  name: string | null;
}
export type Ask =
  | { do: 'refuse'; code: Refusal }
  | { do: 'accounts'; from: number }
  | { do: 'granted' }
  | { do: 'facts' }
  | { do: 'edit'; id: string; text: string }
  | { do: 'remove'; id: string }
  | { do: 'comments'; post: string; under: string | null; before: number | null }
  | { do: 'comment'; id: string }
  | { do: 'answer'; id: string; post: string; text: string }
  | { do: 'hide'; id: string; hidden: boolean }
  | { do: 'notices'; since: number; from: number }
  | { do: 'names'; refs: readonly string[]; from: number }
  | { do: 'figures'; ids: readonly string[] }
  | { do: 'file'; file: PostBody['files'][number] }
  | { do: 'file_ready'; id: string }
  | { do: 'draft'; post: PostBody }
  | { do: 'draft_ready'; id: string }
  | { do: 'publish'; id: string }
  | { do: 'post'; post: PostBody; key: string | null }
  | { do: 'look'; id: string }
  | { do: 'one'; id: string }
  | { do: 'list'; since: number; before: number | null }
  | PartCall;
export interface Call {
  /** null: the request names none (`accounts`, an upload). */
  account: string | null;
  token: string | null;
  ask: Ask;
}

type Check = (x: unknown) => boolean;
const isBag = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const words: Check = (x) => typeof x === 'string';
const number: Check = (x) => typeof x === 'number';
const flag: Check = (x) => typeof x === 'boolean';
const orNull =
  (check: Check): Check =>
  (x) =>
    x === null || check(x);
const listOf =
  (check: Check): Check =>
  (x) =>
    Array.isArray(x) && x.every(check);
/** Exactly these members. */
const exact =
  (members: Readonly<Record<string, Check>>): Check =>
  (x) =>
    isBag(x) &&
    Object.keys(x).length === Object.keys(members).length &&
    Object.entries(members).every(([key, check]) => Object.hasOwn(x, key) && check(x[key]));

const FILE = exact({
  name: words,
  kind: (x) => x === 'picture' || x === 'video',
  format: words,
  codec: orNull(words),
  width: number,
  height: number,
  bytes: number,
  seconds: orNull(number),
  alt: words,
  ai: orNull(flag),
  url: orNull(words),
});
const POST = exact({
  text: words,
  title: orNull(words),
  link: orNull(exact({ url: words, title: orNull(words) })),
  options: (x) => isBag(x) && Object.values(x).every(words),
  files: listOf(FILE),
  ids: listOf(words),
});

const EDIT = exact({ text: words });
const ANSWER = exact({ post: words, text: words });
const HIDE = exact({ hidden: flag });

const refuse = (code: Refusal): Ask => ({ do: 'refuse', code });
const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

/** All bytes a request brings, those around a part of a file too. */
function sizeOf({ body, bodyOf }: WireRequest): number {
  const whole = typeof body === 'string' ? bytesOf(body) : (body?.length ?? 0);
  if (bodyOf === undefined) return whole;
  const around = bytesOf(bodyOf.before ?? '') + bytesOf(bodyOf.after ?? '');
  return whole + bodyOf.to - bodyOf.from + around;
}
function json(body: WireRequest['body']): unknown {
  try {
    const text =
      typeof body === 'string' ? body : new TextDecoder('utf-8', { fatal: true }).decode(body);
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
const header = (r: WireRequest, name: string): string | null =>
  Object.entries(r.headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? null;
const addressOf = (r: WireRequest): URL | null => {
  try {
    return new URL(r.url);
  } catch {
    return null;
  }
};
/** The parts of the path after the first `/`. */
const pathOf = (url: URL): string[] => url.pathname.slice(1).split('/');

const RANGE = /^bytes ([0-9]{1,12})-([0-9]{1,12})\/([0-9]{1,12})$/;
function rangeOf(r: WireRequest): { from: number; to: number; total: number } | null {
  const [, from, last, total] = RANGE.exec(header(r, 'content-range') ?? '') ?? [];
  if (from === undefined || last === undefined || total === undefined) return null;
  return { from: Number(from), to: Number(last) + 1, total: Number(total) };
}

/** What a request is for, by its address alone; null: nothing this network knows. */
export function opOf(r: WireRequest, network: Network): PretendedOp | null {
  const url = addressOf(r);
  if (url === null) return null;
  if (url.host === uploadHostOf(network)) {
    const range = rangeOf(r);
    const isLast = range !== null && range.to === range.total;
    return isLast && lastPartPublishes(network) ? 'publish' : 'prepare';
  }
  if (url.host !== hostOf(network)) return null;
  const [what, id, then] = pathOf(url);
  if (what === 'accounts' || what === 'granted' || what === 'facts') return 'accounts';
  if (what === 'comments' || what === 'notices' || what === 'names') return 'comments';
  if (what === 'figures') return 'figures';
  if (what === 'files') return 'prepare';
  if (what === 'posts' && r.method === 'DELETE') return 'remove';
  if (what === 'posts' && then === 'edit') return 'edit';
  if (what === 'posts') return id === undefined && r.method === 'POST' ? 'publish' : 'look';
  if (what !== 'drafts') return null;
  if (then === 'publish') return 'publish';
  return id === undefined || then === 'ready' ? 'prepare' : 'look';
}

function readPart(r: WireRequest, id: string): Ask {
  const range = rangeOf(r);
  const { bodyOf } = r;
  if (range === null) return refuse('part');
  // The bytes themselves have to be those the header names, and nothing around them.
  const isOther =
    bodyOf !== undefined &&
    (bodyOf.from !== range.from ||
      bodyOf.to !== range.to ||
      Boolean(bodyOf.before || bodyOf.after));
  if (isOther || sizeOf(r) !== range.to - range.from) return refuse('part');
  return { do: 'part', file: id, ...range, name: bodyOf?.mediaId ?? null };
}

function readList(url: URL): Ask {
  const before = url.searchParams.get('before');
  if (before !== null && !/^[0-9]{1,9}$/.test(before)) return refuse('page');
  try {
    const since = msOf(url.searchParams.get('since') ?? '');
    return { do: 'list', since, before: before === null ? null : Number(before) };
  } catch {
    return refuse('since');
  }
}

/** An offset or a number in an address; null: not there; NaN: something else. */
function countIn(url: URL, key: string): number | null {
  const text = url.searchParams.get(key);
  if (text === null) return null;
  return /^[0-9]{1,9}$/.test(text) ? Number(text) : Number.NaN;
}

function readComments(url: URL): Ask {
  const post = url.searchParams.get('post');
  const before = countIn(url, 'page');
  if (post === null || Number.isNaN(before)) return refuse('page');
  return { do: 'comments', post, under: url.searchParams.get('under'), before };
}

function readNotices(url: URL): Ask {
  const from = countIn(url, 'page') ?? 0;
  if (Number.isNaN(from)) return refuse('page');
  try {
    return { do: 'notices', since: msOf(url.searchParams.get('since') ?? ''), from };
  } catch {
    return refuse('since');
  }
}

function readNames(url: URL): Ask {
  const from = countIn(url, 'page') ?? 0;
  const refs = json(url.searchParams.get('refs') ?? '');
  const isList = listOf(words)(refs) && !Number.isNaN(from);
  return isList ? { do: 'names', refs: refs as string[], from } : refuse('refs');
}

function readAsk(r: WireRequest, url: URL): Ask {
  const [what = '', id, then, ...more] = pathOf(url);
  const route = [r.method, what, id === undefined ? '' : ':', then ?? '', ...more].join(' ').trim();
  const isFit = (check: Check, x: unknown) => header(r, 'content-type') !== null && check(x);
  const told = r.method === 'POST' && r.body !== undefined ? json(r.body) : undefined;
  const isBodiless = r.method === 'GET' || r.method === 'DELETE';
  if (isBodiless && r.body !== undefined) return refuse('body');
  switch (route) {
    case 'GET accounts': {
      const from = countIn(url, 'page') ?? 0;
      return Number.isNaN(from) ? refuse('page') : { do: 'accounts', from };
    }
    case 'GET granted':
      return { do: 'granted' };
    case 'GET facts':
      return { do: 'facts' };
    case 'POST posts : edit':
      return isFit(EDIT, told)
        ? { do: 'edit', id: id ?? '', text: (told as { text: string }).text }
        : refuse('body');
    case 'DELETE posts :':
      return { do: 'remove', id: id ?? '' };
    case 'GET comments':
      return readComments(url);
    case 'GET comments :':
      return { do: 'comment', id: id ?? '' };
    case 'POST comments : answers':
      return isFit(ANSWER, told)
        ? { do: 'answer', id: id ?? '', ...(told as { post: string; text: string }) }
        : refuse('body');
    case 'POST comments : hide':
      return isFit(HIDE, told)
        ? { do: 'hide', id: id ?? '', hidden: (told as { hidden: boolean }).hidden }
        : refuse('body');
    case 'GET notices':
      return readNotices(url);
    case 'GET names':
      return readNames(url);
    case 'GET figures':
      return { do: 'figures', ids: (url.searchParams.get('ids') ?? '').split(',') };
    case 'POST files':
      return isFit(FILE, told)
        ? { do: 'file', file: told as PostBody['files'][number] }
        : refuse('body');
    case 'GET files : ready':
      return { do: 'file_ready', id: id ?? '' };
    case 'POST drafts':
      return isFit(POST, told) ? { do: 'draft', post: told as PostBody } : refuse('body');
    case 'GET drafts : ready':
      return { do: 'draft_ready', id: id ?? '' };
    case 'GET drafts :':
      return { do: 'look', id: id ?? '' };
    case 'POST drafts : publish':
      return { do: 'publish', id: id ?? '' };
    case 'POST posts':
      return isFit(POST, told)
        ? { do: 'post', post: told as PostBody, key: header(r, 'idempotency-key') }
        : refuse('body');
    case 'GET posts :':
      return { do: 'one', id: id ?? '' };
    case 'GET posts':
      return readList(url);
    default:
      return refuse('unknown_address');
  }
}

const PLACEHOLDER = 'Bearer {{secret:oauthAccessToken}}';

/** What `r` asks of `network`. `token`: the one the server put in the place of the secret. */
export function readCall(r: WireRequest, token: string | null, network: Network): Call {
  const none = (code: Refusal): Call => ({ account: null, token, ask: refuse(code) });
  const url = addressOf(r);
  if (url === null || url.protocol !== 'https:') return none('unknown_address');
  if (r.body !== undefined && r.bodyOf !== undefined) return none('two_bodies');
  if (sizeOf(r) > OUR_LIMITS.requestBytes) return none('request_too_large');
  if (url.host === uploadHostOf(network)) {
    const [what, id, ...more] = pathOf(url);
    const isOurs = r.method === 'PUT' && what === 'files' && id !== undefined && more.length === 0;
    if (!isOurs || r.uploadOf === undefined) return none('unknown_address');
    return { account: null, token: null, ask: readPart(r, id) };
  }
  if (url.host !== hostOf(network) || r.uploadOf !== undefined) return none('unknown_address');
  if (r.bodyOf !== undefined) return none('body');
  const sent = header(r, 'authorization');
  const isSigned = sent === PLACEHOLDER || (token !== null && sent === `Bearer ${token}`);
  const ask = readAsk(r, url);
  const named = url.searchParams.getAll('account');
  const isForAll = url.pathname === '/accounts' || url.pathname === '/granted';
  const isOne = isForAll ? named.length === 0 : named.length === 1;
  const isSame = r.account === undefined || r.account === named[0];
  if (!isOne || !isSame) return none('account');
  return { account: named[0] ?? null, token: isSigned ? token : null, ask };
}
