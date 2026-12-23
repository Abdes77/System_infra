// Q41.1504: a speaker is not kinder than the platform. One function for any speaker and any folder of
// fixtures: `checkSpeaker` gives what is wrong as sentences, and nothing when all is right. The part
// for `say` comes with TADL2S04b; TADL2S05 puts TADR's `speaker-check.ts` in this file's place.
//
// What is heard is the fixture's own `input`, but for three lists. What must be heard instead is worked
// out here, from the input: never with the wire's code or the speaker's, never from the request.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import type { WireContext, WireRequest } from '@erp/ads-wire-linkedin';
import type { Speaker } from './speaker-types.ts';

type Members = Record<string, unknown>;
const isObject = (x: unknown): x is Members =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** `path` goes into objects by `.` and into every element of a list by `[]`. */
export interface Changed {
  path: string;
  rule: string;
  reason: string;
}
export interface Alike {
  path: string;
  /** Each group comes back as its first value. */
  groups: unknown[][];
  reason: string;
}
export interface Lists {
  /** Members the wire takes and never sends. */
  unheard: Readonly<Record<string, readonly string[]>>;
  /** Members that arrive changed, by a rule of `RULES`. */
  changed: Readonly<Record<string, readonly Changed[]>>;
  /** Values the wire writes alike. */
  alike: Readonly<Record<string, readonly Alike[]>>;
}
export interface Subject {
  speaker: Pick<Speaker, 'hear'>;
  /** Every name a fixture folder may have: the operations, `manager.<name>`, the extras. */
  operations: readonly string[];
  /** The folder with `context.json` and a folder for each operation. */
  fixtures: URL;
  lists: Lists;
  /** Pairs of operations with the same requests: heard under the second name. */
  sameRequest: Readonly<Record<string, string>>;
  /** Requests the platform refuses, each with what is wrong with it. */
  malformed: readonly { wrong: string; request: WireRequest }[];
}

// ---------- the fixtures ----------

export interface BuildFixture {
  operation: string;
  name: string;
  ctx: WireContext;
  input: Members;
  request: WireRequest;
}

/** Every `build*.json`. A JSON body becomes its text, `{ "$base64": … }` its bytes. */
export function buildFixtures(folder: URL): BuildFixture[] {
  const read = (path: string) => JSON.parse(readFileSync(new URL(path, folder), 'utf8'));
  const base: WireContext = read('context.json');
  const operations = readdirSync(folder).filter((name) => name !== 'context.json');
  return operations.sort().flatMap((operation) => {
    const files = readdirSync(new URL(`${operation}/`, folder)).sort();
    return files
      .filter((file) => file.startsWith('build') && file.endsWith('.json'))
      .map((file) => {
        const { ctx, input, request } = read(`${operation}/${file}`);
        const { body, ...rest } = request;
        const sent = isObject(body) && typeof body.$base64 === 'string';
        const bytes = sent ? new Uint8Array(Buffer.from(String(body.$base64), 'base64')) : null;
        return {
          operation,
          name: `${operation}/${file}`,
          ctx: { ...base, ...ctx },
          input,
          request: body === undefined ? rest : { ...rest, body: bytes ?? JSON.stringify(body) },
        };
      });
  });
}

// ---------- paths ----------

export interface Spot {
  /** The object or the list that holds the value under `key`. */
  owner: Members;
  key: string;
}

/** Every place the path names in the value; none where a member is missing. */
export function spotsOf(root: Members, path: string): Spot[] {
  let spots: Spot[] = [{ owner: { root }, key: 'root' }];
  for (const step of path.replaceAll('[]', '.*').split('.')) {
    spots = spots.flatMap(({ owner, key }) => {
      const x = owner[key];
      if (typeof x !== 'object' || x === null) return [];
      const keys = step !== '*' ? [step] : Array.isArray(x) ? Object.keys(x) : [];
      return keys
        .filter((name) => Object.hasOwn(x, name))
        .map((name) => ({ owner: x as Members, key: name }));
    });
  }
  return spots;
}
const valuesAt = (root: Members, path: string) =>
  spotsOf(root, path).map(({ owner, key }) => owner[key]);

// ---------- the rules of `changed` ----------

const DAY = 86_400_000;
const dayPlus = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

function emailHash(email: unknown): string | null {
  const address = String(email ?? '')
    .replace(/\s+/g, '')
    .toLowerCase();
  const [name, host, ...more] = address.split('@');
  return name && host && more.length === 0 ? sha256(address) : null;
}
function phoneHash(phone: unknown): string | null {
  return /^\+[1-9]\d{6,14}$/.test(String(phone ?? '')) ? sha256(String(phone).slice(1)) : null;
}

const WINDOW: Readonly<Record<string, number>> = { account: 31, campaign: 7, ad_group: 7, ad: 1 };
const SEARCHABLE = ['place', 'interest', 'industry', 'audience'];
const REFERENCE = /^[A-Za-z0-9._:-]{1,100}$/;

function linkedInTakes(result: Members, now: number): boolean {
  const at = Date.parse(String(result.at));
  const click = isObject(result.clickIds) ? result.clickIds.li_fat_id : undefined;
  const ids = [click, result.platformLeadId].filter((id) => id !== undefined && id !== null);
  const known =
    ids.length > 0 || emailHash(result.email) !== null || phoneHash(result.phone) !== null;
  return (
    result.kind !== 'lost' &&
    at <= now &&
    at >= now - 90 * DAY &&
    known &&
    ids.every((id) => REFERENCE.test(String(id)))
  );
}

interface RuleInput {
  /** The object the member stands in, as the fixture has it. */
  owner: Members;
  input: Members;
  ctx: WireContext;
}
const resultsOf = ({ input, ctx }: RuleInput) => {
  const results: unknown[] = Array.isArray(input.results) ? input.results : [];
  return results.filter((one) => isObject(one) && linkedInTakes(one, Date.parse(ctx.now)));
};
const hasWorth = ({ owner, ctx }: RuleInput) =>
  owner.valueMinor !== null && owner.currency === ctx.currency;

/** The closed list. Each gives what must be heard in place of the value. */
export const RULES: Readonly<Record<string, (value: unknown, at: RuleInput) => unknown>> = {
  searchedText: (text, { input }) =>
    SEARCHABLE.includes(String(input.kind)) ? String(text).trim() : '',
  firstDayOfWindow: (from, { input }) => input.cursor ?? from,
  lastDayOfWindow: (to, { input }) => {
    const last = dayPlus(
      String(input.cursor ?? input.from),
      (WINDOW[String(input.level)] ?? 0) - 1,
    );
    return last < String(to) ? last : to;
  },
  noCursor: () => null,
  ruleOfASentResult: (id, at) => (resultsOf(at).length > 0 ? id : null),
  resultsLinkedInTakes: (_, at) => resultsOf(at),
  emailHash,
  phoneHash,
  worthInAccountCurrency: (minor, at) => (hasWorth(at) ? minor : null),
  currencyOfWorth: (currency, at) => (hasWorth(at) ? currency : null),
};

/**
 * The input after the rules, and the entries that changed something. Entries of the same depth all see
 * the values of before, so their order in the file does not matter.
 */
function afterRules({ input, ctx }: BuildFixture, entries: readonly Changed[]) {
  const wanted = structuredClone(input);
  const used = new Set<Changed>();
  const depth = ({ path }: Changed) => path.split(/\.|\[\]/).filter(Boolean).length;
  for (const level of [...new Set(entries.map(depth))].sort((a, b) => a - b)) {
    const writes = entries
      .filter((entry) => depth(entry) === level)
      .flatMap((entry) =>
        spotsOf(wanted, entry.path).map(({ owner, key }) => {
          // A copy: a rule may give a part of the input, and the next level writes into it.
          const value = structuredClone(RULES[entry.rule]?.(owner[key], { owner, input, ctx }));
          if (!isDeepStrictEqual(value, owner[key])) used.add(entry);
          return () => {
            owner[key] = value;
          };
        }),
      );
    for (const write of writes) write();
  }
  return { wanted, used };
}

/** What the speaker must hear. */
function expectedOf(fixture: BuildFixture, { unheard, changed, alike }: Lists): Members {
  const { operation } = fixture;
  const { wanted } = afterRules(fixture, changed[operation] ?? []);
  for (const { path, groups } of alike[operation] ?? []) {
    for (const { owner, key } of spotsOf(wanted, path)) {
      const group = groups.find((values) =>
        values.some((one) => isDeepStrictEqual(one, owner[key])),
      );
      if (group) owner[key] = group[0];
    }
  }
  for (const path of unheard[operation] ?? []) {
    for (const { owner, key } of spotsOf(wanted, path)) delete owner[key];
  }
  return wanted;
}

// ---------- what stands in a request ----------

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Every text and number of a value with its place; names of members are texts too. */
function* leavesOf(x: unknown, place: string): Generator<[place: string, text: string]> {
  if (Array.isArray(x)) for (const [at, one] of x.entries()) yield* leavesOf(one, `${place}.${at}`);
  else if (isObject(x)) {
    for (const [name, one] of Object.entries(x)) {
      yield [`${place}.${name}#`, name];
      yield* leavesOf(one, `${place}.${name}`);
    }
  } else if (typeof x === 'string' || typeof x === 'number') yield [place, String(x)];
}

/** The parts of the address, the headers and the body, each decoded and with its place. */
function placesOf({ url, headers, body }: WireRequest): Map<string, string> {
  const [address = '', query = ''] = url.split('?', 2);
  const text = body instanceof Uint8Array ? Buffer.from(body).toString('latin1') : body;
  let json: unknown = text;
  try {
    json = JSON.parse(text ?? '');
  } catch {
    // The bytes of a picture stay one text.
  }
  const parts = new Map([
    ...address.split('/').map((part, at): [string, string] => [`path.${at}`, decoded(part)]),
    ...leavesOf(headers, 'header'),
    ...leavesOf(json, 'body'),
  ]);
  for (const part of query.split('&')) {
    parts.set(`query.${part.split('=', 1)[0]}`, decoded(part.slice(part.indexOf('=') + 1)));
  }
  return parts;
}

/**
 * The forms in which a platform writes a text: as it is, in capitals, whole minor units with a point, a
 * day as an instant or a record.
 */
function formsOf(text: string): string[] {
  if (/^\d{3,}$/.test(text)) {
    return [text, ...[2, 3].map((digits) => `${text.slice(0, -digits)}.${text.slice(-digits)}`)];
  }
  const at = /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(text) ? Date.parse(text) : Number.NaN;
  if (Number.isNaN(at)) return [text, text.toUpperCase()];
  const [year, month, day] = text.slice(0, 10).split('-').map(Number);
  return [text, `${at}`, `${at + DAY}`, `year:${year},month:${month},day:${day}`];
}
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether the text stands in the other as a whole, with no letter or digit beside it. */
function standsIn(text: string, form: string): boolean {
  return new RegExp(`(?<![A-Za-z0-9])${literal(form)}(?![A-Za-z0-9])`).test(text);
}

/** The places where a part of the value stands. A yes or no is no evidence. */
function placesWith(places: Map<string, string>, value: unknown): string[] {
  // The member names of a value are ours and say nothing.
  const texts = [...leavesOf(value, '')].filter(([at, text]) => !at.endsWith('#') && text !== '');
  const forms = texts.flatMap(([, text]) => formsOf(text));
  return [...places]
    .filter(([, text]) => forms.some((form) => standsIn(text, form)))
    .map(([at]) => at);
}

/**
 * The places where a member that is said to be unheard does stand in the request. A place does not count
 * when another fixture has another value of the member and the same text there: `country:US` of the
 * language of the names is sent for every country.
 */
function sentAnyway(
  fixture: BuildFixture,
  path: string,
  others: readonly BuildFixture[],
): string[] {
  const values = valuesAt(fixture.input, path);
  const places = placesOf(fixture.request);
  return placesWith(places, values).filter(
    (at) =>
      !others.some(
        (other) =>
          !isDeepStrictEqual(valuesAt(other.input, path), values) &&
          placesOf(other.request).get(at) === places.get(at),
      ),
  );
}

// ---------- the check ----------

function* listProblems({ lists, operations }: Subject, fixtures: readonly BuildFixture[]) {
  for (const [list, entries] of Object.entries(lists)) {
    for (const operation of Object.keys(entries)) {
      if (!operations.includes(operation)) yield `${list}: ${operation} is no operation`;
    }
  }
  const inputs = (operation: string) => fixtures.filter((one) => one.operation === operation);
  const nowhere = (operation: string, path: string) =>
    inputs(operation).every(({ input }) => spotsOf(input, path).length === 0);
  for (const [operation, paths] of Object.entries(lists.unheard)) {
    for (const path of paths) {
      if (nowhere(operation, path)) yield `unheard: no input of ${operation} has ${path}`;
      for (const fixture of inputs(operation)) {
        const sent = sentAnyway(fixture, path, inputs(operation));
        if (sent.length > 0)
          yield `unheard: ${path} is sent, ${fixture.name} at ${sent.join(', ')}`;
      }
    }
  }
  for (const [operation, entries] of Object.entries(lists.changed)) {
    for (const entry of entries) {
      const what = `changed: ${operation} ${entry.path}`;
      if (!entry.reason) yield `${what} has no reason`;
      if (!Object.hasOwn(RULES, entry.rule)) yield `${what} has the unknown rule ${entry.rule}`;
      else if (!inputs(operation).some((one) => afterRules(one, entries).used.has(entry))) {
        yield `${what} changes nothing in any fixture`;
      }
    }
  }
  for (const [operation, entries] of Object.entries(lists.alike)) {
    for (const { path, groups, reason } of entries) {
      const what = `alike: ${operation} ${path}`;
      if (!reason) yield `${what} has no reason`;
      if (nowhere(operation, path)) yield `${what} is in no input`;
      if (groups.length === 0 || groups.some((group) => group.length < 2)) {
        yield `${what} has a group of one`;
      }
    }
  }
}

function* heardProblems(subject: Subject, fixture: BuildFixture) {
  const { operation, name, ctx, input, request } = fixture;
  let heard: ReturnType<Speaker['hear']>;
  try {
    heard = subject.speaker.hear(request, { asPage: null });
  } catch (error) {
    yield `${name} is not heard: ${String(error)}`;
    return;
  }
  const wanted = expectedOf(fixture, subject.lists);
  const under = subject.sameRequest[operation] ?? operation;
  if (heard.operation !== under) yield `${name} is heard as ${heard.operation}, not as ${under}`;
  if (!isDeepStrictEqual(heard.input, wanted)) {
    yield `${name}: heard ${JSON.stringify(heard.input)}, asked ${JSON.stringify(wanted)}`;
  }
  // Whose account and whose objects: what the context gives stands in no input.
  const places = placesOf(request);
  const { accountId, managerId, objectIds } = heard;
  const own = [ctx.accountId, String(input.accountId)];
  if (accountId !== null && !own.includes(accountId)) yield `${name}: the account ${accountId}`;
  if (
    placesWith(places, ctx.accountId).length > 0 &&
    ![accountId, managerId].includes(ctx.accountId)
  ) {
    yield `${name}: the account is named and not heard`;
  }
  const page = ctx.identityId ?? '';
  if (placesWith(places, page).length > 0 && !objectIds.includes(page)) {
    yield `${name}: the Page is named and not heard`;
  }
  const given = new Map(leavesOf({ input, page }, ''));
  for (const id of objectIds) {
    if (placesWith(given, id).length === 0) yield `${name}: nobody gave the id ${id}`;
  }
}

function* hearProblems(subject: Subject): Generator<string> {
  const { operations, fixtures: folder, malformed, speaker } = subject;
  const fixtures = buildFixtures(folder);
  for (const operation of operations) {
    if (!fixtures.some((one) => one.operation === operation)) yield `${operation} has no fixture`;
  }
  for (const name of readdirSync(folder)) {
    if (existsSync(new URL(`${name}/`, folder)) && !operations.includes(name)) {
      yield `${name} is no operation`;
    }
  }
  yield* listProblems(subject, fixtures);
  for (const fixture of fixtures) yield* heardProblems(subject, fixture);
  for (const { wrong, request } of malformed) {
    try {
      yield `kinder than the platform: ${wrong} is heard as ${speaker.hear(request, { asPage: null }).operation}`;
    } catch {
      // Refused, as it must be.
    }
  }
}

/** What is wrong with the speaker or the lists, one sentence each. */
export function checkSpeaker(subject: Subject): string[] {
  return [...hearProblems(subject)];
}
