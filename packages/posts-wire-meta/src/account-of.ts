// Whose account a finished request acts on, so that the server can refuse one for a foreign account. Only
// what this package writes is known: its headers, names, lists of fields and paths. Every other request is
// null and is not sent, or a TypeError. The request is read as the wire wrote it, with its placeholders, and
// never normalised: a host, a version or a path that is only nearly ours is unknown. Only a path of the
// person's own (`me`) is looked for behind every host and version, because a null is sent there.
import type { WireAccount, WireRequest } from '@erp/posts';
import { API_VERSION, HOST } from './constants.ts';
import { at, idOf } from './read.ts';
import { checkBody, get, headersFor, objectId, PROOF } from './request.ts';

/** The account a call is for, as the address takes it: one number, never a post. */
export function accountId(account: WireAccount): string {
  const id = idOf(account.externalId);
  if (id === null) throw new TypeError('the account must be 1 to 20 digits');
  return id;
}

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

/**
 * Every list a request may ask for with `fields`, word for word, by wire and edge (`''`: the object itself);
 * `me` holds that of the person, for both wires. The builders take their list from here. Closed, and no
 * pattern: `feed`, `conversations` and `access_token` are plain names too.
 */
export const FIELDS = {
  me: { accounts: 'id,name,username,tasks,instagram_business_account{id,username,name}' },
  facebook: {
    '': {
      reel: 'status',
      comment: 'id,message,created_time,from{id,name},parent{id}',
      page: 'id',
    },
    comments: { comments: 'id,message,created_time,from{id,name},parent{id}' },
    feed: {
      look: 'id,message,created_time,is_published,from{id},application{id},attachments{unshimmed_url,url}',
    },
  },
  instagram: {
    '': {
      container: 'status_code,status',
      comment: 'id,text,timestamp,username,from{id,username},user,hidden,parent_id,media{id}',
    },
    comments: { comments: 'id,text,timestamp,username,from{id,username},user,hidden,parent_id' },
    replies: { replies: 'id,text,timestamp,username,from{id,username},user,hidden,parent_id' },
    media: { look: 'id,caption,permalink,timestamp' },
    content_publishing_limit: { limit: 'config,quota_usage' },
  },
} as const;
type Wire = 'facebook' | 'instagram';

/** Members that carry a credential, or make Meta read a request as another one or as several. */
const FORBIDDEN: ReadonlySet<string> = new Set([
  'access_token',
  'appsecret_proof',
  'asyncbatch',
  'batch',
  'id',
  'ids',
  'include_headers',
  'method',
]);
/** The names a query of ours has, before the proof. */
const IN_QUERY: ReadonlySet<string> = new Set([
  'fields',
  'filter',
  'order',
  'limit',
  'after',
  'hide',
  'metric',
  'period',
]);
const START = `https://${HOST}/${API_VERSION}/`;
/** Signs that a reader of addresses drops or changes, or reads as the end of a member. */
const UNSAFE = /[\s\p{Cc}\\#;]/u;
/**
 * A part `me` anywhere in a path, as a reader sees it that has resolved dots and escapes: behind any
 * version or none, and behind an escaped slash too. No word of ours begins so (`media` goes on).
 */
const ME = /(?:^|[/\\])me(?![a-z\d_])/i;

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

interface Seen {
  method: WireRequest['method'];
  /** The id the path begins with, one number or two. */
  id: string;
  /** What follows it, `''` for nothing. */
  edge: string;
  /** The names in the query, but for the proof. */
  query: readonly string[];
  /** The names in the body; null: there is none. */
  body: readonly string[] | null;
  /** What `fields` asks for: a list of ours; null: there is none. */
  fields: string | null;
}

/** null: a broken escape. */
function decoded(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** Each escape undone by itself, so that a broken one beside it hides nothing; only ASCII is read here. */
const unescaped = (text: string): string =>
  text.replace(/%[\da-f]{2}/gi, (sign) => String.fromCharCode(Number.parseInt(sign.slice(1), 16)));

/**
 * Whether the address is one of the person's own (`me`), whatever host or version stands before it: Meta
 * answers those too, and the sender lets a null through for the lists of the person.
 */
function isOfPerson(url: string): boolean {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    // No address at all: the text itself is looked at.
    path = url.split(/[?#]/, 1)[0] as string;
  }
  return ME.test(unescaped(path));
}

/** `ids[]` is `ids` to the reader at the other end. */
const isForbidden = (name: string) => FORBIDDEN.has(name.split('[', 1)[0] as string);

/** The members of a query of ours without the proof, which stands last; null: it is none of ours. */
function readQuery(query: string): ReadonlyMap<string, string> | null {
  const parts = query.split('&');
  let isOurs = parts.at(-1) === PROOF;
  if (isOurs) parts.pop();
  const members = new Map<string, string>();
  for (const part of parts) {
    const [raw = '', ...rest] = part.split('=');
    const name = decoded(raw.replaceAll('+', ' '));
    if (name !== null && isForbidden(name)) {
      throw new TypeError('the query holds a member that no request may have');
    }
    const value = rest.length === 0 ? null : decoded(rest.join('='));
    if (!IN_QUERY.has(raw) || members.has(raw) || value === null || value.includes('{{')) {
      isOurs = false;
    } else members.set(raw, value);
  }
  return isOurs ? members : null;
}

/** The names of the members of a body of ours; null: it is none. No text in a value is judged by its words. */
function namesOfBody(body: string | Uint8Array): readonly string[] | null {
  let text: string;
  let json: unknown;
  let written: string;
  try {
    text = typeof body === 'string' ? body : utf8.decode(body);
    json = JSON.parse(text);
    checkBody(json);
    written = JSON.stringify(json);
  } catch (error) {
    // Of these only `checkBody` has found something; the rest is no JSON, no UTF-8, or too deep.
    if (error instanceof TypeError && json !== undefined) throw error;
    return null;
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const names = Object.keys(json);
  if (names.some(isForbidden)) {
    throw new TypeError('the body holds a member that no request may have');
  }
  // Of a member that stands twice only the last was seen here, and Meta may read the first.
  if (written !== text) return null;
  return names.every((name) => /^[a-z_]+$/.test(name) && name !== 'fields') ? names : null;
}

/** Exactly the headers that `request.ts` writes. */
function hasOurHeaders(r: WireRequest): boolean {
  const ours = headersFor(r.body !== undefined);
  // Every name a sender could find: also one that is inherited, or that a list of the names leaves out.
  const names = new Set<string | symbol>(Reflect.ownKeys(r.headers));
  for (const name in r.headers) names.add(name);
  const isOurs = (name: string | symbol) =>
    typeof name === 'string' &&
    Object.hasOwn(ours, name) &&
    Object.hasOwn(r.headers, name) &&
    r.headers[name] === ours[name];
  return names.size === Object.keys(ours).length && [...names].every(isOurs);
}

/** Whether it is `accounts` or `granted` of `accounts.ts`, sign for sign. */
function isListOfPerson(r: WireRequest): boolean {
  const after = /&after=([^&]*)&/.exec(r.url)?.[1];
  const page = after === undefined ? null : decoded(after);
  const lists = [
    get('/me/accounts', { fields: FIELDS.me.accounts, limit: 100, after: page }),
    get('/me/permissions', {}),
  ];
  const isBare = r.method === 'GET' && r.body === undefined && r.bodyOf === undefined;
  return isBare && hasOurHeaders(r) && lists.some(({ url }) => url === r.url);
}

/** What the address, the headers and the body say; null: no request of ours, or one that names no account. */
function seen(r: WireRequest, wire: Wire): Seen | null {
  const { method, url, body } = r;
  // An upload is held by its address, which the sender compares with the one Meta handed out.
  if (r.uploadOf !== undefined) return null;
  // The sender lets a null through for the lists of the person, so what is only nearly one of them must
  // not be null: without our `fields` Meta answers the token of every Page. Asked before the start of
  // the address is: Meta answers `/me/accounts` without a version, and with another one, as well.
  if (isOfPerson(url)) {
    if (isListOfPerson(r)) return null;
    throw new TypeError('the request is none of the lists of the person');
  }
  if (!url.startsWith(START) || r.bodyOf !== undefined || UNSAFE.test(url)) return null;
  if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') return null;
  const rest = url.slice(START.length);
  const cut = rest.indexOf('?');
  const path = cut < 0 ? rest : rest.slice(0, cut);
  const query = readQuery(cut < 0 ? '' : rest.slice(cut + 1));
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
  if (!hasOurHeaders(r)) return null;
  const fields = query.get('fields');
  if (fields !== undefined) {
    const lists: unknown[] = Object.values(at(FIELDS[wire], edge) ?? {});
    if (method !== 'GET' || !lists.includes(fields)) return null;
  }
  return { method, id, edge, query: [...query.keys()], body: names, fields: fields ?? null };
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

/** A body of exactly this one member, and nothing in the query beside the proof. */
const alone = ({ body, query }: Seen, name: string) =>
  body?.length === 1 && body[0] === name && query.length === 0;

export function accountOfFacebook(r: WireRequest): string | null {
  const s = seen(r, 'facebook');
  if (s === null) return null;
  const { method, id, edge } = s;
  const read = method === 'GET';
  const write = method === 'POST';
  // The Page asked for by its id: the one list whose address names the account and no object of it.
  if (s.fields === FIELDS.facebook[''].page) {
    return idOf(id) === null || carried(r) === null ? null : named(r, id);
  }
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
  const s = seen(r, 'instagram');
  if (s === null || idOf(s.id) === null) return null;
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
