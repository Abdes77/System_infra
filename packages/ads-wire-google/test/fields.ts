// Finds the names in a built request that Google does not know: members, enum values, the paths of
// an `updateMask` and the fields of a query. The names stand in `fixtures/v26-fields.json`, which
// `extract-fields.mjs` takes from Google's definition. Only tests import this file.
import { readFileSync } from 'node:fs';
import type { WireRequest } from '../src/wire.ts';

type Member = null | string | readonly string[];
interface Definition {
  types: Readonly<Record<string, Readonly<Record<string, Member>>>>;
  /** Per type the members that hold a list. */
  lists: Readonly<Record<string, readonly string[]>>;
}

const extract = JSON.parse(
  readFileSync(new URL('./fixtures/v26-fields.json', import.meta.url), 'utf8'),
);
const ADS: Definition = { types: extract.ads, lists: extract.lists.ads };
const DATA_MANAGER: Definition = {
  types: extract.dataManager,
  lists: extract.lists.dataManager,
};

/** The type of the body, by the address after `/customers/<number>`. */
const ADS_BODIES: Readonly<Record<string, string>> = {
  '/googleAds:search': 'SearchGoogleAdsRequest',
  '/googleAds:mutate': 'MutateGoogleAdsRequest',
  '/assets:mutate': 'MutateAssetsRequest',
  '/campaignCriteria:mutate': 'MutateCampaignCriteriaRequest',
  '/adGroupCriteria:mutate': 'MutateAdGroupCriteriaRequest',
  '/accountBudgetProposals:mutate': 'MutateAccountBudgetProposalRequest',
  ':createCustomerClient': 'CreateCustomerClientRequest',
};
const ADS_ADDRESS = /^https:\/\/googleads\.googleapis\.com\/v26\/customers\/\d+([/:][A-Za-z:]+)$/;
const LIST_ADDRESS =
  'https://googleads.googleapis.com/v26/customers:listAccessibleCustomers' as const;
const INGEST_ADDRESS = 'https://datamanager.googleapis.com/v1/events:ingest' as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The body of a request as JSON. Refuses what a JSON reader would silently repair or drop. */
export function jsonBody(request: WireRequest): unknown {
  const { body } = request;
  if (body === undefined) throw new Error('the request has no body');
  const text =
    typeof body === 'string'
      ? body
      : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
  const value: unknown = JSON.parse(text);
  // Whitespace outside strings goes. No pattern spans a whole string: that overflows the stack on a large image.
  let inside = false;
  const bare = text.replace(/\\.|"|\s+/g, (m) => {
    if (m === '"') inside = !inside;
    return inside || m === '"' ? m : '';
  });
  if (JSON.stringify(value) !== bare) {
    throw new Error('the body holds a member twice, or a number or text in another form than JSON');
  }
  return value;
}

// ---------- queries ----------

export interface Query {
  select: string[];
  from: string;
  /** `text` is the condition with one space between its parts. */
  where: { field: string; operator: string; values: string[]; text: string }[];
  orderBy: string[];
  limit: string | null;
}

/** A value and the word after it need a space between them: `5AND` is a piece put together wrong. */
const TOKEN =
  /\s*((?:'(?:[^'\\\n\r]|\\[\\'"nrt])*'|"(?:[^"\\\n\r]|\\[\\'"nrt])*"|-?\d+(?:\.\d+)?)(?![\w.])|[A-Za-z][\w.]*|!=|>=|<=|[=<>(),])/y;
const FIELD = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*)*$/;
const VALUE = /^(?:['"].*|-?\d.*|[A-Z][A-Z0-9_]*|true|false)$/;
const WORDS = [
  'NOT REGEXP_MATCH',
  'REGEXP_MATCH',
  'CONTAINS ANY',
  'CONTAINS ALL',
  'CONTAINS NONE',
  'NOT LIKE',
  'NOT IN',
  'IS NOT NULL',
  'IS NULL',
  'BETWEEN',
  'DURING',
  'LIKE',
  'IN',
].map((operator) => operator.split(' '));

/**
 * Reads a query by Google's grammar, keywords in capitals. Anything else, also a clause the package
 * never writes (`PARAMETERS`), throws: a part that is not understood is not compared.
 */
export function readQuery(text: string): Query {
  const tokens: string[] = [];
  for (TOKEN.lastIndex = 0; text.slice(TOKEN.lastIndex).trim() !== ''; ) {
    const match = TOKEN.exec(text);
    if (match === null) throw new Error('the query holds a character outside the grammar');
    tokens.push(match[1] as string);
  }
  let at = 0;
  const accept = (...words: string[]): boolean => {
    if (!words.every((word, i) => tokens[at + i] === word)) return false;
    at += words.length;
    return true;
  };
  const expected = (what: string, form: RegExp): string => {
    const token = tokens[at];
    if (token === undefined || !form.test(token)) {
      throw new Error(`the query lacks ${what} at part ${at + 1}`);
    }
    at += 1;
    return token;
  };
  const listOf = <T>(item: () => T): T[] => {
    const items = [item()];
    while (accept(',')) items.push(item());
    return items;
  };
  const field = (): string => expected('a field', FIELD);
  const value = (): string => expected('a value', VALUE);
  const condition = (): Query['where'][number] => {
    const start = at;
    const name = field();
    const words = WORDS.find((candidate) => accept(...candidate));
    const operator = words?.join(' ') ?? expected('an operator', /^(?:=|!=|>|>=|<|<=)$/);
    let values: string[] = [];
    if (operator === 'BETWEEN') {
      values = [value()];
      expected('AND', /^AND$/);
      values.push(value());
    } else if (/^(?:IN|NOT IN|CONTAINS .*)$/.test(operator)) {
      expected('(', /^\($/);
      values = listOf(value);
      expected(')', /^\)$/);
    } else if (!operator.startsWith('IS ')) {
      values = [value()];
    }
    return { field: name, operator, values, text: tokens.slice(start, at).join(' ') };
  };

  expected('SELECT', /^SELECT$/);
  const select = listOf(field);
  expected('FROM', /^FROM$/);
  const query: Query = {
    select,
    from: expected('a resource', /^[a-z][a-z0-9_]*$/),
    where: [],
    orderBy: [],
    limit: null,
  };
  if (accept('WHERE')) {
    do query.where.push(condition());
    while (accept('AND'));
  }
  if (accept('ORDER', 'BY')) {
    query.orderBy = listOf(() => {
      const name = field();
      if (accept('DESC')) return `${name} DESC`;
      accept('ASC'); // Google's default
      return name;
    });
  }
  if (accept('LIMIT')) query.limit = expected('a whole number', /^\d+$/);
  if (at !== tokens.length) throw new Error(`the query does not end at part ${at + 1}`);
  return query;
}

// ---------- names ----------

/**
 * `path1` in Google's definition is `path1` in a query too, never `path_1`: only a letter may follow
 * `_`. The one name with a digit there is written out.
 */
const camel = (name: string): string =>
  name === 'google_analytics_4_settings'
    ? 'googleAnalytics4Settings'
    : name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

const isList = (definition: Definition, type: string, name: string): boolean =>
  Object.hasOwn(definition.lists, type) &&
  (definition.lists[type] as readonly string[]).includes(name);

/**
 * The member at the end of `path`, or undefined when Google does not take the path: a name is
 * missing, a list is on the way, or it ends at an object that has fields of its own (a list of
 * objects is taken as a whole).
 */
function memberAt(
  definition: Definition,
  type: string,
  path: readonly string[],
): Member | undefined {
  const [name = '', ...rest] = path;
  const members = definition.types[type] as Readonly<Record<string, Member>>;
  if (!Object.hasOwn(members, name)) return undefined;
  const member = members[name] as Member;
  const list = isList(definition, type, name);
  if (rest.length === 0) return typeof member === 'string' && !list ? undefined : member;
  return typeof member === 'string' && !list ? memberAt(definition, member, rest) : undefined;
}

/** Metrics, segments and what has a resource name can stand in a query; other types cannot. */
function queryable(resource: string): string | null {
  if (resource === 'metrics') return 'Metrics';
  if (resource === 'segments') return 'Segments';
  const name = camel(resource);
  const type = name.slice(0, 1).toUpperCase() + name.slice(1);
  if (!Object.hasOwn(ADS.types, type)) return null;
  return Object.hasOwn(ADS.types[type] as object, 'resourceName') ? type : null;
}

function unknownInQuery(text: string): string[] {
  const query = readQuery(text);
  const unknown: string[] = [];
  const memberOf = (field: string): Member | undefined => {
    const [resource = '', ...path] = field.split('.');
    const type = queryable(resource);
    const member =
      type === null || path.length === 0 ? undefined : memberAt(ADS, type, path.map(camel));
    if (member === undefined) unknown.push(field);
    return member;
  };
  if (['metrics', 'segments'].includes(query.from) || queryable(query.from) === null) {
    unknown.push(`FROM ${query.from}`);
  }
  for (const field of query.select) memberOf(field);
  for (const { field, values } of query.where) {
    const member = memberOf(field);
    if (!Array.isArray(member)) continue;
    for (const value of values) {
      const name = value.replace(/^['"]|['"]$/g, '');
      if (!member.includes(name)) unknown.push(`${field} ${name}`);
    }
  }
  for (const order of query.orderBy) memberOf(order.replace(/ DESC$/, ''));
  return unknown;
}

/** Every enum has these for reading; Google refuses them in a request. */
const NO_VALUE = /^(?:UNKNOWN|(?:\w+_)?UNSPECIFIED)$/;

function unknownInObject(
  definition: Definition,
  type: string,
  value: Record<string, unknown>,
  path: string,
): string[] {
  const members = definition.types[type] as Readonly<Record<string, Member>>;
  const unknown: string[] = [];
  for (const [name, inner] of Object.entries(value)) {
    const at = path === '' ? name : `${path}.${name}`;
    if (!Object.hasOwn(members, name)) {
      unknown.push(at);
      continue;
    }
    const member = members[name] as Member;
    const list = isList(definition, type, name);
    if (Array.isArray(inner) !== list) {
      unknown.push(`${at} (${list ? 'is a list' : 'is no list'})`);
      continue;
    }
    if (name === 'updateMask') {
      const target = members.update ?? members.create;
      for (const part of String(inner).split(',')) {
        const known = memberAt(definition, target as string, part.split('.')) !== undefined;
        if (!known) unknown.push(`${at} ${part}`);
      }
      continue;
    }
    for (const [i, item] of (list ? (inner as unknown[]) : [inner]).entries()) {
      const here = list ? `${at}[${i}]` : at;
      if (typeof member === 'string') {
        if (isObject(item)) unknown.push(...unknownInObject(definition, member, item, here));
        else unknown.push(`${here} (is an object)`);
      } else if (typeof item === 'object') {
        unknown.push(`${here} (is no object)`);
      } else if (member !== null) {
        const known = typeof item === 'string' && member.includes(item) && !NO_VALUE.test(item);
        if (!known) unknown.push(`${here} ${String(item)}`);
      }
    }
  }
  return unknown;
}

/**
 * Every name in the request that Google's definition lacks, with its place; empty when all are
 * known. A single value where Google has a list, or the other way round, counts too. An address
 * the package does not use, a body that is no JSON and a query outside the grammar throw.
 */
export function unknownNames(request: WireRequest): string[] {
  if (request.url === LIST_ADDRESS && request.method === 'GET') {
    if (request.body !== undefined) throw new Error('this address takes no body');
    return [];
  }
  const action = ADS_ADDRESS.exec(request.url)?.[1] ?? '';
  const ingest = request.url === INGEST_ADDRESS;
  if (request.method !== 'POST' || !(ingest || Object.hasOwn(ADS_BODIES, action))) {
    throw new Error('the request has an address or method this package does not use');
  }
  const body = jsonBody(request);
  if (!isObject(body)) throw new Error('the body is not an object');
  if (ingest) return unknownInObject(DATA_MANAGER, 'IngestEventsRequest', body, '');
  const unknown = unknownInObject(ADS, ADS_BODIES[action] as string, body, '');
  if (action === '/googleAds:search') {
    if (typeof body.query !== 'string') throw new Error('the search has no query');
    unknown.push(...unknownInQuery(body.query));
  }
  return unknown;
}
