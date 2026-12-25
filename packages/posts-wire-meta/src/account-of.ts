// Whose account a finished request acts on, so that the server can refuse one for a foreign account. Only
// the shapes of this package are known; every other request is null and is not sent. The address is read
// as it is written, never normalised: a host, a version or a path that is only nearly ours is unknown.
import type { WireAccount, WireRequest } from '@erp/posts';
import { API_VERSION, HOST } from './constants.ts';
import { readJson } from './json.ts';
import { idOf } from './read.ts';
import { objectId } from './request.ts';

/**
 * What a request about an object carries as `account`: none when the id is a post `<a>_<b>` whose `a` is
 * the account's own, for the address names it then; else the account's id.
 */
export function objectAccount(
  account: WireAccount,
  id: string,
  isPost: boolean,
): string | undefined {
  const [first, second] = objectId(id).split('_');
  return isPost && second !== undefined && first === account.externalId
    ? undefined
    : account.externalId;
}

/** Members that make Meta read a request as another one, or as several. */
const FORBIDDEN: ReadonlySet<string> = new Set(['ids', 'id', 'method', 'batch']);
const START = `https://${HOST}/${API_VERSION}/`;
/** Signs that a reader of addresses drops or changes. */
const UNSAFE = /[\s\p{Cc}\\#]/u;

interface Seen {
  method: WireRequest['method'];
  /** The id the path begins with, one number or two; `me` for the person's own lists. */
  id: string;
  /** What follows it, `''` for nothing. */
  edge: string;
  /** The names in the query, but for the proof. */
  query: readonly string[];
  /** The names in the body; null: there is none. */
  body: readonly string[] | null;
}

function namesOfQuery(query: string): readonly string[] | null {
  const names: string[] = [];
  let plain = true;
  for (const part of query === '' ? [] : query.split('&')) {
    const raw = part.split('=', 1)[0] as string;
    let name: string;
    try {
      name = decodeURIComponent(raw.replaceAll('+', ' '));
    } catch {
      return null;
    }
    // `ids[]` is `ids` to the reader at the other end.
    if (FORBIDDEN.has(name.split('[', 1)[0] as string)) {
      throw new TypeError('the query holds a member that names another request');
    }
    // We never write a name in another form.
    if (!/^[a-z_]+$/.test(raw)) plain = false;
    else if (raw !== 'appsecret_proof') names.push(raw);
  }
  return plain ? names : null;
}

/** The names of the members of a JSON object; null: the body is none. */
function namesOfBody(body: string | Uint8Array): readonly string[] | null {
  const json = readJson(typeof body === 'string' ? new TextEncoder().encode(body) : body);
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const names = Object.keys(json);
  if (names.some((name) => FORBIDDEN.has(name.split('[', 1)[0] as string))) {
    throw new TypeError('the body holds a member that names another request');
  }
  return names;
}

/** What the address and the body say; null: no request of ours. */
function seen(r: WireRequest): Seen | null {
  const { method, url, body } = r;
  if (r.uploadOf !== undefined || r.bodyOf !== undefined) return null;
  if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') return null;
  if (!url.startsWith(START) || UNSAFE.test(url)) return null;
  const rest = url.slice(START.length);
  const cut = rest.indexOf('?');
  const path = cut < 0 ? rest : rest.slice(0, cut);
  const query = namesOfQuery(cut < 0 ? '' : rest.slice(cut + 1));
  const names = body === undefined ? null : namesOfBody(body);
  if (query === null || (body !== undefined && names === null)) return null;
  const numbers = path
    .split('/')
    .flatMap((part) => part.split('_').filter((n) => idOf(n) !== null));
  if (new Set(numbers).size !== numbers.length) {
    throw new TypeError('an id stands twice in the path');
  }
  const [id = '', edge = '', ...more] = path.split('/');
  if (more.length > 0 || path.endsWith('/')) return null;
  // Neither GET nor DELETE of ours has a body.
  if (method !== 'POST' && names !== null) return null;
  return { method, id, edge, query, body: names };
}

/** The account of a row that names it in the address. */
function named(r: WireRequest, id: string): string {
  if (r.account !== undefined && r.account !== id) {
    throw new TypeError('the request names two accounts');
  }
  return id;
}

/** What the request carries; a text that is no id counts as none. */
const carried = (r: WireRequest): string | null => idOf(r.account);

const isMe = ({ method, id, edge }: Seen) =>
  method === 'GET' && id === 'me' && (edge === 'accounts' || edge === 'permissions');

/** A body of exactly this one member, and nothing in the query beside the proof. */
const alone = ({ body, query }: Seen, name: string) =>
  body?.length === 1 && body[0] === name && query.length === 0;

export function accountOfFacebook(r: WireRequest): string | null {
  const s = seen(r);
  if (s === null || isMe(s)) return null;
  const { method, id, edge } = s;
  const read = method === 'GET';
  const write = method === 'POST';
  if (idOf(id) !== null) {
    if (edge === 'feed' || edge === 'subscribed_apps') {
      return read || write ? named(r, id) : null;
    }
    if (edge === 'photos' || edge === 'video_reels') return write ? named(r, id) : null;
    // A video.
    if (edge === '') return !write || alone(s, 'description') ? carried(r) : null;
    if (edge === 'video_insights') return read ? carried(r) : null;
    if (edge === 'comments') return read || write ? carried(r) : null;
    return null;
  }
  const [page = '', second, ...more] = id.split('_');
  if (idOf(page) === null || idOf(second) === null || more.length > 0) return null;
  const owner = r.account === undefined ? page : carried(r);
  if (edge === '') {
    if (!write) return owner;
    // Only a comment can be hidden, and no comment names its account.
    if (alone(s, 'is_hidden')) return carried(r);
    return alone(s, 'message') ? owner : null;
  }
  if (edge === 'insights') return read ? owner : null;
  if (edge === 'comments') return read || write ? owner : null;
  return null;
}

export function accountOfInstagram(r: WireRequest): string | null {
  const s = seen(r);
  if (s === null || isMe(s) || idOf(s.id) === null) return null;
  const { method, id, edge, query, body } = s;
  const read = method === 'GET';
  const write = method === 'POST';
  if (edge === 'media') return read || write ? named(r, id) : null;
  if (edge === 'media_publish') return write ? named(r, id) : null;
  if (edge === 'content_publishing_limit') return read ? named(r, id) : null;
  if (edge === '') {
    if (!write) return carried(r);
    const hides = body === null && query.length === 1 && query[0] === 'hide';
    return hides ? carried(r) : null;
  }
  if (edge === 'insights' || edge === 'comments') return read ? carried(r) : null;
  if (edge === 'replies') return read || write ? carried(r) : null;
  return null;
}
