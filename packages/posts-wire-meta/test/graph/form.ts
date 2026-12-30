// The form Meta speaks, from docs/research/posting-meta.md alone: how a request names its thing, its fields
// and its page, and how an answer or an error looks. What the small Graph keeps and does is in `graph.ts`.
import type { WireRequest, WireResponse } from '../../../posts/src/wire.ts';

export const HOST = 'graph.facebook.com';
export const UPLOAD_HOST = 'rupload.facebook.com';
export const VERSION = 'v27.0';
export const SECOND = 1_000;
export const DAY = 86_400_000;

export interface Said {
  status: number;
  body: unknown;
}
export const told = (body: unknown): Said => ({ status: 200, body });

/** "400 for all, 403 for 200" (page of Instagram's errors); no other page names a status. */
export function failed(code: number, subcode?: number): Said {
  const error = {
    message: 'Text',
    type: 'OAuthException',
    code,
    ...(subcode === undefined ? {} : { error_subcode: subcode }),
    fbtrace_id: 'AbC',
  };
  return { status: code === 200 ? 403 : 400, body: { error } };
}

/** What ends an act without a deed: thrown inside the small Graph, never out of it. */
export class Refused extends Error {
  readonly said: Said;
  constructor(code: number, subcode?: number) {
    super(`${code}/${subcode ?? '-'}`);
    this.said = failed(code, subcode);
  }
}
/** Not there, not his, or not possible: Meta says one thing for all three. */
export const gone = () => new Refused(100, 33);
export const invalid = () => new Refused(100);

export function respond({ status, body }: Said, isHalf = false): WireResponse {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8' },
    body: isHalf ? bytes.slice(0, Math.floor(bytes.length / 2)) : bytes,
  };
}

/** `2026-12-24T09:05:00+0000`, whole seconds. */
export const stamp = (ms: number): string => new Date(ms).toISOString().replace(/\.\d+Z$/, '+0000');

// ---------- a request ----------

/** Plain JSON, because one whose act is late is kept until then. */
export interface Call {
  method: string;
  isUpload: boolean;
  /** What stands behind the version. */
  path: readonly string[];
  /** Query and body together, as Meta takes them. */
  params: Readonly<Record<string, unknown>>;
  /** null: none that Meta could read. */
  token: string | null;
  fileUrl: string | null;
  /** The request is refused with this code, whatever it asks. */
  wrong: number | null;
}

const TOKEN = '{{secret:oauthAccessToken}}';
const PROOF = '{{secret:appSecretProof}}';
export const isBag = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function bodyIn(r: WireRequest): Record<string, unknown> | null {
  if (r.body === undefined) return {};
  const isJson = /^application\/json\b/.test(r.headers['content-type'] ?? '');
  if (!isJson || r.method === 'GET' || r.method === 'DELETE') return null;
  try {
    const text = typeof r.body === 'string' ? r.body : new TextDecoder().decode(r.body);
    const body: unknown = JSON.parse(text);
    return isBag(body) ? body : null;
  } catch {
    return null;
  }
}

/** The placeholders used are exactly those declared; else our server would not send the request at all. */
function mustBeSendable(r: WireRequest): void {
  const text = [r.url, ...Object.values(r.headers)].join(' ');
  const used = [...text.matchAll(/\{\{secret:(\w+)\}\}/g)].map(([, name]) => name);
  const said = [...r.secrets].sort().join();
  if ([...new Set(used)].sort().join() !== said) throw new Error(`secrets: ${used}, not ${said}`);
  if (r.bodyOf !== undefined) throw new Error('Meta fetches every file itself');
}

export function readCall(r: WireRequest, token: string | null): Call {
  mustBeSendable(r);
  const url = new URL(r.url);
  const isUpload = url.host === UPLOAD_HOST;
  if (url.protocol !== 'https:' || (!isUpload && url.host !== HOST)) {
    throw new Error(`not Meta: ${r.url}`);
  }
  const [first = '', ...rest] = url.pathname.slice(1).split('/').map(decodeURIComponent);
  const signed = r.headers.authorization === `${isUpload ? 'OAuth' : 'Bearer'} ${TOKEN}`;
  const call = (more: Partial<Call>): Call => ({
    method: r.method,
    isUpload,
    path: isUpload ? [first, ...rest] : rest,
    params: {},
    token: signed ? token : null,
    fileUrl: r.headers.file_url ?? null,
    wrong: null,
    ...more,
  });
  if (isUpload) return call({});
  const query = [...url.searchParams].filter(([name]) => name !== 'appsecret_proof');
  const body = bodyIn(r);
  const names = [...query.map(([name]) => name), ...Object.keys(body ?? {})];
  if (names.includes('access_token')) throw new Error('a token of ours in an address or a body');
  const proof = url.searchParams.getAll('appsecret_proof');
  if (proof.length !== 1 || body === null || first !== VERSION) return call({ wrong: 100 });
  if (new Set(names).size !== names.length) return call({ wrong: 100 });
  if (proof[0] !== PROOF) return call({ wrong: 104 });
  return call({ params: { ...Object.fromEntries(query), ...body } });
}

// ---------- members ----------

/** All members are known here, or the request is refused. */
export function onlyKnown(params: Call['params'], ...known: readonly string[]): void {
  if (Object.keys(params).some((name) => !known.includes(name))) throw invalid();
}
export function textIn(params: Call['params'], name: string): string | null {
  const x = Object.hasOwn(params, name) ? params[name] : undefined;
  if (x === undefined) return null;
  if (typeof x !== 'string') throw invalid();
  return x;
}
export function flagIn(params: Call['params'], name: string): boolean | null {
  const x = Object.hasOwn(params, name) ? params[name] : undefined;
  if (x === undefined) return null;
  if (x === true || x === 'true') return true;
  if (x === false || x === 'false') return false;
  throw invalid();
}
/** A list as JSON, as the text of one, or its words with commas. */
export function listIn(params: Call['params'], name: string): unknown[] | null {
  const x = Object.hasOwn(params, name) ? params[name] : undefined;
  if (x === undefined || Array.isArray(x)) return x ?? null;
  if (typeof x !== 'string') throw invalid();
  if (!x.startsWith('[')) return x.split(',');
  try {
    return JSON.parse(x) as unknown[];
  } catch {
    throw invalid();
  }
}

// ---------- fields ----------

export interface Fields {
  [name: string]: Fields | true;
}
/** `id,from{id,name}`. */
function fieldsIn(text: string): Fields {
  let at = 0;
  const read = (isInner: boolean): Fields => {
    const found: Fields = {};
    for (;;) {
      const name = /^\w+/.exec(text.slice(at))?.[0];
      if (name === undefined) throw invalid();
      at += name.length;
      if (text[at] === '{') {
        at += 1;
        found[name] = read(true);
      } else found[name] = true;
      const sign = text[at];
      at += 1;
      if (sign === ',') continue;
      if (sign !== (isInner ? '}' : undefined)) throw invalid();
      return found;
    }
  };
  return read(false);
}

/** The fields a request asks for, or those that come unasked; every one of them is `known` there. */
export function fieldsOf(call: Call, unasked: string, known: Fields): Fields {
  const check = (asked: Fields, kind: Fields) => {
    for (const [name, inner] of Object.entries(asked)) {
      const own = Object.hasOwn(kind, name) ? kind[name] : undefined;
      if (own === undefined || (inner !== true && own === true)) throw invalid();
      if (inner !== true && own !== true) check(inner, own);
    }
  };
  const asked = fieldsIn(textIn(call.params, 'fields') ?? unasked);
  check(asked, known);
  return asked;
}

type Node = Readonly<Record<string, unknown>>;
/** Of `node` what `fieldsOf` read; `known`: the fields of its kind. An `id` comes unasked. */
export function pick(node: Node, asked: Fields, known: Fields): Node {
  const found: Record<string, unknown> = node.id === undefined ? {} : { id: node.id };
  for (const [name, inner] of Object.entries(asked)) {
    const kind = known[name] ?? true;
    const value = node[name];
    if (value === undefined) continue;
    if (kind === true || !isBag(value)) found[name] = value;
    else {
      const own = inner === true ? kind : inner;
      found[name] = Array.isArray(value.data)
        ? { data: value.data.map((one) => pick(one as Node, own, kind)) }
        : pick(value, own, kind);
    }
  }
  return found;
}

// ---------- pages ----------

const encode = (key: string) => Buffer.from(key).toString('base64url');

/**
 * One page of `items`: `most` at the most, and never more than `limit`. The address of the next one holds the
 * token, as Meta's does, and a last page names cursors too. Between two pages stands an empty one: "it is
 * possible that a page may be empty but contain a next paging link".
 */
export function pageOf<T>(
  call: Call,
  items: readonly T[],
  { most, limitTo, keyOf }: { most: number; limitTo: number; keyOf: (one: T) => string },
): { page: readonly T[]; paging: object } {
  const limit = Number(call.params.limit ?? 25);
  const after = textIn(call.params, 'after');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > limitTo) throw invalid();
  const address = `https://${HOST}/${VERSION}/${call.path.join('/')}?access_token=${call.token}`;
  const linkTo = (cursor: string) => ({ next: `${address}&limit=${limit}&after=${cursor}` });
  const gap = after === null ? undefined : items.find((one) => encode(`-${keyOf(one)}`) === after);
  if (gap !== undefined && after !== null) {
    const cursors = { before: after, after: encode(keyOf(gap)) };
    return { page: [], paging: { paging: { cursors, ...linkTo(cursors.after) } } };
  }
  const found = after === null ? -1 : items.findIndex((one) => encode(keyOf(one)) === after);
  if (after !== null && found < 0) throw invalid();
  const from = found + 1;
  const page = items.slice(from, from + Math.min(limit, most));
  const [first, last] = [page[0], page.at(-1)];
  if (first === undefined || last === undefined) return { page, paging: {} };
  const isLast = from + page.length >= items.length;
  const end = keyOf(last);
  const cursors = { before: encode(keyOf(first)), after: encode(isLast ? end : `-${end}`) };
  return { page, paging: { paging: { cursors, ...(isLast ? {} : linkTo(cursors.after)) } } };
}
