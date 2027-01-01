// Whose account a finished request acts on, so that the server can refuse one for a foreign account
// (Q58.1108). Only the requests this package writes are known, each by host, path and method; every other
// one is null, also when it carries an `account`, and is not sent.
//
// The ids of posts, comments, pictures and videos name no account. Where one of them stands in a request,
// also beside our own organisation, the token alone is the guard, and one person's token can serve several
// pages (`TOKEN_ALONE` in test/whole.test.ts lists them by name). So the caller takes such an id only from
// what it stored for this very account. The numbers and persons asked about in `organizationsLookup` and
// `people` are compared by nobody either: there is only a name to read there, and the same request asks for the
// names of others.
import type { PostWire, WireRequest } from '@erp/posts';
import { ADDRESS } from './errors.ts';
import { commentOf, isPostUrn, organizationIdOf, videoUrn } from './ids.ts';
import { readJson } from './json.ts';
import { at } from './read.ts';

/** Members that name whom a request acts for, wherever they stand in address and body. */
const OWNERS = ['author', 'owner', 'actor', 'organizationalEntity', 'organization'];

function decoded(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/**
 * The members of a query, decoded; null when one is not written as `request.ts` writes it: an encoded name
 * could be a second `author`. A TypeError for a member that stands twice, for nobody knows which counts.
 */
function membersOf(query: string | undefined): Map<string, string> | null {
  const members = new Map<string, string>();
  for (const member of query === undefined ? [] : query.split('&')) {
    const parts = /^([A-Za-z]\w*)=(.*)$/s.exec(member);
    const value = decoded(parts?.[2] ?? '');
    if (parts === null || value === null) return null;
    const name = parts[1] as string;
    if (members.has(name)) throw new TypeError('a member of the query stands twice');
    members.set(name, value);
  }
  return members;
}

/**
 * The JSON of a body; undefined for one that is not written as `request.ts` writes it. A member that stands
 * twice is lost in reading, and LinkedIn may read the other one.
 */
function jsonOf({ body }: WireRequest): unknown {
  if (body === undefined) return undefined;
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  const json = readJson(bytes);
  try {
    return JSON.stringify(json) === new TextDecoder().decode(bytes) ? json : undefined;
  } catch {
    // A nesting that could be read and is too deep to be written.
    return undefined;
  }
}

/** The value of a header, whatever the case of its name; undefined without it. */
const headerOf = ({ headers }: WireRequest, name: string): string | undefined =>
  Object.entries(headers).find(([own]) => own.toLowerCase() === name)?.[1];

/** Where a request names its account: a URN in address or body, or the member `account`. */
type Place = { urn: unknown } | 'account';

/** The table of the shapes; null for a request that is none of them. */
function placeOf(
  r: WireRequest,
  path: readonly (string | null)[],
  query: ReadonlyMap<string, string>,
  body: unknown,
): Place | null {
  const [version, resource, name, below, id, ...more] = path;
  const get = r.method === 'GET';
  // A POST of ours has no other member than those named here.
  const plainPost = r.method === 'POST' && query.size === 0;
  const restliMethod = headerOf(r, 'x-restli-method');
  // It would make another request of this one.
  if (more.length > 0 || headerOf(r, 'x-http-method-override') !== undefined) return null;
  if (version === 'v2')
    return get && resource === 'people' && name === undefined ? 'account' : null;
  if (version !== 'rest') return null;

  if (name === undefined) {
    switch (resource) {
      // Without `account` it is the list of accounts, which is for the sign-in, as `organizationAcls` is.
      case 'organizationsLookup':
        return get ? 'account' : null;
      case 'posts':
        if (get) return query.get('q') === 'author' ? { urn: query.get('author') } : null;
        return plainPost && restliMethod === undefined ? { urn: at(body, 'author') } : null;
      case 'organizationalEntityNotifications':
      case 'organizationalEntityShareStatistics':
        return get ? { urn: query.get('organizationalEntity') } : null;
      case 'images':
      case 'videos': {
        if (get) return resource === 'images' && query.has('ids') ? 'account' : null;
        if (r.method !== 'POST' || query.size !== 1) return null;
        const action = query.get('action');
        if (action === 'initializeUpload') {
          return { urn: at(body, 'initializeUploadRequest', 'owner') };
        }
        return action === 'finalizeUpload' && resource === 'videos' ? 'account' : null;
      }
      default:
        return null;
    }
  }

  if (resource === 'posts' && below === undefined && isPostUrn(name)) {
    if (get || r.method === 'DELETE') return 'account';
    return plainPost && restliMethod === 'PARTIAL_UPDATE' ? 'account' : null;
  }
  if (resource === 'videos' && below === undefined) {
    return get && videoUrn(name) !== null ? 'account' : null;
  }
  if (resource !== 'socialActions' || below !== 'comments') return null;
  if (id !== undefined) {
    // One comment, under the thread of its own URN: together they are that URN again.
    const comment = commentOf(`urn:li:comment:(${name},${id})`);
    return get && comment?.thread === name && comment.id === id ? 'account' : null;
  }
  const isComment = commentOf(name)?.urn === name;
  if (get) return isComment || isPostUrn(name) ? 'account' : null;
  return plainPost && isComment ? { urn: at(body, 'actor') } : null;
}

/**
 * Whom address and body name as the one acted for, at any depth: a change can carry an author in its `$set`,
 * several things at once one in each element. null stands for one who is no organisation by its number (a
 * person, a brand, an older URN): he is not our account either. Of the other members of the query an
 * organisation counts too. Texts are not searched.
 */
function namedIn(query: ReadonlyMap<string, string>, body: unknown): (string | null)[] {
  const holders: unknown[] = [Object.fromEntries(query), body];
  // The list grows while it is walked, so no depth is too much for it.
  for (const holder of holders) {
    if (typeof holder !== 'object' || holder === null) continue;
    for (const inner of Object.values(holder)) holders.push(inner);
  }
  const owners = holders
    .flatMap((x) => OWNERS.map((name) => at(x, name)))
    .filter((x) => x !== undefined);
  const beside = [...query.values()].filter((x) => organizationIdOf(x) !== null);
  return [...owners, ...beside].map(organizationIdOf);
}

export const accountOf: PostWire['accountOf'] = (r) => {
  const parts = ADDRESS.exec(r.url);
  // An upload goes to an address that LinkedIn handed out for it, and names nobody.
  if (r.uploadOf !== undefined || parts === null) return null;
  // Only an upload sends a file. It would go out in the place of the body that is read here.
  if (r.bodyOf !== undefined) return null;
  const query = membersOf(parts[2]);
  if (query === null) return null;
  const body = jsonOf(r);
  // Whom a body that cannot be read names, nobody knows, also where `account` is carried beside it.
  if (r.body !== undefined && body === undefined) return null;
  const path = (parts[1] as string).split('/');
  // The names are ours and stand plain; the two values are encoded.
  const place = placeOf(
    r,
    path.map((part, i) => (i === 2 || i === 4 ? decoded(part) : part)),
    query,
    body,
  );
  if (place === null) return null;
  const own = place === 'account' ? (r.account ?? null) : organizationIdOf(place.urn);
  if (own === null) return null;
  const named = namedIn(query, body);
  if (r.account !== undefined) named.push(r.account);
  if (named.some((id) => id !== own)) throw new TypeError('the request names two accounts');
  return own;
};
