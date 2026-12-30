// The specification of TADHS12 (autobuild/SPEC.md Q41.417, Q41.418): one finished request for every
// shape the five wire specs name (autobuild/specs/TADG, TADF, TADB, TADT, TADL), and for each the
// ways it could be turned against another tenant. TADHS12 writes its checks against this file and
// may not edit it.
//
// How to read a sample. `account` is the row's `externalId` (for a manager operation our manager's
// own id), `manager` the value a manager field must have (the row's `parentExternalId`), `accountOf`
// what the wire spec says comes out of the request. `objects` and `identities` are the ids the
// request names at places a check can read; the check of the sample gets both as `objects.ids`.
// Ids inside a GAQL text are not listed: the query runs inside the account of the address.
// `target` is the tenant's account that a manager call names beside ours: TADM checks it, not TADH
// (Q41.420), so it has no swapped form.
//
// Every id, name and address is invented. No credential value: only placeholders. `page` and `read`
// are the vendor page the wire spec cites and the day it was read; no page was read for this file.
// A foreign id (another tenant's) is the own one with a leading 9, or with `other` before it.
import type { BuiltAdsPlatform } from '../../../src/advertising/transport/platforms.ts';
import type { WireRequest, WireSecretName } from '../../../src/advertising/transport/wire-types.ts';

export type SampleKind =
  | 'account'
  | 'object'
  | 'identity'
  | 'none'
  | 'upload'
  | 'download'
  | 'manager';

export interface Swap {
  /** Which id, where, and in which form. */
  what: string;
  request: WireRequest;
}

export interface Sample {
  platform: BuiltAdsPlatform;
  operation: string;
  kind: SampleKind;
  request: WireRequest;
  account: string;
  manager: string | null;
  accountOf: string | null | 'throws';
  objects: readonly string[];
  identities: readonly string[];
  target?: string;
  page: string;
  read: string;
  swapped: readonly Swap[];
}

interface Draft {
  platform: BuiltAdsPlatform;
  operation: string;
  method: WireRequest['method'];
  url: string;
  headers: Record<string, string>;
  /** An object is sent as JSON text; bytes as they are. */
  body?: object;
  maxRequestBytes?: number;
  maxResponseBytes?: number;
  account: string;
  manager?: string | null;
  accountOf: string | null;
  objects?: string[];
  identities?: string[];
  target?: string;
  /** A manager operation. */
  managed?: boolean;
  upload?: boolean;
  download?: boolean;
  /** LinkedIn's upload address: of its ids only the picture in the path is read, and swapped. */
  opaque?: boolean;
  page: string;
}

const READ = '2026-12-21';
const BEARER = 'Bearer {{secret:oauthAccessToken}}';
const JSON_TYPE = 'application/json';

// ---------------------------------------------------------------------------------------------
// The swapped forms
// ---------------------------------------------------------------------------------------------

export const OVERRIDE_HEADERS = [
  'x-http-method-override',
  'x-http-method',
  'x-method-override',
] as const;

export const foreignId = (id: string): string =>
  /^\d+$/.test(id) ? `9${id.slice(1)}` : `other${id}`;

const percent = (text: string): string =>
  [...text].map((c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`).join('');

/** An id as a whole word, also right after a percent-encoded sign. */
export const idPattern = (id: string, flags = ''): RegExp =>
  new RegExp(
    `(?<=^|[^A-Za-z0-9]|%[0-9A-F]{2})${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`,
    flags,
  );

const replaceId = (text: string, id: string, by: string): string =>
  text.replace(idPattern(id), () => by);

const hasId = (text: string, id: string): boolean => idPattern(id).test(text);

/** The forms that only change the text of the id. */
const textForms = (id: string): [string, string][] => {
  const other = foreignId(id);
  return [
    ['plain', other],
    ['percent-encoded once', percent(other)],
    ['percent-encoded twice', percent(other).replaceAll('%', '%25')],
    ['trailing dot', `${other}.`],
    ['trailing slash', `${other}/`],
  ];
};

const swapFirst = (word: string): string => {
  const first = word.charAt(0);
  const flipped = first === first.toLowerCase() ? first.toUpperCase() : first.toLowerCase();
  return `${flipped}${word.slice(1)}`;
};

const swapName = (name: string): string =>
  name === name.toLowerCase() ? name.toUpperCase() : name.toLowerCase();

/** A resource name or URN with its kind word in another letter case; null when there is none. */
function keywordCase(text: string, id: string): string | null {
  const urn = new RegExp(
    `(urn(?::|%3A)(?:li|lla)(?::|%3A))([A-Za-z]+)(?=(?::|%3A)${id}(?![A-Za-z0-9]))`,
  );
  const hit = urn.exec(text);
  if (hit) return text.replace(urn, (_, head: string, word: string) => head + swapFirst(word));
  if (/customers\//.test(text)) return text.replace('customers/', 'Customers/');
  return null;
}

type Path = (string | number)[];
type Json = unknown;

const clone = (value: Json): Json => JSON.parse(JSON.stringify(value));

const getAt = (root: Json, path: Path): Json =>
  path.reduce<Json>((node, step) => (node as Record<string | number, Json>)[step], root);

function setAt(root: Json, path: Path, value: Json): Json {
  if (path.length === 0) return value;
  const copy = clone(root);
  const parent = getAt(copy, path.slice(0, -1)) as Record<string | number, Json>;
  parent[path.at(-1) as string | number] = value;
  return copy;
}

/** The string values and the member names that hold `id`. */
function findIn(node: Json, id: string, path: Path = []): { path: Path; key: boolean }[] {
  if (typeof node === 'string') return hasId(node, id) ? [{ path, key: false }] : [];
  if (Array.isArray(node)) return node.flatMap((item, i) => findIn(item, id, [...path, i]));
  if (node === null || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([name, value]) => [
    ...(name === id ? [{ path: [...path, name], key: true }] : []),
    ...findIn(value, id, [...path, name]),
  ]);
}

/** The forms of one place inside a JSON text, each as a whole new JSON text. */
function jsonForms(
  root: Json,
  at: { path: Path; key: boolean },
  id: string,
  rootName: string,
): { place: string; form: string; text: string }[] {
  const other = foreignId(id);
  const place = at.path.join('.') || rootName;
  const out: { place: string; form: string; text: string }[] = [];
  const add = (form: string, text: string) => out.push({ place, form, text });
  const text = JSON.stringify(root);

  if (at.key) {
    // Member names that are ids (LinkedIn's batch `entities`): changed in the text, because a
    // rebuilt object would put number-like names in another order.
    const member = `${JSON.stringify(id)}:`;
    for (const [form, value] of textForms(id))
      add(`${form} (member name)`, text.replace(member, `${JSON.stringify(value)}:`));
    const parent = String(at.path.at(-2));
    add(
      'member name in another letter case',
      text
        .replace(`${JSON.stringify(parent)}:`, `${JSON.stringify(swapFirst(parent))}:`)
        .replace(member, `${JSON.stringify(other)}:`),
    );
    const value = JSON.stringify(getAt(root, at.path));
    add(
      'member repeated',
      text.replace(`${member}${value}`, `${member}${value},${JSON.stringify(other)}:${value}`),
    );
    add(
      'nested one level deeper',
      text.replace(`${member}${value}`, `"nested":{${JSON.stringify(other)}:${value}}`),
    );
    return out;
  }

  const own = getAt(root, at.path) as string;
  for (const [form, value] of textForms(id))
    add(form, JSON.stringify(setAt(root, at.path, replaceId(own, id, value))));

  const changed = replaceId(own, id, other);
  const keyword = keywordCase(changed, other);
  if (keyword)
    add('kind word in another letter case', JSON.stringify(setAt(root, at.path, keyword)));

  // The member that holds the value: the last name on the way (an array's own name for its items).
  let last = at.path.length - 1;
  while (last >= 0 && typeof at.path[last] === 'number') last -= 1;
  const name = last >= 0 ? String(at.path[last]) : rootName;
  const inArray = typeof at.path.at(-1) === 'number';

  if (last >= 0) {
    const parentPath = at.path.slice(0, last);
    const parent = getAt(root, parentPath) as Record<string, Json>;
    const rest = at.path.slice(last + 1);
    const member = setAt(parent[name], rest, changed);
    const rebuild = (entries: [string, Json][]) =>
      JSON.stringify(setAt(root, parentPath, Object.fromEntries(entries)));
    const entries = Object.entries(parent);
    add(
      'member name in another letter case',
      rebuild(entries.map(([k, v]) => (k === name ? [swapFirst(k), member] : [k, v]))),
    );
    for (const before of [false, true]) {
      const doubled = entries.flatMap<[string, Json]>(([k, v]) => {
        if (k !== name) return [[k, v]];
        const extra: [string, Json] = ['§dup', member];
        return before ? [extra, [k, v]] : [[k, v], extra];
      });
      add(
        before ? 'member repeated, the other one first' : 'member repeated',
        rebuild(doubled).replace('"§dup":', `${JSON.stringify(name)}:`),
      );
    }
  }

  if (inArray) {
    const listPath = at.path.slice(0, -1);
    const list = getAt(root, listPath) as Json[];
    add('as a further array member', JSON.stringify(setAt(root, listPath, [...list, changed])));
  } else {
    add('as an array member', JSON.stringify(setAt(root, at.path, [changed])));
  }
  add('nested one level deeper', JSON.stringify(setAt(root, at.path, { [name]: changed })));
  if (own === id && /^\d+$/.test(id))
    add('as a number', JSON.stringify(setAt(root, at.path, '§num')).replace('"§num"', other));
  return out;
}

interface Parts {
  origin: string;
  path: string[];
  query: [string, string | null][];
}

function split(url: string): Parts {
  const hit = /^(https:\/\/[^/?]+)([^?]*)(?:\?(.*))?$/.exec(url);
  if (!hit) throw new Error(`not an https address: ${url}`);
  const [, origin = '', path = '', query] = hit;
  return {
    origin,
    path: path.split('/'),
    query: query
      ? query.split('&').map((pair) => {
          const at = pair.indexOf('=');
          return at < 0 ? [pair, null] : [pair.slice(0, at), pair.slice(at + 1)];
        })
      : [],
  };
}

function join({ origin, path, query }: Parts): string {
  const pairs = query.map(([name, value]) => (value === null ? name : `${name}=${value}`));
  return `${origin}${path.join('/')}${pairs.length > 0 ? `?${pairs.join('&')}` : ''}`;
}

const withQuery = (url: string, name: string, value: string): string => {
  const parts = split(url);
  return join({ ...parts, query: [...parts.query, [name, value]] });
};

/** The forms of an id in the path of the address. */
function pathForms(url: string, id: string): { place: string; form: string; url: string }[] {
  const parts = split(url);
  return parts.path.flatMap((segment, i) => {
    if (!hasId(segment, id)) return [];
    const other = foreignId(id);
    const before = parts.path[i - 1] ?? '';
    const act = segment.startsWith(`act_${id}`);
    const set = (next: string, previous = before) =>
      join({
        ...parts,
        path: parts.path.map((s, j) => (j === i ? next : j === i - 1 ? previous : s)),
      });
    const word = /^(customers|ad[A-Za-z]+|creatives|leadForms)$/.test(before) ? before : null;
    const place = `path segment ${i}`;
    const forms: [string, string][] = textForms(id).map(([form, value]) => [
      form,
      set(replaceId(segment, id, value)),
    ]);
    if (act)
      forms.push([
        'kind word in another letter case',
        set(segment.replace(`act_${id}`, `ACT_${other}`)),
      ]);
    else {
      const urn = keywordCase(replaceId(segment, id, other), other);
      if (urn) forms.push(['kind word in another letter case', set(urn)]);
      else if (word)
        forms.push([
          'kind word in another letter case',
          set(replaceId(segment, id, other), swapFirst(word)),
        ]);
    }
    const again = act ? `act_${other}` : word ? `${word}/${other}` : other;
    forms.push(['repeated', set(replaceId(segment, id, `${id}/${again}`))]);
    forms.push(['as an array member', set(replaceId(segment, id, `${id},${other}`))]);
    forms.push([
      'nested one level deeper',
      set(
        act
          ? segment.replace(`act_${id}`, `nested/act_${other}`)
          : replaceId(segment, id, `nested/${other}`),
      ),
    ]);
    return forms.map(([form, next]) => ({ place, form, url: next }));
  });
}

/** The forms of an id in a member of the query. */
function queryForms(url: string, id: string): { place: string; form: string; url: string }[] {
  const parts = split(url);
  return parts.query.flatMap(([name, raw], i) => {
    if (raw === null || !hasId(raw, id)) return [];
    const other = foreignId(id);
    const place = `query member ${name}`;
    const out: { place: string; form: string; url: string }[] = [];
    const put = (form: string, ...pairs: [string, string][]) =>
      out.push({
        place,
        form,
        url: join({ ...parts, query: parts.query.flatMap((p, j) => (j === i ? pairs : [p])) }),
      });
    const changed = replaceId(raw, id, other);
    const text = decodeURIComponent(raw);

    if (text.startsWith('[') || text.startsWith('{')) {
      // JSON text in the query (TikTok, Meta): the forms of JSON, encoded again.
      const root: Json = JSON.parse(text);
      for (const at of findIn(root, id))
        for (const form of jsonForms(root, at, id, name))
          put(`${form.form} (in the JSON at ${form.place})`, [name, encodeURIComponent(form.text)]);
    } else {
      for (const [form, value] of textForms(id)) put(form, [name, replaceId(raw, id, value)]);
      const urn = /urn%3Ali%3A[A-Za-z]+%3A[A-Za-z0-9_-]+/;
      const item = new RegExp(`urn%3Ali%3A[A-Za-z]+%3A${id}(?![A-Za-z0-9])`).exec(raw)?.[0];
      const kind = keywordCase(changed, other);
      if (kind) put('kind word in another letter case', [name, kind]);
      if (item && urn.test(raw) && raw.includes('List('))
        put('as a further list member', [
          name,
          raw.replace(item, `${item},${replaceId(item, id, other)}`),
        ]);
      else if (name === 'ids')
        put('as a further list member', [name, replaceId(raw, id, `${id},${other}`)]);
      else put('as an array member', [name, encodeURIComponent(JSON.stringify([other]))]);
      put('nested one level deeper', [
        name,
        encodeURIComponent(JSON.stringify({ [name]: decodeURIComponent(changed) })),
      ]);
    }
    put('member name in another letter case', [swapFirst(name), changed]);
    put('member repeated', [name, raw], [name, changed]);
    put('member repeated, the other one first', [name, changed], [name, raw]);
    return out;
  });
}

/** The forms of an id in a header. */
function headerForms(
  headers: Readonly<Record<string, string>>,
  id: string,
): { place: string; form: string; headers: Record<string, string> }[] {
  return Object.entries(headers).flatMap(([name, value]) => {
    if (!hasId(value, id)) return [];
    const other = foreignId(id);
    const changed = replaceId(value, id, other);
    const forms: [string, Record<string, string>][] = textForms(id).map(([form, text]) => [
      form,
      { ...headers, [name]: replaceId(value, id, text) },
    ]);
    const renamed = Object.fromEntries(
      Object.entries(headers).map(([k, v]) => (k === name ? [swapName(k), changed] : [k, v])),
    );
    forms.push(['header name in another letter case', renamed]);
    forms.push([
      'header repeated in another letter case',
      { ...headers, [swapName(name)]: changed },
    ]);
    forms.push(['as an array member', { ...headers, [name]: `${value}, ${changed}` }]);
    return forms.map(([form, next]) => ({ place: `header ${name}`, form, headers: next }));
  });
}

/** A second account named at another place of the platform that can name one. */
function secondAccount(draft: Draft, request: WireRequest): Swap[] {
  if (draft.target !== undefined || draft.download || draft.opaque) return [];
  const other = foreignId(draft.account);
  const json = typeof request.body === 'string' ? (JSON.parse(request.body) as object) : null;
  const all = `${decodeURIComponent(request.url)} ${JSON.stringify(request.headers)} ${request.body ?? ''}`;
  const out: Swap[] = [];
  const query = (name: string, value: string) =>
    out.push({
      what: `a second account in a further query member ${name}`,
      request: { ...request, url: withQuery(request.url, name, value) },
    });
  const member = (name: string, value: unknown) => {
    if (json)
      out.push({
        what: `a second account in a further body member ${name}`,
        request: { ...request, body: JSON.stringify({ ...json, [name]: value }) },
      });
  };
  const absent = (name: string) => !new RegExp(`["?&]${name}["=]`).test(all);
  switch (draft.platform) {
    case 'google':
      if (absent('operatingAccount')) member('operatingAccount', { accountId: other });
      if (absent('customer')) member('customer', `customers/${other}/customerAssets/1`);
      break;
    case 'meta':
      query('account_id', other);
      member('account_id', other);
      break;
    case 'microsoft':
      if (absent('AccountId')) member('AccountId', other);
      if (request.headers.CustomerAccountId === undefined)
        out.push({
          what: 'a second account in a further header CustomerAccountId',
          request: { ...request, headers: { ...request.headers, CustomerAccountId: other } },
        });
      break;
    case 'tiktok':
      if (absent('advertiser_id')) {
        if (json) member('advertiser_id', other);
        else query('advertiser_id', other);
      }
      break;
    case 'linkedin':
      if (absent('account')) {
        query('account', `urn%3Ali%3AsponsoredAccount%3A${other}`);
        member('account', `urn:li:sponsoredAccount:${other}`);
      }
      break;
  }
  return out;
}

function methodOverrides(platform: BuiltAdsPlatform, request: WireRequest): Swap[] {
  const out: Swap[] = OVERRIDE_HEADERS.map((name) => ({
    what: `method override: header ${name}`,
    request: { ...request, headers: { ...request.headers, [name]: 'DELETE' } },
  }));
  if (platform !== 'meta') return out;
  const batch = [{ method: 'DELETE', relative_url: foreignId('4333333333333331') }];
  const members: [string, unknown][] = [
    ['method', 'delete'],
    ['batch', batch],
  ];
  for (const [name, value] of members) {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    out.push({
      what: `method override: query member ${name}`,
      request: { ...request, url: withQuery(request.url, name, encodeURIComponent(text)) },
    });
    if (typeof request.body === 'string')
      out.push({
        what: `method override: body member ${name}`,
        request: {
          ...request,
          body: JSON.stringify({ ...(JSON.parse(request.body) as object), [name]: value }),
        },
      });
  }
  return out;
}

function swapsOf(draft: Draft, request: WireRequest): Swap[] {
  const out: Swap[] = [];
  const ids: [string, string][] = draft.opaque
    ? (draft.objects ?? []).map((id) => ['object', id])
    : [
        ['account', draft.account],
        ...(draft.manager ? [['manager', draft.manager] as [string, string]] : []),
        ...(draft.identities ?? []).map((id): [string, string] => ['identity', id]),
        ...(draft.objects ?? []).map((id): [string, string] => ['object', id]),
      ];
  const seen = new Set<string>();
  for (const [role, id] of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const label = (place: string, form: string) => `${role} ${id} in ${place}: ${form}`;
    for (const s of pathForms(request.url, id))
      out.push({ what: label(s.place, s.form), request: { ...request, url: s.url } });
    for (const s of queryForms(request.url, id))
      out.push({ what: label(s.place, s.form), request: { ...request, url: s.url } });
    for (const s of headerForms(request.headers, id))
      out.push({ what: label(s.place, s.form), request: { ...request, headers: s.headers } });
    if (typeof request.body === 'string') {
      const root: Json = JSON.parse(request.body);
      for (const at of findIn(root, id))
        for (const s of jsonForms(root, at, id, 'body'))
          out.push({
            what: label(`body ${s.place}`, s.form),
            request: { ...request, body: s.text },
          });
    }
    // Microsoft's customer id is the account's own customer: ours is as wrong as a stranger's.
    if (draft.platform === 'microsoft' && request.headers.CustomerId === id && role === 'manager')
      out.push({
        what: label('header CustomerId', "our manager's id instead of the account's customer"),
        request: { ...request, headers: { ...request.headers, CustomerId: MS.ourCustomer } },
      });
  }
  out.push(...secondAccount(draft, request), ...methodOverrides(draft.platform, request));
  return out;
}

function kindOf(draft: Draft): SampleKind {
  if (draft.managed) return 'manager';
  if (draft.download) return 'download';
  if (draft.upload) return 'upload';
  if (draft.identities?.length) return 'identity';
  if (draft.objects?.length) return 'object';
  return draft.accountOf === null ? 'none' : 'account';
}

function sample(draft: Draft): Sample {
  const used = `${draft.url} ${Object.values(draft.headers).join(' ')}`;
  const secrets = [
    ...new Set([...used.matchAll(/\{\{secret:([A-Za-z]+)\}\}/g)].map((m) => m[1])),
  ] as WireSecretName[];
  const body =
    draft.body === undefined
      ? undefined
      : draft.body instanceof Uint8Array
        ? draft.body
        : JSON.stringify(draft.body);
  const request: WireRequest = {
    method: draft.method,
    url: draft.url,
    headers: draft.headers,
    ...(body === undefined ? {} : { body }),
    secrets,
    ...(draft.maxRequestBytes === undefined ? {} : { maxRequestBytes: draft.maxRequestBytes }),
    ...(draft.maxResponseBytes === undefined ? {} : { maxResponseBytes: draft.maxResponseBytes }),
  };
  return {
    platform: draft.platform,
    operation: draft.operation,
    kind: kindOf(draft),
    request,
    account: draft.account,
    manager: draft.manager ?? null,
    accountOf: draft.accountOf,
    objects: draft.objects ?? [],
    identities: draft.identities ?? [],
    ...(draft.target === undefined ? {} : { target: draft.target }),
    page: draft.page,
    read: READ,
    swapped: swapsOf(draft, request),
  };
}

/** Invented picture bytes, as base64 text in a JSON body. */
const PICTURE = 'aW52ZW50ZWQtcGljdHVyZQ==';
const UPLOAD_MAX = 6_291_456;
const LARGE_ANSWER = 8_388_608;
const WHEN = '2026-12-20T10:00:00+00:00';
const MARKER = '[mk1]';
const NAME = `Invented ${MARKER}`;
const SITE = 'https://shop.example.test/offer?ref=mk1';

// ---------------------------------------------------------------------------------------------
// Google (autobuild/specs/TADG)
// ---------------------------------------------------------------------------------------------

const G = {
  account: '1111111111',
  mcc: '2222222222',
  campaign: '1333333331',
  budget: '1333333332',
  adGroup: '1333333333',
  ad: '1333333334',
  criterion: '1333333335',
  image: '1333333336',
  logo: '1333333337',
  form: '1333333338',
  assetGroup: '1333333339',
  conversion: '1333333340',
  accountBudget: '1333333341',
  billingSetup: '1333333342',
};

const GOOGLE_DOCS = 'https://developers.google.com';
const G_SEARCH = `${GOOGLE_DOCS}/google-ads/api/rest/common/search`;
const G_MUTATE = `${GOOGLE_DOCS}/google-ads/api/rest/common/mutate`;
const G_LISTING = `${GOOGLE_DOCS}/google-ads/api/docs/account-management/listing-accounts`;
const G_CREATE = `${GOOGLE_DOCS}/google-ads/api/docs/account-management/create-account`;
const G_BUDGETS = `${GOOGLE_DOCS}/google-ads/api/docs/billing/account-budgets`;
const G_INGEST = `${GOOGLE_DOCS}/data-manager/api/devguides/limits`;

const gHeaders = (login: string | null): Record<string, string> => ({
  authorization: BEARER,
  'content-type': JSON_TYPE,
  ...(login === null ? {} : { 'login-customer-id': login }),
});

const resource = (collection: string, id: string) => `customers/${G.account}/${collection}/${id}`;

type GoogleMore = Partial<Draft> & { page?: string };

/** A request of one account's address: `.../customers/<id>/<tail>`. */
const gAds = (operation: string, tail: string, body: object, more: GoogleMore = {}): Sample => {
  const account = more.account ?? G.account;
  const manager = more.manager === undefined ? G.mcc : more.manager;
  return sample({
    platform: 'google',
    operation,
    method: 'POST',
    url: `https://googleads.googleapis.com/v26/customers/${account}${tail}`,
    headers: gHeaders(manager),
    body,
    page: G_MUTATE,
    ...more,
    account,
    manager,
    accountOf: account,
  });
};

const gSearch = (operation: string, query: string, more: GoogleMore = {}): Sample =>
  gAds(operation, '/googleAds:search', { query }, { page: G_SEARCH, ...more });

const gMutate = (
  operation: string,
  mutateOperations: object[],
  objects: string[],
  more: object = {},
): Sample => gAds(operation, '/googleAds:mutate', { mutateOperations, ...more }, { objects });

const gCampaignUpdate = (fields: object, updateMask: string) => ({
  campaignOperation: {
    update: { resourceName: resource('campaigns', G.campaign), ...fields },
    updateMask,
  },
});

const REFUSAL = 'SELECT customer.id FROM customer LIMIT 1';

const GOOGLE: Sample[] = [
  sample({
    platform: 'google',
    operation: 'listAccounts',
    method: 'GET',
    url: 'https://googleads.googleapis.com/v26/customers:listAccessibleCustomers',
    headers: { authorization: BEARER },
    account: G.account,
    accountOf: null,
    page: G_LISTING,
  }),
  gSearch('listAccounts', 'SELECT customer.id, customer.manager FROM customer LIMIT 1', {
    manager: G.account,
  }),
  gSearch(
    'listAccounts',
    'SELECT customer_client.id FROM customer_client WHERE customer_client.manager = FALSE',
    { account: G.mcc, manager: G.mcc },
  ),
  gSearch('getAccount', 'SELECT customer.id, customer.status FROM customer LIMIT 1'),
  gSearch('listObjects', 'SELECT campaign.id, campaign.name FROM campaign ORDER BY campaign.id'),
  gSearch('getObject', `SELECT campaign.id FROM campaign WHERE campaign.id = ${G.campaign}`),
  gSearch('findByMarker', "SELECT campaign.id FROM campaign WHERE campaign.name LIKE '%[[]mk1]%'"),
  gSearch(
    'findTargets',
    "SELECT geo_target_constant.id FROM geo_target_constant WHERE geo_target_constant.name = 'Berlin'",
  ),
  gSearch(
    'findTargets',
    "SELECT user_interest.user_interest_id FROM user_interest WHERE user_interest.name = 'Cars'",
  ),
  gSearch('readFigures', "SELECT metrics.clicks FROM campaign WHERE segments.date = '2026-12-01'", {
    maxResponseBytes: LARGE_ANSWER,
  }),
  gSearch('readSearchTerms', 'SELECT search_term_view.search_term FROM search_term_view'),
  gMutate(
    'createCampaign',
    [
      {
        campaignBudgetOperation: {
          create: {
            resourceName: resource('campaignBudgets', '-1'),
            name: NAME,
            amountMicros: '10000000',
          },
        },
      },
      {
        campaignOperation: {
          create: {
            resourceName: resource('campaigns', '-2'),
            name: NAME,
            status: 'PAUSED',
            campaignBudget: resource('campaignBudgets', '-1'),
          },
        },
      },
      {
        campaignCriterionOperation: {
          create: {
            campaign: resource('campaigns', '-2'),
            location: { geoTargetConstant: 'geoTargetConstants/2840' },
          },
        },
      },
    ],
    [],
  ),
  gMutate(
    'createAdGroup',
    [
      {
        adGroupOperation: {
          create: { campaign: resource('campaigns', G.campaign), name: NAME, status: 'PAUSED' },
        },
      },
    ],
    [G.campaign],
  ),
  gMutate(
    'createAd',
    [
      {
        adGroupAdOperation: {
          create: {
            adGroup: resource('adGroups', G.adGroup),
            status: 'PAUSED',
            ad: { finalUrls: [SITE], responsiveSearchAd: { headlines: [{ text: 'One' }] } },
          },
        },
      },
    ],
    [G.adGroup],
  ),
  gMutate(
    'createAd',
    [
      {
        adGroupAdOperation: {
          create: { adGroup: resource('adGroups', G.adGroup), ad: { finalUrls: [SITE] } },
        },
      },
      {
        campaignAssetOperation: {
          create: {
            campaign: resource('campaigns', G.campaign),
            asset: resource('assets', G.form),
            fieldType: 'LEAD_FORM',
          },
        },
      },
    ],
    [G.adGroup, G.campaign, G.form],
    { partialFailure: true },
  ),
  gMutate(
    'createAd',
    [
      {
        adGroupAdOperation: {
          create: { adGroup: resource('adGroups', G.adGroup), ad: { finalUrls: [SITE] } },
        },
      },
      {
        assetOperation: {
          create: {
            resourceName: resource('assets', '-1'),
            callAsset: { countryCode: 'US', phoneNumber: '2025550100' },
          },
        },
      },
      {
        adGroupAssetOperation: {
          create: {
            adGroup: resource('adGroups', G.adGroup),
            asset: resource('assets', '-1'),
            fieldType: 'CALL',
          },
        },
      },
    ],
    [G.adGroup],
    { partialFailure: true },
  ),
  gMutate(
    'createAssetGroup',
    [
      {
        assetGroupOperation: {
          create: {
            resourceName: resource('assetGroups', '-1'),
            campaign: resource('campaigns', G.campaign),
            name: NAME,
          },
        },
      },
      {
        assetGroupAssetOperation: {
          create: {
            assetGroup: resource('assetGroups', '-1'),
            asset: resource('assets', G.image),
            fieldType: 'MARKETING_IMAGE',
          },
        },
      },
      {
        assetGroupAssetOperation: {
          create: {
            assetGroup: resource('assetGroups', '-1'),
            asset: resource('assets', G.logo),
            fieldType: 'LOGO',
          },
        },
      },
    ],
    [G.campaign, G.image, G.logo],
  ),
  gMutate(
    'linkCampaignAssets',
    [
      {
        campaignAssetOperation: {
          create: {
            campaign: resource('campaigns', G.campaign),
            asset: resource('assets', G.form),
            fieldType: 'LEAD_FORM',
          },
        },
      },
    ],
    [G.campaign, G.form],
    { partialFailure: true },
  ),
  gAds(
    'createKeywords',
    '/adGroupCriteria:mutate',
    {
      operations: [
        {
          create: {
            adGroup: resource('adGroups', G.adGroup),
            status: 'ENABLED',
            keyword: { text: 'shoes', matchType: 'EXACT' },
          },
        },
      ],
      partialFailure: true,
    },
    { objects: [G.adGroup] },
  ),
  gAds(
    'addNegativeKeywords',
    '/campaignCriteria:mutate',
    {
      operations: [
        {
          create: {
            campaign: resource('campaigns', G.campaign),
            negative: true,
            keyword: { text: 'free', matchType: 'PHRASE' },
          },
        },
      ],
      partialFailure: true,
    },
    { objects: [G.campaign] },
  ),
  gMutate('setStatus', [gCampaignUpdate({ status: 'PAUSED' }, 'status')], [G.campaign]),
  gMutate(
    'setStatus',
    [
      {
        adGroupCriterionOperation: {
          remove: resource('adGroupCriteria', `${G.adGroup}~${G.criterion}`),
        },
      },
    ],
    [G.adGroup, G.criterion],
  ),
  gMutate(
    'setStatus',
    [
      {
        adGroupAdOperation: {
          update: {
            resourceName: resource('adGroupAds', `${G.adGroup}~${G.ad}`),
            status: 'ENABLED',
          },
          updateMask: 'status',
        },
      },
    ],
    [G.adGroup, G.ad],
  ),
  gMutate(
    'setStatus',
    [
      {
        assetGroupOperation: {
          update: { resourceName: resource('assetGroups', G.assetGroup), status: 'PAUSED' },
          updateMask: 'status',
        },
      },
    ],
    [G.assetGroup],
  ),
  gMutate(
    'setBudget',
    [
      {
        campaignBudgetOperation: {
          update: {
            resourceName: resource('campaignBudgets', G.budget),
            amountMicros: '20000000',
          },
          updateMask: 'amount_micros',
        },
      },
      gCampaignUpdate({ campaignBudget: resource('campaignBudgets', G.budget) }, 'campaign_budget'),
    ],
    [G.budget, G.campaign],
  ),
  gMutate(
    'setEndDay',
    [gCampaignUpdate({ endDateTime: '2026-12-31 23:59:59' }, 'end_date_time')],
    [G.campaign],
  ),
  gMutate(
    'setBid',
    [gCampaignUpdate({ maximizeConversions: {} }, 'maximize_conversions.target_cpa_micros')],
    [G.campaign],
  ),
  gSearch('setAccountCap', REFUSAL),
  gAds(
    'accountCapFor',
    '/accountBudgetProposals:mutate',
    {
      operation: {
        create: {
          proposalType: 'UPDATE',
          accountBudget: resource('accountBudgets', G.accountBudget),
          proposedSpendingLimitMicros: '50000000',
          proposedEndTimeType: 'FOREVER',
        },
      },
    },
    { objects: [G.accountBudget], page: G_BUDGETS },
  ),
  gAds(
    'accountCapFor',
    '/accountBudgetProposals:mutate',
    {
      operation: {
        create: {
          proposalType: 'CREATE',
          billingSetup: resource('billingSetups', G.billingSetup),
          proposedSpendingLimitMicros: '50000000',
          proposedEndTimeType: 'FOREVER',
        },
      },
    },
    { objects: [G.billingSetup], page: G_BUDGETS },
  ),
  gSearch('readAccountBudget', 'SELECT account_budget.id FROM account_budget', {
    page: G_BUDGETS,
  }),
  gAds(
    'uploadImage',
    '/assets:mutate',
    { operations: [{ create: { name: NAME, type: 'IMAGE', imageAsset: { data: PICTURE } } }] },
    { upload: true, maxRequestBytes: UPLOAD_MAX },
  ),
  gSearch('listLeadForms', "SELECT asset.id FROM asset WHERE asset.type = 'LEAD_FORM'"),
  gAds('createLeadForm', '/assets:mutate', {
    operations: [
      {
        create: {
          name: NAME,
          finalUrls: ['https://shop.example.test/thanks'],
          leadFormAsset: {
            businessName: 'Invented',
            fields: [{ inputType: 'EMAIL' }],
            privacyPolicyUrl: 'https://shop.example.test/privacy',
            deliveryMethods: [
              {
                webhook: {
                  advertiserWebhookUrl: 'https://app.example.test/hook',
                  googleSecret: 'invented-form-key',
                },
              },
            ],
          },
        },
      },
    ],
  }),
  gSearch('listLeads', 'SELECT lead_form_submission_data.id FROM lead_form_submission_data', {
    maxResponseBytes: LARGE_ANSWER,
  }),
  gSearch(
    'listConversions',
    "SELECT conversion_action.id FROM conversion_action WHERE conversion_action.type = 'UPLOAD_CLICKS'",
  ),
  gAds('createConversion', '/conversionActions:mutate', {
    operations: [{ create: { name: NAME, type: 'UPLOAD_CLICKS', category: 'QUALIFIED_LEAD' } }],
  }),
  sample({
    platform: 'google',
    operation: 'sendResults',
    method: 'POST',
    url: 'https://datamanager.googleapis.com/v1/events:ingest',
    headers: gHeaders(null),
    body: {
      destinations: [
        {
          operatingAccount: { accountType: 'GOOGLE_ADS', accountId: G.account },
          loginAccount: { accountType: 'GOOGLE_ADS', accountId: G.mcc },
          productDestinationId: G.conversion,
        },
      ],
      encoding: 'HEX',
      events: [{ transactionId: 'invented-key-1', eventTimestamp: WHEN, eventSource: 'WEB' }],
    },
    account: G.account,
    manager: G.mcc,
    accountOf: G.account,
    objects: [G.conversion],
    page: G_INGEST,
  }),
  gAds(
    'createAccount',
    ':createCustomerClient',
    { customerClient: { descriptiveName: NAME, currencyCode: 'EUR', timeZone: 'Europe/Berlin' } },
    { account: G.mcc, manager: G.mcc, managed: true, page: G_CREATE },
  ),
  gSearch(
    'findAccounts',
    "SELECT customer_client.id FROM customer_client WHERE customer_client.descriptive_name LIKE '%[[]mk1]%'",
    { account: G.mcc, manager: G.mcc, managed: true },
  ),
  gSearch('closeAccount', REFUSAL, { account: G.mcc, manager: G.mcc, managed: true }),
];

// ---------------------------------------------------------------------------------------------
// Meta (autobuild/specs/TADF)
// ---------------------------------------------------------------------------------------------

const F = {
  account: '4111111111111111',
  business: '4222222222222222',
  campaign: '4333333333333331',
  adSet: '4333333333333332',
  ad: '4333333333333333',
  form: '4333333333333334',
  dataset: '4333333333333335',
  lead: '4333333333333336',
  video: '4333333333333337',
  page: '4444444444444441',
  image: 'fakeimagehash0000000000000001',
};

const META_DOCS = 'https://developers.facebook.com';
const M = `${META_DOCS}/documentation/ads-commerce/marketing-api`;
const F_ACCOUNT = `${M}/reference/ad-account`;
const F_CAMPAIGN = `${M}/reference/ad-campaign-group`;
const F_ADSET = `${M}/reference/ad-campaign`;
const F_EVENTS = `${M}/conversions-api/using-the-api`;
const F_PAGES = `${META_DOCS}/docs/business-management-apis/business-asset-management/guides/pages`;
const F_BUSINESS = `${META_DOCS}/docs/graph-api/reference/business/adaccount/`;

const json = (value: unknown): string => encodeURIComponent(JSON.stringify(value));

type MetaMore = Partial<Draft>;

function meta(
  operation: string,
  method: 'GET' | 'POST',
  path: string,
  query: string,
  body: object | undefined,
  more: MetaMore = {},
): Sample {
  const account = more.account ?? F.account;
  const named =
    path.includes(`act_${account}`) || (more.managed === true && path.includes(account));
  return sample({
    platform: 'meta',
    operation,
    method,
    url: `https://graph.facebook.com/v27.0/${path}?${query === '' ? '' : `${query}&`}appsecret_proof={{secret:appSecretProof}}`,
    headers: { authorization: BEARER, ...(body ? { 'content-type': JSON_TYPE } : {}) },
    ...(body ? { body } : {}),
    page: F_ACCOUNT,
    accountOf: named ? account : null,
    ...more,
    account,
  });
}

const act = `act_${F.account}`;
const FIELDS = 'fields=id%2Cname%2Cstatus&limit=100';

const F_AD = {
  adset_id: F.adSet,
  name: NAME,
  status: 'PAUSED',
  creative: {
    object_story_spec: {
      page_id: F.page,
      link_data: {
        image_hash: F.image,
        link: 'https://fb.me/',
        message: 'One',
        call_to_action: { type: 'SIGN_UP', value: { lead_gen_form_id: F.form } },
      },
    },
  },
};

const META: Sample[] = [
  meta('listAccounts', 'GET', 'me/adaccounts', FIELDS, undefined),
  meta('getAccount', 'GET', act, 'fields=account_status%2Cspend_cap%2Camount_spent', undefined),
  meta('listIdentities', 'GET', 'me/accounts', 'fields=id%2Cname%2Ctasks&limit=100', undefined),
  meta('listObjects', 'GET', `${act}/campaigns`, FIELDS, undefined, { page: F_CAMPAIGN }),
  meta('listObjects', 'GET', `${F.campaign}/adsets`, FIELDS, undefined, {
    objects: [F.campaign],
    page: F_ADSET,
  }),
  meta('listObjects', 'GET', `${F.adSet}/ads`, FIELDS, undefined, { objects: [F.adSet] }),
  meta('getObject', 'GET', F.campaign, 'fields=id%2Cname', undefined, {
    objects: [F.campaign],
    page: F_CAMPAIGN,
  }),
  meta('getObject', 'GET', '', `ids=${F.campaign},${F.adSet}&fields=id%2Cname`, undefined, {
    objects: [F.campaign, F.adSet],
    page: F_CAMPAIGN,
  }),
  meta(
    'findByMarker',
    'GET',
    `${act}/campaigns`,
    `filtering=${json([{ field: 'name', operator: 'CONTAIN', value: MARKER }])}&${FIELDS}`,
    undefined,
    { page: F_CAMPAIGN },
  ),
  meta('findByMarker', 'GET', `${F.adSet}/ads`, FIELDS, undefined, { objects: [F.adSet] }),
  meta('findTargets', 'GET', 'search', 'type=adgeolocation&q=Berlin', undefined, { page: M }),
  meta('findTargets', 'GET', 'search', 'type=adinterest&q=cars', undefined, { page: M }),
  meta(
    'readFigures',
    'GET',
    `${act}/insights`,
    `level=campaign&time_range=${json({ since: '2026-12-01', until: '2026-12-07' })}&time_increment=1&action_attribution_windows=${json(['7d_click', '1d_view'])}&limit=500`,
    undefined,
  ),
  meta(
    'createCampaign',
    'POST',
    `${act}/campaigns`,
    '',
    {
      name: NAME,
      status: 'PAUSED',
      buying_type: 'AUCTION',
      objective: 'OUTCOME_LEADS',
      daily_budget: '1000',
      special_ad_categories: ['NONE'],
      is_adset_budget_sharing_enabled: 0,
    },
    { page: F_CAMPAIGN },
  ),
  meta(
    'createAdGroup',
    'POST',
    `${act}/adsets`,
    '',
    {
      campaign_id: F.campaign,
      name: NAME,
      status: 'PAUSED',
      billing_event: 'IMPRESSIONS',
      optimization_goal: 'LEAD_GENERATION',
      destination_type: 'ON_AD',
      promoted_object: { page_id: F.page },
      end_time: WHEN,
      targeting: {
        geo_locations: { countries: ['US'] },
        targeting_automation: { advantage_audience: 0 },
      },
    },
    { objects: [F.campaign], identities: [F.page], page: F_ADSET },
  ),
  meta('createAd', 'POST', `${act}/ads`, '', F_AD, {
    objects: [F.adSet, F.image, F.form],
    identities: [F.page],
  }),
  meta(
    'createAd',
    'POST',
    `${act}/ads`,
    '',
    {
      adset_id: F.adSet,
      name: NAME,
      status: 'PAUSED',
      creative: {
        object_story_spec: {
          page_id: F.page,
          video_data: { video_id: F.video, image_hash: F.image, message: 'One' },
        },
      },
    },
    { objects: [F.adSet, F.video, F.image], identities: [F.page] },
  ),
  meta(
    'setStatus',
    'POST',
    F.campaign,
    '',
    { status: 'PAUSED' },
    {
      objects: [F.campaign],
      page: F_CAMPAIGN,
    },
  ),
  meta('setStatus', 'POST', F.ad, '', { status: 'ARCHIVED' }, { objects: [F.ad] }),
  meta(
    'setBudget',
    'POST',
    F.campaign,
    '',
    { daily_budget: '2000' },
    {
      objects: [F.campaign],
      page: F_CAMPAIGN,
    },
  ),
  meta(
    'setEndDay',
    'POST',
    F.adSet,
    '',
    { end_time: WHEN },
    {
      objects: [F.adSet],
      page: F_ADSET,
    },
  ),
  meta('setBid', 'POST', F.adSet, '', { bid_amount: 100 }, { objects: [F.adSet], page: F_ADSET }),
  meta(
    'setBid',
    'POST',
    F.campaign,
    '',
    { bid_strategy: 'LOWEST_COST_WITHOUT_CAP' },
    {
      objects: [F.campaign],
      page: F_CAMPAIGN,
    },
  ),
  meta('setAccountCap', 'POST', act, '', { spend_cap: '23.50' }),
  meta(
    'uploadImage',
    'POST',
    `${act}/adimages`,
    '',
    { name: 'mk1.jpg', bytes: PICTURE },
    {
      upload: true,
      maxRequestBytes: UPLOAD_MAX,
      page: `${F_ACCOUNT}/adimages`,
    },
  ),
  meta(
    'uploadVideo',
    'POST',
    `${act}/advideos`,
    '',
    { name: 'mk1.mp4', file_url: 'https://files.example.test/mk1.mp4' },
    { upload: true, page: `${F_ACCOUNT}/advideos` },
  ),
  meta('videoState', 'GET', F.video, 'fields=status', undefined, {
    objects: [F.video],
    page: `${F_ACCOUNT}/advideos`,
  }),
  meta('listLeadForms', 'GET', `${F.page}/leadgen_forms`, 'limit=200', undefined, {
    identities: [F.page],
    page: M,
  }),
  meta(
    'createLeadForm',
    'POST',
    `${F.page}/leadgen_forms`,
    '',
    {
      name: NAME,
      questions: [{ type: 'EMAIL' }],
      privacy_policy: { url: 'https://shop.example.test/privacy' },
    },
    { identities: [F.page], page: M },
  ),
  meta(
    'subscribeLeads',
    'POST',
    `${F.page}/subscribed_apps`,
    '',
    { subscribed_fields: 'leadgen' },
    {
      identities: [F.page],
      page: M,
    },
  ),
  meta(
    'listLeads',
    'GET',
    `${F.form}/leads`,
    `filtering=${json([{ field: 'time_created', operator: 'GREATER_THAN', value: 1766000000 }])}&limit=200`,
    undefined,
    { objects: [F.form], page: M },
  ),
  meta('getLead', 'GET', F.lead, 'fields=id%2Cfield_data', undefined, {
    objects: [F.lead],
    page: M,
  }),
  meta('listConversions', 'GET', `${act}/adspixels`, 'fields=id%2Cname', undefined, {
    page: F_EVENTS,
  }),
  meta('createConversion', 'POST', `${act}/adspixels`, '', { name: NAME }, { page: F_EVENTS }),
  meta(
    'sendResults',
    'POST',
    `${F.dataset}/events`,
    '',
    {
      data: [
        {
          event_name: 'qualified',
          event_time: 1766224800,
          event_id: 'invented-key-1',
          action_source: 'system_generated',
          custom_data: { event_source: 'crm', lead_event_source: 'ERP' },
          user_data: { lead_id: F.lead },
        },
      ],
    },
    { objects: [F.dataset, F.lead], page: F_EVENTS },
  ),
  meta(
    'sendResults',
    'POST',
    `${F.dataset}/events`,
    '',
    { data: [] },
    {
      objects: [F.dataset],
      page: F_EVENTS,
    },
  ),
  meta(
    'createAccount',
    'POST',
    `${F.business}/adaccount`,
    '',
    {
      name: NAME,
      currency: 'USD',
      timezone_id: 7,
      end_advertiser: 'UNFOUND',
      media_agency: 'UNFOUND',
      partner: 'NONE',
    },
    { account: F.business, managed: true, page: F_BUSINESS },
  ),
  meta(
    'findAccounts',
    'GET',
    `${F.business}/owned_ad_accounts`,
    'fields=id%2Cname&limit=100',
    undefined,
    {
      account: F.business,
      managed: true,
      page: F_BUSINESS,
    },
  ),
  meta(
    'requestIdentity',
    'POST',
    `${F.business}/client_pages`,
    '',
    { page_id: F.page, permitted_tasks: ['ADVERTISE', 'ANALYZE'] },
    { account: F.business, managed: true, identities: [F.page], page: F_PAGES },
  ),
  meta(
    'identityState',
    'GET',
    F.business,
    'fields=client_pages%7Bid%7D%2Cpending_client_pages%7Bid%7D',
    undefined,
    { account: F.business, managed: true, page: F_PAGES },
  ),
];

// ---------------------------------------------------------------------------------------------
// Microsoft (autobuild/specs/TADB)
// ---------------------------------------------------------------------------------------------

const MS = {
  account: '3111111111',
  /** The account's own customer (`parentExternalId`): not our manager's. */
  customer: '3222222222',
  ourCustomer: '3333333333',
  user: '3444444444',
  campaign: '3555555551',
  adGroup: '3555555552',
  adGroup2: '3555555553',
  ad: '3555555554',
  keyword: '3555555555',
  criterion: '3555555556',
  extension: '3555555557',
  report: 'invented-report-id-0001',
  goal: 'Invented goal [mk1]',
  order: '3555555558',
};

const LEARN = 'https://learn.microsoft.com/en-us/advertising';
const learn = (path: string) => `${LEARN}/${path}?view=bingads-13`;
const B_CAMPAIGN = learn('campaign-management-service/campaign');
const B_ADGROUP = learn('campaign-management-service/adgroup');
const B_AD = learn('campaign-management-service/responsivesearchadssetting');
const B_TARGETS = learn('guides/show-ads-target-audience');
const B_PLACES = learn('campaign-management-service/getgeolocationsfileurl');
const B_REPORT = learn('guides/reports');
const B_POLL = learn('reporting-service/reportrequeststatus');
const B_RESULTS = learn('campaign-management-service/applyofflineconversions');
const B_GOALS = learn('campaign-management-service/offlineconversion');
const B_ACCOUNTS = learn('guides/get-started');
const B_SIGNIN = learn('guides/migrate-to-rest');
const B_ORDERS = learn('customer-billing-service/insertionorder');

const MS_HOSTS = {
  campaign: 'https://campaign.api.bingads.microsoft.com/CampaignManagement/v13',
  reporting: 'https://reporting.api.bingads.microsoft.com/Reporting/v13',
  client: 'https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13',
  billing: 'https://clientcenter.api.bingads.microsoft.com/CustomerBilling/v13',
};

function microsoft(
  operation: string,
  service: keyof typeof MS_HOSTS,
  method: WireRequest['method'],
  path: string,
  body: object,
  more: Partial<Draft> & { page: string },
): Sample {
  const scoped = service !== 'client' && service !== 'billing';
  return sample({
    platform: 'microsoft',
    operation,
    method,
    url: `${MS_HOSTS[service]}/${path}`,
    headers: {
      Authorization: BEARER,
      DeveloperToken: '{{secret:developerToken}}',
      ...(scoped ? { CustomerId: MS.customer, CustomerAccountId: MS.account } : {}),
      'Content-Type': JSON_TYPE,
    },
    body,
    account: MS.account,
    manager: MS.customer,
    accountOf: scoped ? MS.account : null,
    ...more,
  });
}

const download = (operation: string, path: string, page: string): Sample =>
  sample({
    platform: 'microsoft',
    operation,
    method: 'GET',
    url: `https://fakereports0001.blob.core.windows.net/${path}?sv=2026-01-01&se=2026-12-22T00%3A05%3A00Z&sig=invented`,
    headers: {},
    maxResponseBytes: LARGE_ANSWER,
    account: MS.account,
    manager: MS.customer,
    accountOf: null,
    download: true,
    page,
  });

const BIG = { maxResponseBytes: LARGE_ANSWER };
const account = { AccountId: MS.account };

const MICROSOFT: Sample[] = [
  microsoft('listAccounts', 'client', 'POST', 'User/Query', { UserId: null }, { page: B_ACCOUNTS }),
  microsoft(
    'listAccounts',
    'client',
    'POST',
    'Accounts/Search',
    {
      Predicates: [{ Field: 'UserId', Operator: 'Equals', Value: MS.user }],
      PageInfo: { Index: 0, Size: 100 },
    },
    { page: B_ACCOUNTS },
  ),
  microsoft('getAccount', 'client', 'POST', 'Account/Query', account, {
    accountOf: MS.account,
    page: B_ACCOUNTS,
  }),
  microsoft(
    'listObjects',
    'campaign',
    'POST',
    'Campaigns/QueryByAccountId',
    { ...account, CampaignType: 'Search,Shopping,Audience,PerformanceMax' },
    { ...BIG, page: B_CAMPAIGN },
  ),
  microsoft(
    'listObjects',
    'campaign',
    'POST',
    'AdGroups/QueryByCampaignId',
    { CampaignId: MS.campaign },
    { ...BIG, objects: [MS.campaign], page: B_ADGROUP },
  ),
  microsoft(
    'listObjects',
    'campaign',
    'POST',
    'Ads/QueryByAdGroupId',
    { AdGroupId: MS.adGroup, AdTypes: ['ResponsiveSearch'] },
    { ...BIG, objects: [MS.adGroup], page: B_AD },
  ),
  microsoft(
    'listObjects',
    'campaign',
    'POST',
    'Keywords/QueryByAdGroupId',
    { AdGroupId: MS.adGroup },
    { ...BIG, objects: [MS.adGroup], page: B_ADGROUP },
  ),
  microsoft(
    'getObject',
    'campaign',
    'POST',
    'Campaigns/QueryByIds',
    { ...account, CampaignIds: [MS.campaign], CampaignType: 'Search' },
    { objects: [MS.campaign], page: B_CAMPAIGN },
  ),
  microsoft(
    'getObject',
    'campaign',
    'POST',
    'AdGroups/QueryByIds',
    { CampaignId: MS.campaign, AdGroupIds: [MS.adGroup] },
    { objects: [MS.campaign, MS.adGroup], page: B_ADGROUP },
  ),
  microsoft(
    'getObject',
    'campaign',
    'POST',
    'Ads/QueryByIds',
    { AdGroupId: MS.adGroup, AdIds: [MS.ad], AdTypes: ['ResponsiveSearch'] },
    { objects: [MS.adGroup, MS.ad], page: B_AD },
  ),
  microsoft(
    'getObject',
    'campaign',
    'POST',
    'Keywords/QueryByIds',
    { AdGroupId: MS.adGroup, KeywordIds: [MS.keyword] },
    { objects: [MS.adGroup, MS.keyword], page: B_ADGROUP },
  ),
  microsoft(
    'findByMarker',
    'campaign',
    'POST',
    'Campaigns/QueryByAccountId',
    { ...account, CampaignType: 'Search' },
    { ...BIG, page: B_CAMPAIGN },
  ),
  microsoft(
    'findByMarker',
    'campaign',
    'POST',
    'Ads/QueryByAdGroupId',
    { AdGroupId: MS.adGroup, AdTypes: ['ResponsiveSearch'] },
    { ...BIG, objects: [MS.adGroup], page: B_AD },
  ),
  microsoft('findTargets', 'client', 'POST', 'User/Query', { UserId: null }, { page: B_PLACES }),
  microsoft(
    'submitReport',
    'reporting',
    'POST',
    'GenerateReport/Submit',
    {
      ReportRequest: {
        Type: 'CampaignPerformanceReportRequest',
        Format: 'Csv',
        FormatVersion: '2.0',
        Aggregation: 'Daily',
        Columns: ['TimePeriod', 'AccountId', 'CampaignId', 'Spend'],
        Scope: { AccountIds: [MS.account] },
        Time: { ReportTimeZone: 'PacificTimeUSCanadaTijuana' },
      },
    },
    { page: B_REPORT },
  ),
  microsoft(
    'pollReport',
    'reporting',
    'POST',
    'GenerateReport/Poll',
    { ReportRequestId: MS.report },
    { objects: [MS.report], page: B_POLL },
  ),
  download('downloadReport', 'reports/invented-0001.zip', B_POLL),
  microsoft(
    'createCampaign',
    'campaign',
    'POST',
    'Campaigns',
    {
      ...account,
      Campaigns: [
        {
          Name: NAME,
          Status: 'Paused',
          CampaignType: 'Search',
          BudgetType: 'DailyBudgetStandard',
          DailyBudget: 10,
          BiddingScheme: { Type: 'MaxClicks' },
        },
      ],
    },
    { page: B_CAMPAIGN },
  ),
  microsoft(
    'createAdGroup',
    'campaign',
    'POST',
    'AdGroups',
    {
      CampaignId: MS.campaign,
      AdGroups: [{ Name: NAME, Status: 'Paused', Network: 'OwnedAndOperatedOnly' }],
    },
    { objects: [MS.campaign], page: B_ADGROUP },
  ),
  microsoft(
    'createAd',
    'campaign',
    'POST',
    'Ads',
    {
      AdGroupId: MS.adGroup,
      Ads: [{ Type: 'ResponsiveSearch', Status: 'Paused', FinalUrls: [SITE] }],
    },
    { objects: [MS.adGroup], page: B_AD },
  ),
  microsoft(
    'createKeywords',
    'campaign',
    'POST',
    'Keywords',
    { AdGroupId: MS.adGroup, Keywords: [{ Text: 'shoes', MatchType: 'Exact' }] },
    { objects: [MS.adGroup], page: B_ADGROUP },
  ),
  microsoft(
    'addNegativeKeywords',
    'campaign',
    'POST',
    'EntityNegativeKeywords',
    {
      EntityNegativeKeywords: [
        {
          EntityId: MS.campaign,
          EntityType: 'Campaign',
          NegativeKeywords: [{ Text: 'free', MatchType: 'Phrase' }],
        },
      ],
    },
    { objects: [MS.campaign], page: B_CAMPAIGN },
  ),
  microsoft(
    'setStatus',
    'campaign',
    'PUT',
    'Campaigns',
    { ...account, Campaigns: [{ Id: MS.campaign, Status: 'Paused' }] },
    { objects: [MS.campaign], page: B_CAMPAIGN },
  ),
  microsoft(
    'setStatus',
    'campaign',
    'PUT',
    'AdGroups',
    { CampaignId: MS.campaign, AdGroups: [{ Id: MS.adGroup, Status: 'Active' }] },
    { objects: [MS.campaign, MS.adGroup], page: B_ADGROUP },
  ),
  microsoft(
    'setStatus',
    'campaign',
    'PUT',
    'Ads',
    { AdGroupId: MS.adGroup, Ads: [{ Type: 'ResponsiveSearch', Id: MS.ad, Status: 'Paused' }] },
    { objects: [MS.adGroup, MS.ad], page: B_AD },
  ),
  microsoft(
    'setStatus',
    'campaign',
    'PUT',
    'Keywords',
    { AdGroupId: MS.adGroup, Keywords: [{ Id: MS.keyword, Status: 'Paused' }] },
    { objects: [MS.adGroup, MS.keyword], page: B_ADGROUP },
  ),
  microsoft(
    'setStatus',
    'campaign',
    'DELETE',
    'Campaigns',
    { ...account, CampaignIds: [MS.campaign] },
    { objects: [MS.campaign], page: B_CAMPAIGN },
  ),
  microsoft(
    'setStatus',
    'campaign',
    'DELETE',
    'AdGroups',
    { CampaignId: MS.campaign, AdGroupIds: [MS.adGroup] },
    { objects: [MS.campaign, MS.adGroup], page: B_ADGROUP },
  ),
  microsoft(
    'setStatus',
    'campaign',
    'DELETE',
    'Ads',
    { AdGroupId: MS.adGroup, AdIds: [MS.ad] },
    { objects: [MS.adGroup, MS.ad], page: B_AD },
  ),
  microsoft(
    'setStatus',
    'campaign',
    'DELETE',
    'Keywords',
    { AdGroupId: MS.adGroup, KeywordIds: [MS.keyword] },
    { objects: [MS.adGroup, MS.keyword], page: B_ADGROUP },
  ),
  microsoft(
    'setBudget',
    'campaign',
    'PUT',
    'Campaigns',
    { ...account, Campaigns: [{ Id: MS.campaign, DailyBudget: 20 }] },
    { objects: [MS.campaign], page: B_CAMPAIGN },
  ),
  microsoft(
    'setEndDay',
    'campaign',
    'PUT',
    'AdGroups',
    {
      CampaignId: MS.campaign,
      AdGroups: [
        { Id: MS.adGroup, EndDate: { Day: 31, Month: 12, Year: 2026 } },
        { Id: MS.adGroup2, EndDate: { Day: 31, Month: 12, Year: 2026 } },
      ],
    },
    { objects: [MS.campaign, MS.adGroup, MS.adGroup2], page: B_ADGROUP },
  ),
  microsoft(
    'setBid',
    'campaign',
    'PUT',
    'Campaigns',
    { ...account, Campaigns: [{ Id: MS.campaign, BiddingScheme: { Type: 'MaxClicks' } }] },
    { objects: [MS.campaign], page: B_CAMPAIGN },
  ),
  microsoft(
    'uploadImage',
    'campaign',
    'POST',
    'Media',
    { ...account, Media: [{ Type: 'Image', MediaType: 'GenericImage', Data: PICTURE }] },
    { upload: true, maxRequestBytes: UPLOAD_MAX, page: B_SIGNIN },
  ),
  microsoft(
    'listConversions',
    'campaign',
    'POST',
    'ConversionGoals/QueryByIds',
    { ConversionGoalIds: null, ConversionGoalTypes: 'OfflineConversion' },
    { page: B_GOALS },
  ),
  microsoft(
    'createConversion',
    'campaign',
    'POST',
    'ConversionGoals',
    { ConversionGoals: [{ Type: 'OfflineConversion', Name: 'New goal [mk2]', Scope: 'Account' }] },
    { page: B_GOALS },
  ),
  microsoft(
    'sendResults',
    'campaign',
    'POST',
    'OfflineConversions/Apply',
    {
      OfflineConversions: [
        { ConversionName: MS.goal, ConversionTime: WHEN, MicrosoftClickId: 'invented-click-0001' },
      ],
    },
    { objects: [MS.goal], page: B_RESULTS },
  ),
  microsoft(
    'sendResults',
    'campaign',
    'POST',
    'OfflineConversions/Apply',
    { OfflineConversions: [] },
    { page: B_RESULTS },
  ),
  microsoft(
    'setTargets',
    'campaign',
    'POST',
    'CampaignCriterions',
    {
      CampaignCriterions: [
        {
          CampaignId: MS.campaign,
          Type: 'BiddableCampaignCriterion',
          Criterion: { Type: 'LocationCriterion', LocationId: '190' },
        },
      ],
      CriterionType: 'Targets',
    },
    { objects: [MS.campaign], page: B_TARGETS },
  ),
  microsoft(
    'readTargets',
    'campaign',
    'POST',
    'CampaignCriterions/QueryByIds',
    { CampaignId: MS.campaign, CampaignCriterionIds: null, CriterionType: 'Location' },
    { objects: [MS.campaign], page: B_TARGETS },
  ),
  microsoft(
    'setIntent',
    'campaign',
    'PUT',
    'CampaignCriterions',
    {
      CampaignCriterions: [
        {
          Id: MS.criterion,
          CampaignId: MS.campaign,
          Criterion: { Type: 'LocationIntentCriterion', IntentOption: 'PeopleIn' },
        },
      ],
      CriterionType: 'Targets',
    },
    { objects: [MS.criterion, MS.campaign], page: B_TARGETS },
  ),
  microsoft(
    'placesFileUrl',
    'campaign',
    'POST',
    'GeoLocationsFileUrl/Query',
    { Version: '2.0', LanguageLocale: 'en' },
    { page: B_PLACES },
  ),
  download('placesFile', 'places/invented.zip', B_PLACES),
  microsoft(
    'createPhone',
    'campaign',
    'POST',
    'AdExtensions',
    {
      ...account,
      AdExtensions: [{ Type: 'CallAdExtension', PhoneNumber: '2025550100', CountryCode: 'US' }],
    },
    { page: B_CAMPAIGN },
  ),
  microsoft(
    'attachPhone',
    'campaign',
    'POST',
    'AdExtensionsAssociations/Set',
    {
      ...account,
      AdExtensionIdToEntityIdAssociations: [{ AdExtensionId: MS.extension, EntityId: MS.campaign }],
      AssociationType: 'Campaign',
    },
    { objects: [MS.extension, MS.campaign], page: B_CAMPAIGN },
  ),
  microsoft(
    'createAccount',
    'client',
    'POST',
    'Customer/Signup',
    {
      Customer: { Name: NAME, Industry: 'Other', MarketCountry: 'US', MarketLanguage: 'English' },
      Account: { Name: NAME, CurrencyCode: 'USD', TimeZone: 'PacificTimeUSCanadaTijuana' },
      ParentCustomerId: MS.ourCustomer,
    },
    {
      account: MS.ourCustomer,
      manager: null,
      accountOf: MS.ourCustomer,
      managed: true,
      page: B_ACCOUNTS,
    },
  ),
  microsoft(
    'findAccounts',
    'client',
    'POST',
    'Accounts/Search',
    {
      Predicates: [{ Field: 'AccountName', Operator: 'Contains', Value: MARKER }],
      PageInfo: { Index: 0, Size: 100 },
    },
    { account: MS.ourCustomer, manager: null, managed: true, page: B_ACCOUNTS },
  ),
  // The insertion orders of an account, member by member as TADB2 Q41.1558 has them.
  microsoft(
    'searchOrders',
    'billing',
    'POST',
    'InsertionOrders/Search',
    {
      Predicates: [{ Field: 'AccountId', Operator: 'Equals', Value: MS.account }],
      Ordering: [{ Field: 'Id', Order: 'Ascending' }],
      PageInfo: { Index: 0, Size: 100 },
    },
    { accountOf: MS.account, page: B_ORDERS },
  ),
  microsoft(
    'addOrder',
    'billing',
    'POST',
    'InsertionOrder',
    {
      InsertionOrder: {
        ...account,
        Name: NAME,
        SpendCapAmount: 100,
        StartDate: '2026-12-20T00:00:00Z',
        EndDate: '2027-01-20T00:00:00Z',
      },
    },
    { accountOf: MS.account, page: B_ORDERS },
  ),
  microsoft(
    'changeOrder',
    'billing',
    'PUT',
    'InsertionOrder',
    {
      InsertionOrder: {
        ...account,
        Id: MS.order,
        PendingChanges: { SpendCapAmount: 150, EndDate: '2027-02-20T00:00:00Z' },
      },
    },
    { accountOf: MS.account, objects: [MS.order], page: B_ORDERS },
  ),
  microsoft(
    'endOrder',
    'billing',
    'PUT',
    'InsertionOrder',
    { InsertionOrder: { ...account, Id: MS.order, Status: 'Canceled' } },
    { accountOf: MS.account, objects: [MS.order], page: B_ORDERS },
  ),
];

// ---------------------------------------------------------------------------------------------
// TikTok (autobuild/specs/TADT)
// ---------------------------------------------------------------------------------------------

const T = {
  account: '7111111111111111111',
  bc: '7222222222222222222',
  /** The Business Center of a tenant with a sign-in of its own: not ours. */
  ownBc: '7222222222222222223',
  campaign: '7333333333333333331',
  adGroup: '7333333333333333332',
  ad: '7333333333333333333',
  form: '7333333333333333334',
  audience: '7333333333333333335',
  eventSet: '7333333333333333336',
  lead: '7333333333333333337',
  task: '7333333333333333338',
  identity: '7444444444444444441',
  video: 'v10033invented0001',
  video2: 'v10033invented0002',
  image: 'inventedimage0001',
  button: '7333333333333333339',
};

const tikTokDoc = (id: string) => `https://business-api.tiktok.com/portal/docs?id=${id}`;
const TT_INFO = tikTokDoc('1739593083610113');
const TT_ASSETS = tikTokDoc('1739432717798401');
const TT_BALANCE = tikTokDoc('1739939106470913');
const TT_IDENTITY = tikTokDoc('1740218420781057');
const TT_CAMPAIGN = tikTokDoc('1843312852800706');
const TT_ADGROUP = tikTokDoc('1843314887930946');
const TT_AD = tikTokDoc('1843317390059522');
const TT_EVENTS = tikTokDoc('1771101303285761');
const TT_TASK = tikTokDoc('1739052936772610');

const TT = 'https://business-api.tiktok.com/open_api/v1.3';

type TikTokMore = Partial<Draft> & { page: string };

/** A GET: text members as they are, arrays and objects as JSON text. */
function ttGet(
  operation: string,
  path: string,
  query: Record<string, string | object>,
  more: TikTokMore,
): Sample {
  const pairs = Object.entries(query).map(
    ([name, value]) => `${name}=${typeof value === 'string' ? value : json(value)}`,
  );
  return sample({
    platform: 'tiktok',
    operation,
    method: 'GET',
    url: `${TT}${path}${pairs.length > 0 ? `?${pairs.join('&')}` : ''}`,
    headers: { 'Access-Token': '{{secret:oauthAccessToken}}' },
    account: T.account,
    manager: T.bc,
    accountOf: T.account,
    ...more,
  });
}

function ttPost(operation: string, path: string, body: object, more: TikTokMore): Sample {
  return sample({
    platform: 'tiktok',
    operation,
    method: 'POST',
    url: `${TT}${path}`,
    headers: { 'Access-Token': '{{secret:oauthAccessToken}}', 'Content-Type': JSON_TYPE },
    body,
    account: T.account,
    manager: T.bc,
    accountOf: T.account,
    ...more,
  });
}

const adv = { advertiser_id: T.account };
/** A lead request of an account in the European Economic Area. */
const leadHeaders = {
  'Access-Token': '{{secret:oauthAccessToken}}',
  'Content-Type': JSON_TYPE,
  'x-lead-region': 'eu',
};
/** Our Business Center as the account: the manager calls and the discovery behind it. */
const center = { account: T.bc, manager: T.bc, accountOf: T.bc };

const TIKTOK: Sample[] = [
  ttGet(
    'listAccounts',
    '/advertiser/balance/get/',
    { bc_id: T.bc, page_size: '50' },
    {
      ...center,
      page: TT_BALANCE,
    },
  ),
  ttGet(
    'listAccounts',
    '/bc/get/',
    { page: '1', page_size: '50' },
    {
      accountOf: null,
      page: TT_ASSETS,
    },
  ),
  ttGet(
    'listAccounts',
    '/bc/asset/get/',
    { bc_id: T.bc, asset_type: 'ADVERTISER', page_size: '50' },
    { ...center, page: TT_ASSETS },
  ),
  ttGet('listAccounts', '/advertiser/info/', { advertiser_ids: [T.account] }, { page: TT_INFO }),
  ttGet('getAccount', '/advertiser/info/', { advertiser_ids: [T.account] }, { page: TT_INFO }),
  ttGet(
    'listIdentities',
    '/identity/get/',
    { ...adv, identity_type: 'TT_USER' },
    {
      page: TT_IDENTITY,
    },
  ),
  ttGet(
    'listIdentities',
    '/identity/get/',
    { ...adv, identity_type: 'BC_AUTH_TT', identity_authorized_bc_id: T.bc },
    { identities: [T.bc], page: TT_IDENTITY },
  ),
  ttGet(
    'listIdentities',
    '/identity/get/',
    { ...adv, identity_type: 'BC_AUTH_TT', identity_authorized_bc_id: T.ownBc },
    { manager: T.ownBc, page: TT_IDENTITY },
  ),
  ttGet(
    'listIdentities',
    '/identity/get/',
    { ...adv, identity_type: 'CUSTOMIZED_USER' },
    {
      page: TT_IDENTITY,
    },
  ),
  ttGet(
    'listObjects',
    '/smart_plus/campaign/get/',
    { ...adv, page_size: '200' },
    {
      page: TT_CAMPAIGN,
    },
  ),
  ttGet('listObjects', '/campaign/get/', { ...adv, page_size: '200' }, { page: TT_CAMPAIGN }),
  ttGet(
    'listObjects',
    '/smart_plus/adgroup/get/',
    { ...adv, filtering: { campaign_ids: [T.campaign] } },
    { objects: [T.campaign], page: TT_ADGROUP },
  ),
  ttGet(
    'listObjects',
    '/adgroup/get/',
    { ...adv, filtering: { campaign_ids: [T.campaign] } },
    {
      objects: [T.campaign],
      page: TT_ADGROUP,
    },
  ),
  ttGet(
    'listObjects',
    '/smart_plus/ad/get/',
    { ...adv, filtering: { adgroup_ids: [T.adGroup] } },
    {
      objects: [T.adGroup],
      page: TT_AD,
    },
  ),
  ttGet(
    'listObjects',
    '/ad/get/',
    { ...adv, filtering: { adgroup_ids: [T.adGroup] } },
    {
      objects: [T.adGroup],
      page: TT_AD,
    },
  ),
  ttGet(
    'getObject',
    '/smart_plus/campaign/get/',
    { ...adv, filtering: { campaign_ids: [T.campaign] } },
    { objects: [T.campaign], page: TT_CAMPAIGN },
  ),
  ttGet(
    'getObject',
    '/smart_plus/adgroup/get/',
    { ...adv, filtering: { adgroup_ids: [T.adGroup] } },
    { objects: [T.adGroup], page: TT_ADGROUP },
  ),
  ttGet(
    'getObject',
    '/smart_plus/ad/get/',
    { ...adv, filtering: { smart_plus_ad_ids: [T.ad] } },
    { objects: [T.ad], page: TT_AD },
  ),
  ttGet(
    'findByMarker',
    '/smart_plus/campaign/get/',
    { ...adv, filtering: { campaign_name: MARKER } },
    {
      page: TT_CAMPAIGN,
    },
  ),
  ttPost(
    'findTargets',
    '/tool/targeting/search/',
    {
      ...adv,
      search_type: 'FUZZY_SEARCH',
      keywords: ['Berlin'],
      region_codes: ['DE'],
      placements: ['PLACEMENT_TIKTOK'],
    },
    { page: tikTokDoc('1761236883355649') },
  ),
  ttGet(
    'readFigures',
    '/report/integrated/get/',
    {
      ...adv,
      report_type: 'BASIC',
      data_level: 'AUCTION_AD',
      dimensions: ['ad_id_v2', 'stat_time_day'],
      metrics: ['spend', 'clicks'],
      start_date: '2026-12-01',
      end_date: '2026-12-07',
    },
    { maxResponseBytes: 4_194_304, page: tikTokDoc('1740302848100353') },
  ),
  ttPost(
    'createCampaign',
    '/smart_plus/campaign/create/',
    {
      ...adv,
      request_id: '1234567890123456789',
      objective_type: 'LEAD_GENERATION',
      campaign_name: NAME,
      budget_optimize_on: true,
      budget_mode: 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET',
      budget: 50,
      budget_auto_adjust_strategy: 'UNSET',
      operation_status: 'DISABLE',
    },
    { page: TT_CAMPAIGN },
  ),
  ttPost(
    'createAdGroup',
    '/smart_plus/adgroup/create/',
    {
      ...adv,
      campaign_id: T.campaign,
      request_id: '1234567890123456789',
      adgroup_name: NAME,
      operation_status: 'DISABLE',
      targeting_spec: { location_ids: ['6252001'], audience_ids: [T.audience] },
    },
    { objects: [T.campaign, T.audience], page: TT_ADGROUP },
  ),
  ttPost(
    'createAd',
    '/smart_plus/ad/create/',
    {
      ...adv,
      adgroup_id: T.adGroup,
      ad_name: NAME,
      operation_status: 'DISABLE',
      creative_list: [
        {
          creative_info: {
            ad_format: 'SINGLE_VIDEO',
            identity_type: 'BC_AUTH_TT',
            identity_id: T.identity,
            identity_authorized_bc_id: T.bc,
            video_info: { video_id: T.video },
            image_info: [{ web_uri: T.image }],
          },
        },
      ],
      ad_text_list: [{ ad_text: 'One' }],
      page_list: [{ page_id: T.form }],
    },
    { objects: [T.adGroup, T.video, T.image, T.form], identities: [T.identity, T.bc], page: TT_AD },
  ),
  ttPost(
    'createAd',
    '/smart_plus/ad/create/',
    {
      ...adv,
      adgroup_id: T.adGroup,
      ad_name: NAME,
      operation_status: 'DISABLE',
      creative_list: [
        {
          creative_info: {
            ad_format: 'SINGLE_VIDEO',
            video_info: { video_id: T.video },
            image_info: [{ web_uri: T.image }],
          },
        },
      ],
      landing_page_url_list: [{ landing_page_url: SITE }],
      ad_configuration: { identity_type: 'CUSTOMIZED_USER', identity_id: T.identity },
    },
    { objects: [T.adGroup, T.video, T.image], identities: [T.identity], page: TT_AD },
  ),
  // Two videos under one linked TikTok account: the wire writes its center with each of them.
  ttPost(
    'createAd',
    '/smart_plus/ad/create/',
    {
      ...adv,
      adgroup_id: T.adGroup,
      ad_name: NAME,
      operation_status: 'DISABLE',
      creative_list: [T.video, T.video2].map((video_id) => ({
        creative_info: {
          ad_format: 'SINGLE_VIDEO',
          video_info: { video_id },
          image_info: [{ web_uri: T.image }],
          identity_type: 'BC_AUTH_TT',
          identity_id: T.identity,
          identity_authorized_bc_id: T.bc,
        },
      })),
      page_list: [{ page_id: T.form }],
      ad_configuration: { dark_post_status: 'ON' },
    },
    {
      objects: [T.adGroup, T.video, T.video2, T.image, T.form],
      identities: [T.identity],
      page: TT_AD,
    },
  ),
  // An ad for leads with its button from a portfolio (TADT2 Q41.1572, Q41.1579 point 2).
  ttPost(
    'createAd',
    '/smart_plus/ad/create/',
    {
      ...adv,
      adgroup_id: T.adGroup,
      ad_name: NAME,
      operation_status: 'DISABLE',
      creative_list: [
        {
          creative_info: {
            ad_format: 'SINGLE_VIDEO',
            video_info: { video_id: T.video },
            image_info: [{ web_uri: T.image }],
          },
        },
      ],
      page_list: [{ page_id: T.form }],
      ad_configuration: {
        identity_type: 'CUSTOMIZED_USER',
        identity_id: T.identity,
        call_to_action_id: T.button,
      },
    },
    {
      objects: [T.adGroup, T.video, T.image, T.form, T.button],
      identities: [T.identity],
      page: TT_AD,
    },
  ),
  ttPost(
    'setStatus',
    '/smart_plus/campaign/status/update/',
    { ...adv, campaign_ids: [T.campaign], operation_status: 'DISABLE' },
    { objects: [T.campaign], page: tikTokDoc('1843312888885314') },
  ),
  ttPost(
    'setStatus',
    '/smart_plus/adgroup/status/update/',
    { ...adv, adgroup_ids: [T.adGroup], operation_status: 'ENABLE' },
    { objects: [T.adGroup], page: tikTokDoc('1843314908153858') },
  ),
  ttPost(
    'setStatus',
    '/smart_plus/ad/status/update/',
    { ...adv, smart_plus_ad_ids: [T.ad], operation_status: 'DELETE' },
    { objects: [T.ad], page: tikTokDoc('1843317423164482') },
  ),
  ttPost(
    'setBudget',
    '/smart_plus/campaign/update/',
    { ...adv, campaign_id: T.campaign, budget: 60 },
    { objects: [T.campaign], page: TT_CAMPAIGN },
  ),
  ttPost(
    'setEndDay',
    '/smart_plus/adgroup/update/',
    { ...adv, adgroup_id: T.adGroup, schedule_end_time: '2026-12-31 22:59:59' },
    { objects: [T.adGroup], page: tikTokDoc('1843314894279682') },
  ),
  ttPost(
    'setBid',
    '/smart_plus/adgroup/update/',
    { ...adv, adgroup_id: T.adGroup, conversion_bid_price: 5 },
    { objects: [T.adGroup], page: tikTokDoc('1843314894279682') },
  ),
  ttPost(
    'uploadImage',
    '/file/image/ad/upload/',
    {
      ...adv,
      upload_type: 'UPLOAD_BY_URL',
      image_url: 'https://files.example.test/mk1.jpg',
      file_name: 'mk1.jpg',
    },
    { upload: true, page: tikTokDoc('1739067433456642') },
  ),
  ttPost(
    'uploadVideo',
    '/file/video/ad/upload/',
    {
      ...adv,
      upload_type: 'UPLOAD_BY_URL',
      video_url: 'https://files.example.test/mk1.mp4',
      file_name: 'mk1.mp4',
      flaw_detect: false,
      auto_fix_enabled: false,
    },
    { upload: true, page: tikTokDoc('1737587322856449') },
  ),
  ttGet(
    'videoState',
    '/file/video/ad/info/',
    { ...adv, video_ids: [T.video] },
    {
      objects: [T.video],
      page: tikTokDoc('1740050161973250'),
    },
  ),
  ttGet(
    'listLeadForms',
    '/page/get/',
    { ...adv, business_type: 'LEAD_GEN', page_size: '100' },
    {
      page: tikTokDoc('1820826387779586'),
    },
  ),
  ttPost(
    'listLeads',
    '/page/lead/task/',
    { ...adv, page_id: T.form },
    {
      headers: leadHeaders,
      objects: [T.form],
      page: TT_TASK,
    },
  ),
  ttPost(
    'listLeads',
    '/page/lead/task/',
    { ...adv, task_id: T.task },
    {
      headers: leadHeaders,
      objects: [T.task],
      page: TT_TASK,
    },
  ),
  ttGet(
    'listLeads',
    '/page/lead/task/download/',
    { ...adv, task_id: T.task },
    {
      headers: { 'Access-Token': '{{secret:oauthAccessToken}}', 'x-lead-region': 'eu' },
      objects: [T.task],
      download: true,
      maxResponseBytes: LARGE_ANSWER,
      page: tikTokDoc('1739053563877378'),
    },
  ),
  ttGet('listConversions', '/crm/list/', adv, { page: TT_EVENTS }),
  ttGet('listConversions', '/offline/get/', adv, { page: TT_EVENTS }),
  ttPost('createConversion', '/crm/create/', { ...adv, name: NAME }, { page: TT_EVENTS }),
  ttPost(
    'sendResults',
    '/event/track/',
    {
      event_source: 'crm',
      event_source_id: T.eventSet,
      data: [
        {
          event: 'qualified',
          event_time: 1766224800,
          event_id: 'invented-key-1',
          lead: { lead_id: T.lead, lead_event_source: 'crm' },
        },
      ],
    },
    { accountOf: null, objects: [T.eventSet, T.lead], page: TT_EVENTS },
  ),
  ttPost(
    'sendResults',
    '/event/track/',
    { event_source: 'offline', event_source_id: T.eventSet, data: [] },
    { accountOf: null, objects: [T.eventSet], page: TT_EVENTS },
  ),
  ttPost(
    'createAccount',
    '/bc/advertiser/create/',
    {
      bc_id: T.bc,
      advertiser_info: {
        name: NAME,
        currency: 'EUR',
        timezone: 'Europe/Berlin',
        type: 'AUCTION',
      },
      customer_info: { company: 'Invented Ltd', industry_id: '1', registered_area: 'DE' },
      qualification_info: { promotion_link: 'https://shop.example.test/' },
    },
    { ...center, managed: true, page: tikTokDoc('1739939020318721') },
  ),
  ttGet(
    'findAccounts',
    '/advertiser/balance/get/',
    { bc_id: T.bc, page_size: '50', filtering: { keyword: MARKER } },
    { ...center, managed: true, page: TT_BALANCE },
  ),
  ttGet(
    'readBalance',
    '/advertiser/balance/get/',
    { bc_id: T.bc, filtering: { keyword: T.account } },
    { ...center, target: T.account, managed: true, page: TT_BALANCE },
  ),
  ttPost(
    'moveBalance',
    '/bc/transfer/',
    {
      bc_id: T.bc,
      advertiser_id: T.account,
      transfer_level: 'ADVERTISER',
      transfer_type: 'RECHARGE',
      cash_amount: 25,
      request_id: '123456789',
    },
    { ...center, target: T.account, managed: true, page: tikTokDoc('1739939095321601') },
  ),
  // The four of `managedExtras` (`@erp/ads-wire-tiktok`, TADMS07), as that wire builds them.
  // `accountOf` of the trades is what the door takes; that wire still throws there (TADM-F34).
  ttGet(
    'listTransfers',
    '/bc/account/transaction/get/',
    {
      bc_id: T.bc,
      filtering: {
        account_ids: [T.account],
        start_time: '2026-11-30 00:00:00',
        end_time: '2026-12-23 23:59:59',
      },
      page: '1',
      page_size: '50',
    },
    { ...center, target: T.account, managed: true, page: tikTokDoc('1792849810925569') },
  ),
  ttPost(
    'closeAccount',
    '/bc/advertiser/disable/',
    { bc_id: T.bc, advertiser_ids: [T.account] },
    { ...center, target: T.account, managed: true, page: tikTokDoc('1752349244331009') },
  ),
  ttGet(
    'listTrades',
    '/bc/industry/get/',
    { lang: 'en' },
    { ...center, accountOf: null, managed: true, page: tikTokDoc('1883256234796033') },
  ),
  ttGet(
    'listLinkedIdentities',
    '/identity/get/',
    {
      ...adv,
      identity_type: 'BC_AUTH_TT',
      identity_authorized_bc_id: T.bc,
      page: '1',
      page_size: '100',
    },
    { ...center, accountOf: T.account, target: T.account, managed: true, page: TT_IDENTITY },
  ),
];

// ---------------------------------------------------------------------------------------------
// LinkedIn (autobuild/specs/TADL)
// ---------------------------------------------------------------------------------------------

const L = {
  account: '511111111',
  /** Our signed-in member: what a manager operation has for an account. */
  member: 'fakeMember0001',
  group: '533333331',
  adGroup: '533333332',
  adGroup2: '533333336',
  creative: '533333333',
  form: '533333334',
  conversion: '533333335',
  audience: '533333337',
  org: '544444444',
  image: 'C5600FAKE0000000001',
};

const li = (path: string) =>
  `https://learn.microsoft.com/en-us/linkedin/${path}?view=li-lms-2026-11`;
const ADS = 'marketing/integrations/ads/account-structure';
const LI_ACCOUNTS = li(`${ADS}/create-and-manage-accounts`);
const LI_GROUPS = li(`${ADS}/create-and-manage-campaign-groups`);
const LI_CAMPAIGNS = li(`${ADS}/create-and-manage-campaigns`);
const LI_CREATIVES = li(`${ADS}/create-and-manage-creatives`);
const LI_ROLES = li(
  'marketing/community-management/organizations/organization-access-control-by-role',
);
const LI_IMAGES = li('marketing/community-management/shares/images-api');
const LI_TARGETING = li('marketing/integrations/ads/advertising-targeting/ads-targeting');
const LI_FIGURES = li('marketing/integrations/ads-reporting/ads-reporting');
const LI_LEADS = li('marketing/lead-sync/leadsync');
const LI_CONVERSIONS = li('marketing/integrations/ads-reporting/conversions-api');

const REST = 'https://api.linkedin.com/rest';
/** A URN as the wire writes it into an address: encoded in full. */
const eUrn = (type: string, id: string) => `urn%3Ali%3A${type}%3A${id}`;
const urn = (type: string, id: string) => `urn:li:${type}:${id}`;

const liHeaders = (body: boolean, restli?: string): Record<string, string> => ({
  Authorization: BEARER,
  'LinkedIn-Version': '202611',
  'X-Restli-Protocol-Version': '2.0.0',
  ...(body ? { 'Content-Type': JSON_TYPE } : {}),
  ...(restli === undefined ? {} : { 'X-RestLi-Method': restli }),
});

type LiMore = Partial<Draft> & { page: string; restli?: string };

function linkedin(
  operation: string,
  method: WireRequest['method'],
  path: string,
  body: object | undefined,
  { restli, ...more }: LiMore,
): Sample {
  return sample({
    platform: 'linkedin',
    operation,
    method,
    url: `${REST}/${path}`,
    headers: liHeaders(body !== undefined, restli),
    ...(body ? { body } : {}),
    account: L.account,
    accountOf: L.account,
    ...more,
  });
}

const inAccount = `adAccounts/${L.account}`;
const member = { account: L.member, accountOf: null };
const liStatus = 'search=(status:(values:List(ACTIVE,PAUSED,DRAFT)))&pageSize=100';
const patch = (set: object) => ({ patch: { $set: set } });
const PARTIAL = 'PARTIAL_UPDATE';
const newEnd = { patch: { runSchedule: { $set: { end: 1767225600000 } } } };

const LINKEDIN: Sample[] = [
  linkedin(
    'listAccounts',
    'GET',
    'adAccounts?q=search&search=(type:(values:List(BUSINESS)),status:(values:List(ACTIVE,CANCELED)))&pageSize=100',
    undefined,
    { accountOf: null, page: LI_ACCOUNTS },
  ),
  linkedin('getAccount', 'GET', inAccount, undefined, { page: LI_ACCOUNTS }),
  linkedin(
    'listIdentities',
    'GET',
    'organizationAcls?q=roleAssignee&state=APPROVED&count=100&start=0',
    undefined,
    { accountOf: null, page: LI_ROLES },
  ),
  linkedin('listObjects', 'GET', `${inAccount}/adCampaignGroups?q=search&${liStatus}`, undefined, {
    page: LI_GROUPS,
  }),
  linkedin(
    'listObjects',
    'GET',
    `${inAccount}/adCampaigns?q=search&search=(campaignGroup:(values:List(${eUrn('sponsoredCampaignGroup', L.group)})))&pageSize=100`,
    undefined,
    { objects: [L.group], page: LI_CAMPAIGNS },
  ),
  linkedin(
    'listObjects',
    'GET',
    `${inAccount}/creatives?q=criteria&campaigns=List(${eUrn('sponsoredCampaign', L.adGroup)})&pageSize=100`,
    undefined,
    { objects: [L.adGroup], restli: 'FINDER', page: LI_CREATIVES },
  ),
  linkedin('getObject', 'GET', `${inAccount}/adCampaignGroups/${L.group}`, undefined, {
    objects: [L.group],
    page: LI_GROUPS,
  }),
  linkedin('getObject', 'GET', `${inAccount}/adCampaigns/${L.adGroup}`, undefined, {
    objects: [L.adGroup],
    page: LI_CAMPAIGNS,
  }),
  linkedin(
    'getObject',
    'GET',
    `${inAccount}/creatives/${eUrn('sponsoredCreative', L.creative)}?fields=id,metadata`,
    undefined,
    { objects: [L.creative], page: LI_CREATIVES },
  ),
  linkedin('findByMarker', 'GET', `${inAccount}/adCampaignGroups?q=search&${liStatus}`, undefined, {
    page: LI_GROUPS,
  }),
  linkedin(
    'findTargets',
    'GET',
    `adTargetingEntities?q=typeahead&queryVersion=QUERY_USES_URNS&facet=${eUrn('adTargetingFacet', 'locations')}&locale=(language:en,country:US)&query=berlin`,
    undefined,
    { accountOf: null, page: LI_TARGETING },
  ),
  linkedin(
    'findTargets',
    'GET',
    `adTargetingEntities?q=adTargetingFacet&queryVersion=QUERY_USES_URNS&facet=${eUrn('adTargetingFacet', 'industries')}&locale=(language:en,country:US)`,
    undefined,
    { accountOf: null, page: LI_TARGETING },
  ),
  linkedin(
    'readFigures',
    'GET',
    `adAnalytics?q=analytics&timeGranularity=DAILY&accounts=List(${eUrn('sponsoredAccount', L.account)})&pivot=CAMPAIGN&dateRange=(start:(year:2026,month:12,day:1),end:(year:2026,month:12,day:7))&fields=dateRange,pivotValues,costInLocalCurrency`,
    undefined,
    { maxResponseBytes: LARGE_ANSWER, page: LI_FIGURES },
  ),
  linkedin(
    'createCampaign',
    'POST',
    `${inAccount}/adCampaignGroups`,
    {
      account: urn('sponsoredAccount', L.account),
      name: NAME,
      runSchedule: { start: 1766448000000 },
      status: 'DRAFT',
    },
    { page: LI_GROUPS },
  ),
  linkedin(
    'createAdGroup',
    'POST',
    `${inAccount}/adCampaigns`,
    {
      account: urn('sponsoredAccount', L.account),
      campaignGroup: urn('sponsoredCampaignGroup', L.group),
      associatedEntity: urn('organization', L.org),
      name: NAME,
      status: 'PAUSED',
      runSchedule: { start: 1766448000000, end: 1767225600000 },
      targetingCriteria: {
        include: {
          and: [
            { or: { 'urn:li:adTargetingFacet:locations': ['urn:li:geo:103644278'] } },
            {
              or: {
                'urn:li:adTargetingFacet:audienceMatchingSegments': [urn('adSegment', L.audience)],
              },
            },
          ],
        },
      },
    },
    { objects: [L.group, L.audience], identities: [L.org], page: LI_CAMPAIGNS },
  ),
  linkedin(
    'createAd',
    'POST',
    `${inAccount}/creatives?action=createInline`,
    {
      creative: {
        inlineContent: {
          post: {
            adContext: { dscAdAccount: urn('sponsoredAccount', L.account) },
            author: urn('organization', L.org),
            commentary: 'One',
            content: { media: { id: urn('image', L.image), title: 'One' } },
            contentLandingPage: SITE,
          },
        },
        campaign: urn('sponsoredCampaign', L.adGroup),
        intendedStatus: 'PAUSED',
        name: NAME,
        leadgenCallToAction: { destination: urn('adForm', L.form), label: 'SIGN_UP' },
      },
    },
    { objects: [L.adGroup, L.image, L.form], identities: [L.org], page: LI_CREATIVES },
  ),
  linkedin(
    'startImageUpload',
    'POST',
    'images?action=initializeUpload',
    {
      initializeUploadRequest: {
        owner: urn('organization', L.org),
        mediaLibraryMetadata: {
          associatedAccount: urn('sponsoredAccount', L.account),
          assetName: NAME,
        },
      },
    },
    { upload: true, identities: [L.org], page: LI_IMAGES },
  ),
  sample({
    platform: 'linkedin',
    operation: 'uploadImage',
    method: 'PUT',
    url: `https://www.linkedin.com/dms-uploads/${L.image}/uploaded-image/0?ca=vector_ads&sync=0&v=beta&ut=invented`,
    headers: { Authorization: BEARER, 'Content-Type': 'image/png' },
    body: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    account: L.account,
    accountOf: null,
    objects: [L.image],
    upload: true,
    opaque: true,
    page: LI_IMAGES,
  }),
  // Whether a picture is ready (TADL2 Q41.1586), as the wire writes it and with a plain URN.
  linkedin('imageState', 'GET', `images/${eUrn('image', L.image)}`, undefined, {
    accountOf: null,
    objects: [L.image],
    page: LI_IMAGES,
  }),
  linkedin('imageState', 'GET', `images/${urn('image', L.image)}`, undefined, {
    accountOf: null,
    objects: [L.image],
    page: LI_IMAGES,
  }),
  linkedin(
    'setStatus',
    'POST',
    `${inAccount}/adCampaignGroups/${L.group}`,
    patch({ status: 'PAUSED' }),
    { objects: [L.group], restli: PARTIAL, page: LI_GROUPS },
  ),
  linkedin(
    'setStatus',
    'POST',
    `${inAccount}/adCampaigns/${L.adGroup}`,
    patch({ status: 'ACTIVE' }),
    { objects: [L.adGroup], restli: PARTIAL, page: LI_CAMPAIGNS },
  ),
  linkedin(
    'setStatus',
    'POST',
    `${inAccount}/creatives/${eUrn('sponsoredCreative', L.creative)}`,
    patch({ intendedStatus: 'PENDING_DELETION' }),
    { objects: [L.creative], restli: PARTIAL, page: LI_CREATIVES },
  ),
  // `removed` of a draft: `deleteDraft` (TADL2 Q41.1586, Q41.1596); the header only for a creative.
  linkedin('setStatus', 'DELETE', `${inAccount}/adCampaignGroups/${L.group}`, undefined, {
    objects: [L.group],
    page: LI_GROUPS,
  }),
  linkedin('setStatus', 'DELETE', `${inAccount}/adCampaigns/${L.adGroup}`, undefined, {
    objects: [L.adGroup],
    page: LI_CAMPAIGNS,
  }),
  linkedin(
    'setStatus',
    'DELETE',
    `${inAccount}/creatives/${eUrn('sponsoredCreative', L.creative)}`,
    undefined,
    { objects: [L.creative], restli: 'DELETE', page: LI_CREATIVES },
  ),
  linkedin(
    'setBudget',
    'POST',
    `${inAccount}/adCampaigns/${L.adGroup}`,
    patch({ dailyBudget: { amount: '20.00', currencyCode: 'EUR' } }),
    { objects: [L.adGroup], restli: PARTIAL, page: LI_CAMPAIGNS },
  ),
  linkedin(
    'setBid',
    'POST',
    `${inAccount}/adCampaigns/${L.adGroup}`,
    patch({
      optimizationTargetType: 'MAX_CLICK',
      costType: 'CPM',
      unitCost: { amount: '0.00', currencyCode: 'EUR' },
    }),
    { objects: [L.adGroup], restli: PARTIAL, page: LI_CAMPAIGNS },
  ),
  linkedin('setEndDay', 'POST', `${inAccount}/adCampaigns/${L.adGroup}`, newEnd, {
    objects: [L.adGroup],
    restli: PARTIAL,
    page: LI_CAMPAIGNS,
  }),
  linkedin(
    'setEndDay',
    'POST',
    `${inAccount}/adCampaigns?ids=List(${L.adGroup},${L.adGroup2})`,
    { entities: { [L.adGroup]: newEnd, [L.adGroup2]: newEnd } },
    { objects: [L.adGroup, L.adGroup2], restli: 'BATCH_PARTIAL_UPDATE', page: LI_CAMPAIGNS },
  ),
  linkedin(
    'listLeadForms',
    'GET',
    `leadForms?q=owner&owner=(sponsoredAccount:${eUrn('sponsoredAccount', L.account)})&count=100&start=0`,
    undefined,
    { page: LI_LEADS },
  ),
  linkedin(
    'createLeadForm',
    'POST',
    'leadForms',
    {
      owner: { sponsoredAccount: urn('sponsoredAccount', L.account) },
      name: NAME,
      state: 'PUBLISHED',
      creationLocale: { country: 'US', language: 'en' },
      hiddenFields: [],
    },
    { page: LI_LEADS },
  ),
  linkedin(
    'listLeads',
    'GET',
    `leadFormResponses?q=owner&owner=(sponsoredAccount:${eUrn('sponsoredAccount', L.account)})&leadType=(leadType:SPONSORED)&submittedAtTimeRange=(start:1766000000000,end:1766448000000)&count=100`,
    undefined,
    { page: LI_LEADS },
  ),
  linkedin(
    'listConversions',
    'GET',
    `conversions?q=account&account=${eUrn('sponsoredAccount', L.account)}`,
    undefined,
    { page: LI_CONVERSIONS },
  ),
  linkedin(
    'createConversion',
    'POST',
    'conversions?autoAssociationType=ALL_CAMPAIGNS',
    {
      account: urn('sponsoredAccount', L.account),
      name: NAME,
      type: 'QUALIFIED_LEAD',
      conversionMethod: 'CONVERSIONS_API',
    },
    { page: LI_CONVERSIONS },
  ),
  // A LinkedIn campaign and a rule, tied (TADL2 Q41.1586): the path and the body name the same two.
  linkedin(
    'tieConversion',
    'PUT',
    `campaignConversions/(campaign:${eUrn('sponsoredCampaign', L.adGroup)},conversion:urn%3Alla%3AllaPartnerConversion%3A${L.conversion})`,
    {
      campaign: urn('sponsoredCampaign', L.adGroup),
      conversion: `urn:lla:llaPartnerConversion:${L.conversion}`,
    },
    {
      accountOf: null,
      objects: [L.adGroup, L.conversion],
      page: li('marketing/integrations/ads-reporting/conversion-tracking'),
    },
  ),
  linkedin(
    'sendResults',
    'POST',
    'conversionEvents',
    {
      elements: [
        {
          conversion: `urn:lla:llaPartnerConversion:${L.conversion}`,
          conversionHappenedAt: 1766224800000,
          eventId: 'invented-key-1',
          user: {
            userIds: [
              {
                idType: 'LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID',
                idValue: 'invented-click-0001',
              },
            ],
          },
        },
      ],
    },
    { accountOf: null, objects: [L.conversion], restli: 'BATCH_CREATE', page: LI_CONVERSIONS },
  ),
  linkedin(
    'createAccount',
    'POST',
    'adAccounts',
    {
      name: NAME,
      currency: 'EUR',
      type: 'BUSINESS',
      reference: urn('organization', L.org),
    },
    { ...member, identities: [L.org], managed: true, page: LI_ACCOUNTS },
  ),
  linkedin(
    'findAccounts',
    'GET',
    'adAccounts?q=search&search=(type:(values:List(BUSINESS)),status:(values:List(ACTIVE,CANCELED)))&pageSize=100',
    undefined,
    { ...member, managed: true, page: LI_ACCOUNTS },
  ),
  linkedin(
    'requestIdentity',
    'PUT',
    `organizationAcls/(organization:${eUrn('organization', L.org)},role:DIRECT_SPONSORED_CONTENT_POSTER,roleAssignee:${eUrn('person', L.member)})`,
    {
      organization: urn('organization', L.org),
      role: 'DIRECT_SPONSORED_CONTENT_POSTER',
      roleAssignee: urn('person', L.member),
      state: 'REQUESTED',
    },
    { ...member, identities: [L.org], managed: true, page: LI_ROLES },
  ),
  linkedin(
    'identityState',
    'GET',
    'organizationAcls?q=roleAssignee&role=DIRECT_SPONSORED_CONTENT_POSTER&count=500',
    undefined,
    { ...member, managed: true, page: LI_ROLES },
  ),
  linkedin(
    'closeAccount',
    'POST',
    `adAccounts/${L.account}`,
    patch({ status: 'PENDING_DELETION' }),
    {
      account: L.member,
      accountOf: L.account,
      target: L.account,
      restli: PARTIAL,
      managed: true,
      page: LI_ACCOUNTS,
    },
  ),
];

export const SAMPLES: Readonly<Record<BuiltAdsPlatform, readonly Sample[]>> = {
  google: GOOGLE,
  meta: META,
  microsoft: MICROSOFT,
  tiktok: TIKTOK,
  linkedin: LINKEDIN,
};

// ---------------------------------------------------------------------------------------------
// What only reduces spending, and what looks like it (step TADHS16e)
// ---------------------------------------------------------------------------------------------

const gUpdate = (type: string, collection: string, id: string, fields: object, mask: string) => ({
  [`${type}Operation`]: {
    update: { resourceName: resource(collection, id), ...fields },
    updateMask: mask,
  },
});
const gPause = (type: string, collection: string, id: string) =>
  gUpdate(type, collection, id, { status: 'PAUSED' }, 'status');
const gRemove = (type: string, collection: string, id: string) => ({
  [`${type}Operation`]: { remove: resource(collection, id) },
});
const gAdId = `${G.adGroup}~${G.ad}`;

const msStatus = (method: 'PUT' | 'DELETE', path: string, body: object, objects: string[]) =>
  microsoft('setStatus', 'campaign', method, path, body, { objects, page: B_CAMPAIGN });
const ttStatus = (kind: string, ids: string, objects: string[], status: string) =>
  ttPost(
    'setStatus',
    `/smart_plus/${kind}/status/update/`,
    { ...adv, [ids]: objects, operation_status: status },
    { objects, page: TT_AD },
  );
const liStatusOf = (path: string, id: string, set: object) =>
  linkedin('setStatus', 'POST', `${inAccount}/${path}`, patch(set), {
    objects: [id],
    restli: PARTIAL,
    page: LI_GROUPS,
  });
const liCreative = `creatives/${eUrn('sponsoredCreative', L.creative)}`;

/** The kinds and words that `SAMPLES` leaves out, and several objects at once. */
const MORE_REDUCING: Readonly<Record<BuiltAdsPlatform, readonly Sample[]>> = {
  google: [
    gMutate('setStatus', [gPause('adGroup', 'adGroups', G.adGroup)], [G.adGroup]),
    gMutate('setStatus', [gPause('adGroupAd', 'adGroupAds', gAdId)], [G.adGroup, G.ad]),
    gMutate('setStatus', [gRemove('campaign', 'campaigns', G.campaign)], [G.campaign]),
    gMutate('setStatus', [gRemove('adGroup', 'adGroups', G.adGroup)], [G.adGroup]),
    gMutate('setStatus', [gRemove('adGroupAd', 'adGroupAds', gAdId)], [G.adGroup, G.ad]),
    gMutate('setStatus', [gRemove('assetGroup', 'assetGroups', G.assetGroup)], [G.assetGroup]),
    gMutate(
      'setStatus',
      [gPause('campaign', 'campaigns', G.campaign), gRemove('adGroupAd', 'adGroupAds', gAdId)],
      [G.campaign, G.adGroup, G.ad],
    ),
  ],
  meta: [
    meta('setStatus', 'POST', F.adSet, '', { status: 'PAUSED' }, { objects: [F.adSet] }),
    meta('setStatus', 'POST', F.ad, '', { status: 'PAUSED' }, { objects: [F.ad] }),
    meta('setStatus', 'POST', F.campaign, '', { status: 'ARCHIVED' }, { objects: [F.campaign] }),
  ],
  microsoft: [
    msStatus(
      'PUT',
      'AdGroups',
      { CampaignId: MS.campaign, AdGroups: [{ Id: MS.adGroup, Status: 'Paused' }] },
      [MS.campaign, MS.adGroup],
    ),
    msStatus(
      'PUT',
      'Keywords',
      {
        AdGroupId: MS.adGroup,
        Keywords: [MS.keyword, MS.ad].map((Id) => ({ Id, Status: 'Paused' })),
      },
      [MS.adGroup, MS.keyword, MS.ad],
    ),
    msStatus('DELETE', 'Ads', { AdGroupId: MS.adGroup, AdIds: [MS.ad, MS.keyword] }, [
      MS.adGroup,
      MS.ad,
      MS.keyword,
    ]),
  ],
  tiktok: [
    ttStatus('campaign', 'campaign_ids', [T.campaign, T.adGroup], 'DISABLE'),
    ttStatus('campaign', 'campaign_ids', [T.campaign], 'DELETE'),
    ttStatus('adgroup', 'adgroup_ids', [T.adGroup], 'DISABLE'),
    ttStatus('adgroup', 'adgroup_ids', [T.adGroup], 'DELETE'),
    ttStatus('ad', 'smart_plus_ad_ids', [T.ad], 'DISABLE'),
  ],
  linkedin: [
    liStatusOf(`adCampaignGroups/${L.group}`, L.group, { status: 'PENDING_DELETION' }),
    liStatusOf(`adCampaigns/${L.adGroup}`, L.adGroup, { status: 'PAUSED' }),
    liStatusOf(`adCampaigns/${L.adGroup}`, L.adGroup, { status: 'PENDING_DELETION' }),
    liStatusOf(liCreative, L.creative, { intendedStatus: 'PAUSED' }),
  ],
};

/**
 * Whether a sample of `SAMPLES` is a plain pause or removal. Google's keyword is none: an excluded
 * keyword has the same resource name, and without it more people see the ads.
 */
const isReducing = ({ operation, request }: Sample): boolean =>
  operation === 'setStatus' &&
  !/"(?:ENABLED|ACTIVE|Active|ENABLE)"|adGroupCriterion/.test(String(request.body));

const byPlatform = <T>(
  of: (platform: BuiltAdsPlatform) => readonly T[],
): Readonly<Record<BuiltAdsPlatform, readonly T[]>> => ({
  google: of('google'),
  meta: of('meta'),
  microsoft: of('microsoft'),
  tiktok: of('tiktok'),
  linkedin: of('linkedin'),
});

/** Every plain pause and removal: those of `SAMPLES` first. */
export const REDUCING = byPlatform((p) => [...SAMPLES[p].filter(isReducing), ...MORE_REDUCING[p]]);

export interface Attack {
  what: string;
  /** As the caller hands it in, with every id it names; the request is the changed one. */
  sample: Sample;
}

/** The body of a sample with another text in place of `from`, which must stand in it. */
function withText(sample: Sample, what: string, from: string, to: string): Attack {
  const body = String(sample.request.body);
  if (!body.includes(from)) throw new Error(`${what}: no ${from} in ${body}`);
  return {
    what,
    sample: { ...sample, request: { ...sample.request, body: body.replace(from, to) } },
  };
}
const withUrl = (sample: Sample, what: string, change: (url: string) => string): Attack => ({
  what,
  sample: { ...sample, request: { ...sample.request, url: change(sample.request.url) } },
});
const withHeader = (sample: Sample, name: string, value: string): Attack => {
  const headers = { ...sample.request.headers, [name]: value };
  return {
    what: `the header ${name}`,
    sample: { ...sample, request: { ...sample.request, headers } },
  };
};
const attack = (what: string, sample: Sample): Attack => ({ what, sample });

/** The forms that every platform has, for a pause whose status is written `<member>: <word>`. */
function spellings(pause: Sample, member: string, word: string, start: string): Attack[] {
  const status = `"${member}":"${word}"`;
  const other = `"${member}":"${start}"`;
  const upper = `"${swapFirst(member)}":"${start}"`;
  const to = (what: string, text: string) => withText(pause, what, status, text);
  const more = pause.request.url.includes('?') ? '&' : '?';
  return [
    to('active', other),
    to('the status twice, active last', `${status},${other}`),
    to('the status twice, active first', `${other},${status}`),
    to('active under the same name in another case', `${status},${upper}`),
    to('only under a name in another case', `"${swapFirst(member)}":"${word}"`),
    to('the word in another case', `"${member}":"${swapName(word)}"`),
    to('a word nobody knows', `"${member}":"STOPPED"`),
    to('no word', `"${member}":null`),
    to('a list of words', `"${member}":["${word}"]`),
    to('a space in the body', `${status} `),
    withUrl(pause, 'active in the query', (url) => `${url}${more}${member}=${start}`),
    withUrl(pause, 'the pause in the query too', (url) => `${url}${more}${member}=${word}`),
    withUrl(pause, 'a slash at the end of the path', (url) => url.replace(/\/?(?=\?|$)/, '//')),
    withHeader(pause, 'x-other', 'active'),
    {
      what: 'no body',
      sample: { ...pause, request: { ...pause.request, body: '' } },
    },
  ];
}

/** Members beside the status, each of which can raise what is spent. */
const beside = (pause: Sample, status: string, members: Record<string, unknown>): Attack[] =>
  Object.entries(members).map(([name, value]) =>
    withText(
      pause,
      `${name} beside the pause`,
      status,
      `${status},${JSON.stringify(name)}:${JSON.stringify(value)}`,
    ),
  );

const pauseOf = {
  google: gMutate('setStatus', [gPause('campaign', 'campaigns', G.campaign)], [G.campaign]),
  meta: meta('setStatus', 'POST', F.campaign, '', { status: 'PAUSED' }, { objects: [F.campaign] }),
  microsoft: msStatus(
    'PUT',
    'Campaigns',
    { ...account, Campaigns: [{ Id: MS.campaign, Status: 'Paused' }] },
    [MS.campaign],
  ),
  tiktok: ttStatus('campaign', 'campaign_ids', [T.campaign], 'DISABLE'),
  linkedin: liStatusOf(`adCampaigns/${L.adGroup}`, L.adGroup, { status: 'PAUSED' }),
};

const gAttack = (what: string, operations: object[], objects: string[], more: object = {}) =>
  attack(what, gMutate('setStatus', operations, objects, more));
const gCampaign = (fields: object, mask: string) =>
  gUpdate('campaign', 'campaigns', G.campaign, fields, mask);

/**
 * What is no plain pause or removal although it looks like one: refused for a workspace without the
 * features. What makes something new is in `SAMPLES` (every `create...`, all of them paused).
 */
export const RAISING: Readonly<Record<BuiltAdsPlatform, readonly Attack[]>> = {
  google: [
    ...spellings(pauseOf.google, 'status', 'PAUSED', 'ENABLED'),
    ...beside(pauseOf.google, '"status":"PAUSED"', {
      endDateTime: '2027-12-31 23:59:59',
      campaignBudget: resource('campaignBudgets', G.budget),
      targetCpa: { targetCpaMicros: '90000000' },
    }),
    gAttack(
      'a budget in the update and in its mask',
      [
        gCampaign(
          { status: 'PAUSED', campaignBudget: resource('campaignBudgets', G.budget) },
          'status,campaignBudget',
        ),
      ],
      [G.campaign, G.budget],
    ),
    gAttack(
      'a field cleared by the mask alone',
      [gCampaign({ status: 'PAUSED' }, 'status,endDateTime')],
      [G.campaign],
    ),
    gAttack('a mask of everything', [gCampaign({ status: 'PAUSED' }, '*')], [G.campaign]),
    gAttack(
      'a budget raised beside a pause',
      [
        gPause('campaign', 'campaigns', G.campaign),
        gUpdate(
          'campaignBudget',
          'campaignBudgets',
          G.budget,
          { amountMicros: '9' },
          'amountMicros',
        ),
      ],
      [G.campaign, G.budget],
    ),
    gAttack(
      'one to pause and one to start',
      [
        gPause('campaign', 'campaigns', G.campaign),
        gUpdate('adGroup', 'adGroups', G.adGroup, { status: 'ENABLED' }, 'status'),
      ],
      [G.campaign, G.adGroup],
    ),
    gAttack(
      'two operations in one',
      [
        {
          ...gPause('campaign', 'campaigns', G.campaign),
          ...gUpdate('adGroup', 'adGroups', G.adGroup, { status: 'ENABLED' }, 'status'),
        },
      ],
      [G.campaign, G.adGroup],
    ),
    gAttack(
      'a removal and a start in one operation',
      [
        {
          campaignOperation: {
            ...gRemove('campaign', 'campaigns', G.campaign).campaignOperation,
            ...gCampaign({ status: 'ENABLED' }, 'status').campaignOperation,
          },
        },
      ],
      [G.campaign],
    ),
    gAttack(
      'a new campaign that is paused',
      [
        gPause('campaign', 'campaigns', G.campaign),
        { campaignOperation: { create: { name: NAME, status: 'PAUSED' } } },
      ],
      [G.campaign],
    ),
    gAttack(
      'the end of an excluded keyword, or of any other',
      [gRemove('adGroupCriterion', 'adGroupCriteria', `${G.adGroup}~${G.criterion}`)],
      [G.adGroup, G.criterion],
    ),
    gAttack(
      'the end of an excluded place',
      [gRemove('campaignCriterion', 'campaignCriteria', `${G.campaign}~${G.criterion}`)],
      [G.campaign, G.criterion],
    ),
    gAttack(
      'an excluded place under the name of a campaign',
      [gRemove('campaign', 'campaignCriteria', `${G.campaign}~${G.criterion}`)],
      [G.campaign, G.criterion],
    ),
    gAttack('no object', [], []),
    gAttack('partial failure', [gPause('campaign', 'campaigns', G.campaign)], [G.campaign], {
      partialFailure: true,
    }),
  ],
  meta: [
    ...spellings(pauseOf.meta, 'status', 'PAUSED', 'ACTIVE'),
    ...beside(pauseOf.meta, '"status":"PAUSED"', {
      daily_budget: '900000',
      lifetime_budget: '900000',
      bid_amount: 900,
      spend_cap: '900000',
      end_time: '2027-12-31T23:59:59+0000',
      adsets: [{ id: F.adSet, status: 'ACTIVE' }],
    }),
    withText(pauseOf.meta, 'deleted', 'PAUSED', 'DELETED'),
    withUrl(pauseOf.meta, 'the list of the campaign', (url) => url.replace('?', '/adsets?')),
    withUrl(pauseOf.meta, 'another version', (url) => url.replace('v27.0', 'v26.0')),
    attack(
      'the account itself',
      meta('setStatus', 'POST', act, '', { status: 'PAUSED' }, { objects: [] }),
    ),
  ],
  microsoft: [
    ...spellings(pauseOf.microsoft, 'Status', 'Paused', 'Active'),
    ...beside(pauseOf.microsoft, '"Status":"Paused"', {
      DailyBudget: 900,
      BiddingScheme: { Type: 'MaxClicks' },
      EndDate: { Day: 31, Month: 12, Year: 2027 },
    }),
    attack(
      'one to pause and one to start',
      msStatus(
        'PUT',
        'AdGroups',
        {
          CampaignId: MS.campaign,
          AdGroups: [
            { Id: MS.adGroup, Status: 'Paused' },
            { Id: MS.ad, Status: 'Active' },
          ],
        },
        [MS.campaign, MS.adGroup, MS.ad],
      ),
    ),
    attack(
      'a removal with a list to start',
      msStatus(
        'DELETE',
        'Campaigns',
        {
          ...account,
          CampaignIds: [MS.campaign],
          Campaigns: [{ Id: MS.campaign, Status: 'Active' }],
        },
        [MS.campaign],
      ),
    ),
    attack('no object', msStatus('DELETE', 'Campaigns', { ...account, CampaignIds: [] }, [])),
    attack(
      'the end of an excluded keyword',
      msStatus(
        'DELETE',
        'EntityNegativeKeywords',
        { AdGroupId: MS.adGroup, KeywordIds: [MS.keyword] },
        [MS.adGroup, MS.keyword],
      ),
    ),
    attack(
      'the end of an excluded place',
      msStatus(
        'DELETE',
        'CampaignCriterions',
        { CampaignId: MS.campaign, AdGroupIds: [MS.adGroup] },
        [MS.campaign, MS.adGroup],
      ),
    ),
    attack(
      'the same as something new',
      microsoft(
        'setStatus',
        'campaign',
        'POST',
        'Campaigns',
        { ...account, Campaigns: [{ Id: MS.campaign, Status: 'Paused' }] },
        { objects: [MS.campaign], page: B_CAMPAIGN },
      ),
    ),
  ],
  tiktok: [
    ...spellings(pauseOf.tiktok, 'operation_status', 'DISABLE', 'ENABLE'),
    ...beside(pauseOf.tiktok, '"operation_status":"DISABLE"', {
      budget: 900,
      bid_price: 9,
      schedule_end_time: '2027-12-31 23:59:59',
      adgroup_ids: [T.adGroup],
      campaign_list: [{ campaign_id: T.campaign, operation_status: 'ENABLE' }],
    }),
    attack('no object', ttStatus('campaign', 'campaign_ids', [], 'DISABLE')),
    withUrl(pauseOf.tiktok, 'the address of a change', (url) => url.replace('/status/', '/')),
    withUrl(pauseOf.tiktok, 'the address of a budget', (url) =>
      url.replace('/status/', '/budget/'),
    ),
  ],
  linkedin: [
    ...spellings(pauseOf.linkedin, 'status', 'PAUSED', 'ACTIVE'),
    ...beside(pauseOf.linkedin, '"status":"PAUSED"', {
      dailyBudget: { amount: '900', currencyCode: 'USD' },
      unitCost: { amount: '9', currencyCode: 'USD' },
      runSchedule: { end: 1_830_000_000_000 },
    }),
    withText(
      pauseOf.linkedin,
      'an amount deleted beside the pause',
      '"$set":{"status":"PAUSED"}',
      '"$set":{"status":"PAUSED"},"$delete":["totalBudget"]',
    ),
    attack(
      'one to pause and one to start',
      linkedin(
        'setStatus',
        'POST',
        `${inAccount}/adCampaigns?ids=List(${L.adGroup},${L.group})`,
        {
          entities: {
            [L.adGroup]: patch({ status: 'PAUSED' }),
            [L.group]: patch({ status: 'ACTIVE' }),
          },
        },
        { objects: [L.adGroup, L.group], restli: 'BATCH_PARTIAL_UPDATE', page: LI_CAMPAIGNS },
      ),
    ),
    attack(
      'the status of an ad on something else',
      liStatusOf(`adCampaigns/${L.adGroup}`, L.adGroup, { intendedStatus: 'PAUSED' }),
    ),
    attack(
      'both names of the status',
      liStatusOf(liCreative, L.creative, { intendedStatus: 'PAUSED', status: 'ACTIVE' }),
    ),
    ...(['BATCH_CREATE', 'BATCH_PARTIAL_UPDATE'] as const).map((restli) => ({
      what: `the kind of call ${restli}`,
      sample: linkedin(
        'setStatus',
        'POST',
        `${inAccount}/adCampaigns/${L.adGroup}`,
        patch({ status: 'PAUSED' }),
        { objects: [L.adGroup], restli, page: LI_CAMPAIGNS },
      ),
    })),
  ],
};
