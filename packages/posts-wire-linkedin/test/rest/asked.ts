// A request as LinkedIn sees it: address, headers and body, and nothing of what our own transport adds
// (`account`, `uploadOf`). What every request has to bring stands in docs/research/posting-linkedin.md,
// "Common to every request".

import type { WireRequest } from '@erp/posts';
import type { PretendedOp } from '@erp/posts/stand-in';
import { badPath, badQuery, no, noToken, unknown } from './answers.ts';
import { type Address, readAddress, type Value } from './restli.ts';
import type { Bag } from './turn.ts';

export const API = 'api.linkedin.com';
export const UPLOADS = 'www.linkedin.com';
const BEARER = 'Bearer {{secret:oauthAccessToken}}';
const URN = /^urn:li:([A-Za-z]+):(.+)$/;

export interface Asked {
  r: WireRequest;
  method: WireRequest['method'];
  /** `rest` or `v2`. */
  root: string;
  resource: string;
  /** The parts of the path behind the resource. */
  keys: readonly string[];
  query: Address['query'];
  pairs: Address['pairs'];
  header(name: string): string | null;
}

/** What a request is for, by its address alone: a fault for one of these meets it. */
export function opsOf(r: WireRequest): readonly PretendedOp[] {
  const [, host, resource, key] =
    /^https:\/\/([^/]+)\/(?:rest\/|v2\/)?([^/?]+)(?:\/([^/?]+))?/.exec(r.url) ?? [];
  if (host === UPLOADS) return ['prepare'];
  switch (resource) {
    case 'images':
    case 'videos':
      return ['prepare'];
    case 'posts':
      if (r.method === 'DELETE') return ['remove'];
      if (r.method === 'GET') return ['look'];
      return [key === undefined ? 'publish' : 'edit'];
    case 'organizationAcls':
      return ['accounts'];
    // The names of our accounts and those of organisations that comment are one and the same request.
    case 'organizationsLookup':
      return ['accounts', 'comments'];
    case 'socialActions':
    case 'organizationalEntityNotifications':
    case 'people':
      return ['comments'];
    case 'organizationalEntityShareStatistics':
      return ['figures'];
    default:
      return [];
  }
}

const headerOf =
  (r: WireRequest) =>
  (name: string): string | null =>
    Object.entries(r.headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? null;

/** Whether the token comes with it. Without it nobody is signed in. */
export const isSigned = (r: WireRequest): boolean => headerOf(r)('authorization') === BEARER;

export function askedOf(r: WireRequest): Asked {
  const header = headerOf(r);
  const address = readAddress(r.url);
  if (address === 'path') throw badPath();
  if (address === 'query') throw badQuery();
  if (address === 'address' || address.host !== API) throw unknown('another host');
  const [root = '', resource = '', ...keys] = address.path;
  if (root !== 'rest' && !(root === 'v2' && resource === 'people')) throw unknown(root);
  if (!isSigned(r)) throw noToken();
  if (header('x-restli-protocol-version') !== '2.0.0') throw badQuery();
  if (root === 'rest') {
    const version = header('linkedin-version');
    if (version === null) throw no(400, 'A version must be present.', 'VERSION_MISSING');
    if (version !== '202611') {
      throw no(426, `Requested version ${version} is not active`, 'NONEXISTENT_VERSION');
    }
  }
  if (r.bodyOf !== undefined) throw unknown('bytes of a file outside of an upload');
  const { query, pairs } = address;
  return { r, method: r.method, root, resource, keys, query, pairs, header };
}

export const isBag = (x: unknown): x is Bag =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

export function bodyOf({ r, header }: Asked): Bag {
  const isJson = header('content-type')?.split(';')[0] === 'application/json';
  if (r.body === undefined || !isJson) throw no(400, 'Bad Request');
  const text = typeof r.body === 'string' ? r.body : new TextDecoder().decode(r.body);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw no(400, 'Error parsing request body to json');
  }
  if (!isBag(body)) throw no(400, 'Error parsing request body to json');
  return body;
}

/** Every parameter of the query: `needed` are there, and none stands there that is not named here. */
export function only({ query }: Asked, needed: readonly string[], more: readonly string[] = []) {
  const names = [...query.keys()];
  const isRight =
    needed.every((one) => query.has(one)) &&
    names.every((one) => needed.includes(one) || more.includes(one));
  if (!isRight) throw badQuery();
}
export function wordIn({ query }: Asked, name: string): string | null {
  const value = query.get(name) ?? null;
  if (value !== null && typeof value !== 'string') throw badQuery();
  return value;
}
export function listIn({ query }: Asked, name: string): readonly Value[] {
  const value = query.get(name) ?? [];
  if (!Array.isArray(value)) throw badQuery();
  return value;
}
export function wordsIn(asked: Asked, name: string): readonly string[] {
  const list = listIn(asked, name);
  if (!list.every((one) => typeof one === 'string')) throw badQuery();
  return list;
}

/** What stands behind `urn:li:<type>:`, or null. */
export function idOf(urn: unknown, type: string): string | null {
  const [, kind, id = null] = typeof urn === 'string' ? (URN.exec(urn) ?? []) : [];
  return kind === type ? id : null;
}

/**
 * One page of `rows`: `paging` says `start` and `count` as they were asked for, and has a link `next` while
 * entries are left. `most`: the largest `count` a page of LinkedIn's names.
 */
export function cut(asked: Asked, rows: readonly unknown[], most = 1_000) {
  const number = (name: string, or: number): number => {
    const text = wordIn(asked, name);
    if (text !== null && !/^[0-9]{1,9}$/.test(text)) throw badQuery();
    return text === null ? or : Number(text);
  };
  const start = number('start', 0);
  const count = number('count', 10);
  if (count < 1 || count > most) throw badQuery();
  const to = start + count;
  const left = asked.pairs.filter(([name]) => name !== 'start');
  const query = [...left, ['start', `${to}`]].map(([name, value]) => `${name}=${value}`).join('&');
  const path = asked.r.url.replace(/^https:\/\/[^/]+|\?.*$/g, '');
  const next = { type: 'application/json', rel: 'next', href: `${path}?${query}` };
  return {
    paging: { start, count, links: to < rows.length ? [next] : [] },
    elements: rows.slice(start, to),
  };
}
