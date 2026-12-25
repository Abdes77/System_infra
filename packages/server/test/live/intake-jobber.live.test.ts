// The live check of the connector `jobber` (autobuild/SPEC.md Q40.242): every document of the
// connector, sent to a real account through the gate with the connector's own operations, and what
// reading alone can settle of "Not confirmed" (autobuild/archive/TIMPVJ/reports/TIMPVJS01.md). It sends queries
// only. It prints counts, statuses, our own codes and words, and the names of the vendor's types and
// members (they are nobody's data): never a cell, a name, an id, a cursor or the token.
//
// IT MUST NOT BE RUN BEFORE JOBBER'S TERMS ARE ANSWERED (docs/HUMAN_TODO.md): Jobber is reported to
// bar companies that offer such software unless it agrees in writing, so no account is made and no
// token is asked for until the owner has the answer.
//
// Run with `INTAKE_JOBBER_ACCESS_TOKEN=... pnpm test:live intake-jobber`, the access token of a test
// account made by hand (it lasts about an hour); skipped without it. It needs no database.
import { writeSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import {
  type EgressPolicy,
  type EgressRequest,
  type EgressResponse,
  egressFromEnv,
} from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { getConnector, policyFor } from '../../src/connectors/index.ts';
import { getIntakeSource } from '../../src/intake/sources/index.ts';
import { costOf } from '../intake/sources/fakes/jobber-schema.ts';

const token = process.env.INTAKE_JOBBER_ACCESS_TOKEN;
if (!token) {
  writeSync(2, 'live intake-jobber: skipped, INTAKE_JOBBER_ACCESS_TOKEN is not set\n');
}

type Send = (request: EgressRequest, policy: EgressPolicy) => Promise<EgressResponse>;

const say = (line: string) => writeSync(2, `live intake-jobber: ${line}\n`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The page size of the source, and what the two dear documents are asked with. */
const PAGE = 50;
const HOST = 'api.getjobber.com';
const LARGEST = 100;
/** At 50 parents with 20 lines each the document costs more than Jobber's pool by our reading. */
const QUOTE_PARENTS = 20;
/** A bound for the pages read to find one row again. */
const MOST_PAGES = 100;
const LIMIT_BYTES = 4_194_304;
const OLD_TIME = '2000-01-01T00:00:00Z';
const LISTS = [
  'clients',
  'properties',
  'requests',
  'quotes',
  'jobs',
  'visits',
  'invoices',
  'users_activated',
  'users_deactivated',
  'quote_lines',
  'client_notes',
];
const SINCE_LISTS = ['clients', 'requests', 'quotes', 'invoices'];
const OBJECTS = ['clients', 'properties', 'quotes', 'jobs', 'invoices', 'team'];
const KINDS = ['TEXT', 'NUMERIC', 'TRUE_FALSE', 'AREA', 'DROPDOWN', 'LINK'];
const NOTE_COUNT = 'notes(first: 1) { totalCount }';
const LINE_COUNT = 'lineItems(first: 1) { totalCount }';
/** The form of a time the connector takes; another one would end the check with an error. */
const UTC_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,9})?(Z|\+00:00)$/;
const CUSTOM_VALUES = 'custom values';
const GRAPHQL_NAME = /^[_A-Za-z][_0-9A-Za-z]{0,99}$/;

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const at = (value: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((here, name) => (isObject(here) ? here[name] : undefined), value);
const numberAt = (value: unknown, ...path: string[]): number | undefined => {
  const found = at(value, ...path);
  return typeof found === 'number' && Number.isFinite(found) ? found : undefined;
};

interface Asked {
  status: number | null;
  /** The body as JSON; `null` when there is none or it is no JSON. */
  body: Json;
  /** What the connector's `read` made of it. */
  out: Record<string, Json>;
  /** Our own code of what went wrong. */
  code: string | null;
  /** Bytes of the answer. */
  bytes: number | null;
}

function connector() {
  const found = getConnector('jobber');
  if (found === undefined) throw new Error('the connector jobber is not registered');
  return found;
}
const operationOf = (key: string) => {
  const found = connector().operations.find((o) => o.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};
const view = { host: HOST, settings: {} };
/** The words of a document the connector's operation would send, with its variables. */
const textOf = (operation: string, input: JsonObject): { query: string; variables: JsonObject } =>
  JSON.parse(operationOf(operation).build(view, input).body as string);

/** How many scopes the payload of the token holds, and how many of them write; `null`: none found. */
function scopesOf(value: string): { all: number; writing: number } | null {
  try {
    const parts = value.split('.');
    if (parts.length !== 3) return null;
    const payload: unknown = JSON.parse(Buffer.from(parts[1] ?? '', 'base64url').toString('utf8'));
    const given = at(payload, 'scope') ?? at(payload, 'scopes') ?? at(payload, 'scp');
    const scopes =
      typeof given === 'string'
        ? given.split(/[\s,]+/).filter(Boolean)
        : Array.isArray(given)
          ? given.filter((one) => typeof one === 'string')
          : [];
    if (scopes.length === 0) return null;
    const writing = scopes.filter((s) => /write|create|update|delete|manage|edit/i.test(s)).length;
    return { all: scopes.length, writing };
  } catch {
    return null;
  }
}

/** What a cursor decodes to: a plain number, a list of values, or something else. Never printed. */
function formOf(cursor: string): 'a place' | 'a value' | 'neither' {
  for (const text of [cursor, Buffer.from(cursor, 'base64').toString('utf8')]) {
    if (/^\d+$/.test(text)) return 'a place';
    try {
      const value: unknown = JSON.parse(text);
      if (typeof value === 'number') return 'a place';
      if (value !== null && typeof value === 'object') return 'a value';
    } catch {
      // Not JSON: the next form.
    }
  }
  return 'neither';
}

function orderOf(values: (number | undefined)[]): string {
  const known = values.filter((v): v is number => v !== undefined);
  if (known.length < 2) return 'none';
  const up = known.every((v, i) => i === 0 || v >= (known[i - 1] as number));
  const down = known.every((v, i) => i === 0 || v <= (known[i - 1] as number));
  return up && down ? 'all equal' : up ? 'ascending' : down ? 'descending' : 'mixed';
}

const timeOf = (row: JsonObject, name: string): number | undefined => {
  const value = row[name];
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isNaN(time) ? undefined : time;
};
/** The number at the end of an id, when the id decodes to one; used only for the order. */
const numberOfId = (row: JsonObject): number | undefined => {
  const text = typeof row.id === 'string' ? Buffer.from(row.id, 'base64').toString('utf8') : '';
  const found = /\/(\d+)$/.exec(text)?.[1];
  return found === undefined ? undefined : Number(found);
};

/** The named type behind the wrappers of a type of the introspection. */
function namedOf(type: unknown): string | null {
  let here = type;
  while (isObject(here) && typeof here.name !== 'string') here = here.ofType ?? null;
  const name = at(here, 'name');
  return typeof name === 'string' && GRAPHQL_NAME.test(name) ? name : null;
}

const TYPE_REF = 'type { name ofType { name ofType { name ofType { name } } } }';
const introspection = (name: string) =>
  `query { __type(name: "${name}") { name kind fields(includeDeprecated: true) { name ${TYPE_REF} ` +
  `args { name ${TYPE_REF} } } inputFields { name ${TYPE_REF} } ` +
  'enumValues(includeDeprecated: true) { name } possibleTypes { name } } }';

interface Member {
  name: string;
  type: string | null;
  args: Map<string, string | null>;
}
interface TypeFacts {
  members: Map<string, Member>;
  values: string[];
  possible: string[];
}

const named = (list: unknown): JsonObject[] =>
  Array.isArray(list)
    ? list
        .filter(isObject)
        .filter((one) => typeof one.name === 'string' && GRAPHQL_NAME.test(one.name))
    : [];

async function readJobber(send: Send, accessToken: string): Promise<void> {
  const source = getIntakeSource('jobber');
  if (source === undefined) throw new Error('the source jobber is not registered');
  const failures: string[] = [];
  let waitMs = 0;
  const versions = new Set<string>();
  let warned = false;

  const scopes = scopesOf(accessToken);
  if (scopes === null) say('scopes: none found in the token');
  else {
    say(`scopes: ${scopes.all} granted, ${scopes.writing} that write`);
    if (scopes.writing > 0) failures.push('the app may write: tick read only');
  }

  /** Sends one query with the connector's headers and address, at its pace. */
  async function ask(
    operation: string,
    input: JsonObject,
    body: { query: string; variables: JsonObject },
    /** A query of this file, which no `read` of the connector knows. */
    own = false,
  ): Promise<Asked> {
    const op = operationOf(operation);
    const { policy, ...request } = op.build(view, input);
    for (let tries = 1; ; tries += 1) {
      await sleep(Math.max(source?.pace.minIntervalMs ?? 0, waitMs));
      waitMs = 0;
      let res: EgressResponse;
      try {
        res = await send(
          { ...request, body: JSON.stringify(body), secrets: { oauthAccessToken: accessToken } },
          { ...policyFor(connector(), {}), ...policy },
        );
      } catch (error) {
        const code = at(error, 'code');
        return {
          status: null,
          body: null,
          out: {},
          code: typeof code === 'string' ? code : 'no answer',
          bytes: null,
        };
      }
      let parsed: Json = null;
      try {
        parsed = JSON.parse(new TextDecoder().decode(res.body));
      } catch {
        // `read` says `bad_answer`; the text is not kept.
      }
      const out = op.read(res);
      const version = at(parsed, 'extensions', 'versioning', 'version');
      if (typeof version === 'string') {
        versions.add(/^\d{4}-\d\d-\d\d$/.test(version) ? version : 'of another form');
      }
      const warning = at(parsed, 'extensions', 'versioning', 'warning');
      if (typeof warning === 'string' && warning !== '') warned = true;
      const requested = numberAt(parsed, 'extensions', 'cost', 'requestedQueryCost');
      const left = numberAt(parsed, 'extensions', 'cost', 'throttleStatus', 'currentlyAvailable');
      const rate = numberAt(parsed, 'extensions', 'cost', 'throttleStatus', 'restoreRate');
      const refill =
        requested !== undefined && left !== undefined && rate
          ? Math.max(0, Math.ceil(((requested - left) * 1_000) / rate))
          : 0;
      waitMs = typeof out.waitMs === 'number' ? out.waitMs : refill;
      const code = typeof out.error === 'string' ? out.error : null;
      if (code === 'rate_limited' && tries < 3) {
        waitMs = Math.max(refill, 1_000);
        continue;
      }
      // An answer that holds errors and was read by `current_account` or the like has no `error`.
      const errors = at(parsed, 'errors');
      const odd = res.status !== 200 || (Array.isArray(errors) && errors.length > 0);
      // `read` cannot make sense of the data of an own query; only its errors count.
      const failed = own ? (odd ? (code ?? 'refused') : null) : (code ?? (odd ? 'refused' : null));
      return { status: res.status, body: parsed, out, code: failed, bytes: res.body.length };
    }
  }

  /** Sends a document of the connector and says what it cost and weighed. */
  async function document(
    label: string,
    operation: string,
    input: JsonObject,
    text = textOf(operation, input),
  ): Promise<Asked> {
    const got = await ask(operation, input, text);
    const cost = (name: string) => numberAt(got.body, 'extensions', 'cost', name) ?? 'unsaid';
    const rows = Array.isArray(got.out.rows) ? `, rows ${got.out.rows.length}` : '';
    say(
      `${label}: status ${got.status ?? 'none'}, ${got.code ?? 'ok'}${rows}, cost ours ` +
        `${costOf(text.query, text.variables)} requested ${cost('requestedQueryCost')} actual ` +
        `${cost('actualQueryCost')}, ${got.bytes ?? 'unknown'} bytes of ${LIMIT_BYTES}`,
    );
    return got;
  }

  /** A page of a list, and once more without the counts when the app may not read one of them. */
  async function page(label: string, input: JsonObject): Promise<Asked> {
    const text = textOf('import_page', input);
    const got = await document(label, 'import_page', input, text);
    if (got.code === null) return got;
    failures.push(`${label}: ${got.code}`);
    const notes = text.query.includes(NOTE_COUNT);
    const lines = text.query.includes(LINE_COUNT);
    if (got.code !== 'not_allowed' || !(notes || lines)) return got;
    // The errors are looked at for two type names and go nowhere.
    const errors = JSON.stringify(at(got.body, 'errors') ?? null);
    const hidden = [
      /\bNote\b|"notes"/.test(errors) ? 'notes' : null,
      /LineItem|"lineItems"/.test(errors) ? 'line items' : null,
    ].filter((one) => one !== null);
    const query = text.query.replace(` ${NOTE_COUNT}`, '').replace(` ${LINE_COUNT}`, '');
    const again = await document(`${label} without the counts`, 'import_page', input, {
      query,
      variables: text.variables,
    });
    // A document that asks one count only leaves no doubt.
    const only = notes && lines ? 'not told which of the two' : notes ? 'notes' : 'line items';
    const which = hidden.length > 0 ? hidden.join(' and ') : only;
    say(`${label}: hidden: ${again.code === null ? which : `not the counts (${which})`}`);
    return again;
  }

  const account = await document('account', 'import_account', {});
  if (account.code !== null) {
    // Without an account the token is no good, and nothing else is tried.
    failures.push(`account: ${account.code}`);
    expect(failures).toEqual([]);
  }

  // ---------- one page of every document ----------

  const rowsOfList = new Map<string, JsonObject[]>();
  const totals = new Map<string, number>();
  let cursor: string | null = null;
  for (const list of LISTS) {
    const first = list === 'quote_lines' ? QUOTE_PARENTS : PAGE;
    const got = await page(`page of ${list} (first ${first})`, { list, first });
    const rows = Array.isArray(got.out.rows) ? (got.out.rows as JsonObject[]) : [];
    rowsOfList.set(list, rows);
    if (typeof got.out.total === 'number') totals.set(list, got.out.total);
    if (list === 'clients' && typeof got.out.next === 'string') cursor = got.out.next;
    if (got.code === null) {
      say(
        `order of ${list}: by updatedAt ${orderOf(rows.map((r) => timeOf(r, 'updatedAt')))}, by ` +
          `createdAt ${orderOf(rows.map((r) => timeOf(r, 'createdAt')))}, by the number in the ` +
          `id ${orderOf(rows.map(numberOfId))}`,
      );
    }
  }
  for (const list of SINCE_LISTS) {
    await page(`page of ${list} since a time`, { list, first: PAGE, updated_since: OLD_TIME });
  }
  const newest = await page('page of jobs, newest first', {
    list: 'jobs',
    first: PAGE,
    newest_first: true,
  });
  if (newest.code === null) {
    const jobs = (newest.out.rows as JsonObject[]).map((r) => timeOf(r, 'updatedAt'));
    const order = orderOf(jobs);
    const kept = order === 'descending' || order === 'all equal';
    say(`jobs newest first: in that order ${order === 'none' ? 'not told' : kept ? 'yes' : 'no'}`);
  }
  await page(`page of clients (first ${LARGEST})`, { list: 'clients', first: LARGEST });
  for (const list of ['quote_lines', 'client_notes']) {
    await page(`page of bare parents of ${list}`, { list, first: PAGE, ids_only: true });
    const parent = rowsOfList.get(list)?.[0]?.id;
    if (typeof parent !== 'string') {
      say(`rest of ${list}: not asked, no parent`);
      continue;
    }
    const input = { list, id: parent, first: PAGE };
    try {
      textOf('import_rest', input);
    } catch {
      // The connector takes no id of this form (F29); the rest of the check goes on.
      failures.push(`rest of ${list}: the id has a form the connector refuses`);
      say(`rest of ${list}: not asked, the id has a form the connector refuses`);
      continue;
    }
    const rest = await document(`rest of ${list}`, 'import_rest', input);
    if (rest.code !== null) failures.push(`rest of ${list}: ${rest.code}`);
  }
  for (const object of OBJECTS) {
    for (const kind of KINDS) {
      const label = `definitions of ${object} ${kind}`;
      const got = await document(label, 'import_fields', { object, kind });
      if (got.code !== null) failures.push(`${label}: ${got.code}`);
    }
  }

  const visits = rowsOfList.get('visits') ?? [];
  const nobody = visits.filter((v) => {
    const nodes = at(v, 'assignedUsers', 'nodes');
    return !Array.isArray(nodes) || nodes.length === 0;
  }).length;
  const users = totals.get('users_activated') ?? 0;
  say(
    `visits: ${visits.length}, naming nobody ${nobody}; activated users ${users}; no visit names ` +
      `anybody while users answers: ${visits.length > 0 && nobody === visits.length && users > 0 ? 'yes' : 'no'}`,
  );

  // ---------- the introspection (it stands in this file only) ----------

  const known = new Map<string, TypeFacts | null>();
  let refusedIntrospection = false;
  async function typeOf(name: string | null | undefined): Promise<TypeFacts | null> {
    if (!name || refusedIntrospection) return null;
    const seen = known.get(name);
    if (seen !== undefined) return seen;
    const got = await ask(
      'import_account',
      {},
      { query: introspection(name), variables: {} },
      true,
    );
    const found = at(got.body, 'data', '__type');
    let facts: TypeFacts | null = null;
    if (got.status === 200 && isObject(found)) {
      const list = named(found.fields ?? found.inputFields);
      facts = {
        members: new Map(
          list.map((one) => [
            one.name as string,
            {
              name: one.name as string,
              type: namedOf(one.type),
              args: new Map(named(one.args).map((a) => [a.name as string, namedOf(a.type)])),
            },
          ]),
        ),
        values: named(found.enumValues).map((one) => one.name as string),
        possible: named(found.possibleTypes).map((one) => one.name as string),
      };
    } else if (name === 'Query') {
      refusedIntrospection = true;
      say(`introspection: status ${got.status ?? 'none'}, ${got.code ?? 'refused'}`);
    }
    known.set(name, facts);
    return facts;
  }

  const query = await typeOf('Query');
  /** The type of the rows of a root list, by its `nodes`. */
  async function rowType(connection: string | null | undefined): Promise<string | null> {
    return (await typeOf(connection))?.members.get('nodes')?.type ?? null;
  }
  const words = (facts: TypeFacts, test: RegExp): string =>
    [...facts.members.values()]
      .filter((m) => test.test(m.name))
      .map((m) => `${m.name}: ${m.type ?? 'unnamed'}`)
      .join(', ') || 'none';

  /** Says what stands behind members that hold more than a plain value. */
  async function behindMembers(what: string, members: Iterable<Member>): Promise<void> {
    for (const member of members) {
      const facts = await typeOf(member.type);
      if (facts === null || facts.members.size + facts.possible.length === 0) continue;
      await behind(`${what} ${member.name}`, member.type);
    }
  }

  /** Says the members of a type; for a union or a list, of what stands behind it too. */
  async function behind(what: string, typeName: string | null | undefined): Promise<void> {
    const facts = await typeOf(typeName);
    if (facts === null) {
      say(`${what}: not told`);
      return;
    }
    const union = facts.possible.length > 0 ? `a union of ${facts.possible.join(', ')}` : null;
    say(`${what}: ${typeName}: ${union ?? words(facts, /./)}`);
    for (const one of facts.possible) {
      const inner = await typeOf(one);
      say(`${what}: ${one}: ${inner === null ? 'not told' : words(inner, /./)}`);
    }
    if (what === CUSTOM_VALUES) {
      // The value of a link may be a type of its own (F30).
      for (const one of facts.possible) {
        const values = [...((await typeOf(one))?.members.values() ?? [])];
        await behindMembers(
          `${what} ${one}`,
          values.filter((m) => /^value/i.test(m.name)),
        );
      }
    }
    const nodes = facts.members.get('nodes')?.type;
    if (nodes) await behind(`${what} rows`, nodes);
  }

  if (query !== null) {
    const rowsType = new Map<string, string | null>();
    for (const root of [
      'clients',
      'properties',
      'requests',
      'quotes',
      'jobs',
      'visits',
      'invoices',
      'users',
    ]) {
      rowsType.set(root, await rowType(query.members.get(root)?.type));
    }
    const custom = (await typeOf(rowsType.get('clients')))?.members.get('customFields')?.type;
    await behind(CUSTOM_VALUES, custom);
    for (const [root, test, what] of [
      ['users', /custom/i, 'custom values of a user'],
      ['quotes', /salesperson/i, 'salesperson of a quote'],
      ['clients', /^notes$/, 'notes of a client'],
      ['jobs', /form/i, 'form answers of a job'],
      ['visits', /form/i, 'form answers of a visit'],
      ['requests', /form/i, 'form answers of a request'],
      ['properties', /contact/i, 'contacts of a property'],
      ['invoices', /payment/i, 'payments of an invoice'],
    ] as const) {
      const typeName = rowsType.get(root);
      const facts = await typeOf(typeName);
      say(`${what}: ${facts === null ? 'not told' : words(facts, test)}`);
      const found = [...(facts?.members.values() ?? [])].filter((m) => test.test(m.name));
      // What stands behind the custom values is told above.
      await behindMembers(
        what,
        found.filter((m) => m.type !== custom),
      );
    }
    const quote = await typeOf(rowsType.get('quotes'));
    const line = await typeOf(await rowType(quote?.members.get('lineItems')?.type));
    say(`sortOrder of a quote line: ${line === null ? 'not told' : words(line, /sort/i)}`);
  }

  // ---------- whether rows can be missing ----------

  async function count(label: string, list: string, filter: string): Promise<number | null> {
    const args = filter === '' ? 'first: 1' : `first: 1, filter: { ${filter} }`;
    const text = { query: `query { ${list}(${args}) { totalCount } }`, variables: {} };
    const got = await ask('import_account', {}, text, true);
    const total = numberAt(got.body, 'data', list, 'totalCount');
    const good = got.code === null && total !== undefined;
    say(`count of ${label}: ${good ? total : 'refused'}`);
    return good ? total : null;
  }
  const sum = (a: number | null, b: number | null) =>
    a === null || b === null ? 'not told' : a + b;

  const clients = await count('clients without a filter', 'clients', '');
  for (const member of ['isArchived', 'isLead']) {
    const yes = await count(`clients with ${member} true`, 'clients', `${member}: true`);
    const no = await count(`clients with ${member} false`, 'clients', `${member}: false`);
    say(
      `clients by ${member}: without a filter ${clients ?? 'not told'}, both states ${sum(yes, no)}`,
    );
  }
  for (const list of ['requests', 'quotes', 'jobs']) {
    const all = await count(`${list} without a filter`, list, '');
    // The member of the filter and its value `archived`, as the introspection names them.
    const filterType = query?.members.get(list)?.args.get('filter');
    let asked = false;
    for (const member of (await typeOf(filterType))?.members.values() ?? []) {
      if (!/status/i.test(member.name)) continue;
      const value = (await typeOf(member.type))?.values.find((v) => /^archived$/i.test(v));
      if (value === undefined) continue;
      asked = true;
      const archived = await count(`${list} archived`, list, `${member.name}: ${value}`);
      say(`${list}: without a filter ${all ?? 'not told'}, archived ${archived ?? 'refused'}`);
    }
    if (!asked) say(`count of ${list} archived: not asked, no member of the filter is told`);
  }
  const everyUser = await count('users without a filter', 'users', '');
  say(
    `users: without a filter ${everyUser ?? 'not told'}, both states ` +
      `${sum(totals.get('users_activated') ?? null, totals.get('users_deactivated') ?? null)}`,
  );

  // ---------- the cursor and the time filter ----------

  if (cursor === null) say('cursor: the list of clients has one page, not asked');
  else {
    say(`cursor: ${formOf(cursor)}`);
    await page('page of clients after the cursor', { list: 'clients', first: PAGE, cursor });
    const i = Math.floor(cursor.replace(/=+$/, '').length / 2);
    const changed = `${cursor.slice(0, i)}${cursor[i] === 'A' ? 'B' : 'A'}${cursor.slice(i + 1)}`;
    const got = await document('used cursor changed by one character', 'import_page', {
      list: 'clients',
      first: PAGE,
      cursor: changed,
    });
    say(`used cursor changed by one character: ${got.code ?? 'rows come'}`);
  }

  const timed = (rowsOfList.get('clients') ?? []).find(
    (r) => typeof r.updatedAt === 'string' && UTC_TIME.test(r.updatedAt),
  );
  if (timed === undefined) say('filter at the time of a row: not asked, no row with a time in UTC');
  else {
    let next: string | undefined;
    let found = false;
    let pages = 0;
    let code: string | null = null;
    do {
      const input = {
        list: 'clients',
        first: PAGE,
        updated_since: timed.updatedAt as string,
        ...(next !== undefined && { cursor: next }),
      };
      const got: Asked = await ask('import_page', input, textOf('import_page', input));
      code = got.code;
      if (code !== null) break;
      found = (got.out.rows as JsonObject[]).some((r) => r.id === timed.id);
      next = typeof got.out.next === 'string' ? got.out.next : undefined;
      pages += 1;
    } while (!found && next !== undefined && pages < MOST_PAGES);
    const whether = found ? 'comes' : next === undefined ? 'does not come' : 'was not reached';
    say(`filter at the time of a row: ${code === null ? `that row ${whether}` : code}`);
  }

  say(`version: ${[...versions].join(', ') || 'none named'}, warns ${warned ? 'yes' : 'no'}`);
  say(`failures: ${failures.length}`);
  expect(failures).toEqual([]);
}

describe.skipIf(!token)('live intake-jobber', () => {
  it('reads a page of every document and settles what reading can', async () => {
    const egress = egressFromEnv(process.env);
    await readJobber((request, policy) => egress.request(request, policy), token as string);
  }, 900_000);
});
