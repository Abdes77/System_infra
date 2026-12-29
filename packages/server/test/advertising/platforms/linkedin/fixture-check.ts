// Q41.1504: a speaker is not kinder than the platform. One function for any speaker and any folder of
// fixtures: `checkSpeaker` gives what is wrong as sentences, and nothing when all is right. TADL2S05
// puts TADR's `speaker-check.ts` in this file's place.
//
// What is heard is the fixture's own `input`, but for three lists. What must be heard instead is worked
// out here, from the input: never with the wire's code or the speaker's, never from the request.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import type { WireContext, WireOperation, WireRequest, WireResponse } from '@erp/ads-wire-linkedin';
import type { Json } from '@erp/db';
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
  /** Left out, only the part that hears is checked. */
  answers?: Answers;
}

export type AnyOperation = WireOperation<unknown, unknown>;
/** One value the platform gives, and the request it is given for. */
export interface Given {
  name: string;
  operation: string;
  ctx: WireContext;
  input: Members;
  value: unknown;
  /** What the wire must read, where that is not the value itself. */
  reads?: unknown;
  /** The name `say` is asked under, of a pair in `sameRequest`. Absent: the one that was heard. */
  under?: string;
}
export interface Answers {
  say: Speaker['say'];
  /** The real wire: every operation by its name. */
  wire: ReadonlyMap<string, AnyOperation>;
  given: readonly Given[];
  errors: readonly { operation: string; code: string }[];
  /** Members of a value that no answer carries: paths, held to the rules of `unheard`. */
  lost: Readonly<Record<string, readonly string[]>>;
}

// ---------- the fixtures ----------

export interface BuildFixture {
  operation: string;
  name: string;
  ctx: WireContext;
  input: Members;
  request: WireRequest;
}

/** Every file of a kind, by operation and name. */
function filesOf(folder: URL, kind: 'build' | 'answer' | 'error') {
  const operations = readdirSync(folder).filter((name) => name !== 'context.json');
  return operations.sort().flatMap((operation) => {
    const files = readdirSync(new URL(`${operation}/`, folder)).sort();
    return files
      .filter((file) => file.startsWith(kind) && file.endsWith('.json'))
      .map((file) => {
        const name = `${operation}/${file}`;
        return { operation, name, json: JSON.parse(readFileSync(new URL(name, folder), 'utf8')) };
      });
  });
}

/** `{ "$base64": … }` as its bytes, null for anything else. */
const bytesOf = (x: unknown) =>
  isObject(x) && typeof x.$base64 === 'string'
    ? new Uint8Array(Buffer.from(x.$base64, 'base64'))
    : null;

/** Every `build*.json`. A JSON body becomes its text, `{ "$base64": … }` its bytes. */
export function buildFixtures(folder: URL): BuildFixture[] {
  const base: WireContext = JSON.parse(readFileSync(new URL('context.json', folder), 'utf8'));
  return filesOf(folder, 'build').map(({ operation, name, json: { ctx, input, request } }) => {
    const { body, ...rest } = request;
    const sent = bytesOf(body) ?? JSON.stringify(body);
    return {
      operation,
      name,
      ctx: { ...base, ...ctx },
      input,
      request: body === undefined ? rest : { ...rest, body: sent },
    };
  });
}

export interface AnswerFixture {
  operation: string;
  name: string;
  /** `kind` of the input: the answers for a group, a LinkedIn campaign and an ad differ. */
  of: unknown;
  status: number;
  headers: Readonly<Record<string, string>>;
  body: Uint8Array;
}

/** Every `answer*.json` or `error*.json`. */
export function answerFixtures(folder: URL, kind: 'answer' | 'error'): AnswerFixture[] {
  return filesOf(folder, kind).map(({ operation, name, json: { input, response } }) => {
    const { status, headers, body, bodyText } = response;
    const text = bodyText ?? (body === undefined ? '' : JSON.stringify(body));
    return { operation, name, of: input.kind, status, headers, body: Buffer.from(text) };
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

/** The JSON of a text, or the text where it is none. */
function jsonOr(text: string): unknown {
  try {
    return JSON.parse(text);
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
  // The bytes of a picture stay one text.
  const text = body instanceof Uint8Array ? Buffer.from(body).toString('latin1') : body;
  const parts = new Map([
    ...address.split('/').map((part, at): [string, string] => [`path.${at}`, decoded(part)]),
    ...leavesOf(headers, 'header'),
    ...leavesOf(jsonOr(text ?? ''), 'body'),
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

// ---------- the form of an answer ----------

/** What stands at each path: the types, and the names of each object there. */
interface Form {
  types: Map<string, Set<string>>;
  names: Map<string, Set<string>[]>;
}

function typeOf(x: unknown): string {
  if (x === null) return 'null';
  if (Array.isArray(x)) return 'list';
  if (typeof x !== 'string') return typeof x;
  // An id with its URN, a bare one and an amount are other forms than a text for people.
  return /^urn:[a-z]+:[A-Za-z]+/.exec(x)?.[0] ?? (/^\d+(\.\d+)?$/.test(x) ? 'digits' : 'text');
}
/** A name of digits is an id: LinkedIn keeps the entries of a batch by their ids. */
const isId = (name: string) => /^\d+$/.test(name);

function look(x: unknown, path: string, form: Form): Form {
  form.types.set(path, (form.types.get(path) ?? new Set()).add(typeOf(x)));
  if (Array.isArray(x)) for (const one of x) look(one, `${path}[]`, form);
  else if (isObject(x)) {
    const names = new Set(Object.keys(x).filter((name) => !isId(name)));
    form.names.set(path, [...(form.names.get(path) ?? []), names]);
    for (const [name, one] of Object.entries(x)) {
      look(one, `${path}.${isId(name) ? '<id>' : name}`, form);
    }
  }
  return form;
}

type Answer = Pick<WireResponse, 'status' | 'headers' | 'body'>;
function formOf(answers: readonly Answer[]): Form {
  const form: Form = { types: new Map(), names: new Map() };
  for (const { headers, body } of answers) {
    look(headers, 'headers', form);
    look(jsonOr(Buffer.from(body).toString('utf8')), 'body', form);
  }
  return form;
}

/**
 * What the answer has that none of the recorded ones has, and what it lacks that all of them have. The
 * same status is asked for; every 5xx counts as one.
 */
export function formProblems(answer: Answer, recorded: readonly Answer[]): string[] {
  const group = ({ status }: Answer) => (status >= 500 ? 500 : status);
  const like = recorded.filter((one) => group(one) === group(answer));
  if (like.length === 0) return [`the status ${answer.status} is in no fixture`];
  const [known, own] = [formOf(like), formOf([answer])];
  const problems = [...own.types].flatMap(([path, types]) =>
    [...types]
      .filter((type) => !known.types.get(path)?.has(type))
      .map((type) => `${path} is ${type}, not ${[...(known.types.get(path) ?? ['there'])]}`),
  );
  for (const [path, objects] of own.names) {
    const [first = new Set<string>(), ...others] = known.names.get(path) ?? [];
    const always = [...first].filter((name) => others.every((names) => names.has(name)));
    for (const names of objects) {
      for (const name of always) if (!names.has(name)) problems.push(`${path} lacks ${name}`);
    }
  }
  return [...new Set(problems)];
}

// ---------- what is said ----------

/** A request of the wire heard, answered and read back. */
interface Exchange {
  given: Given;
  problems: string[];
  /** Absent when it did not come so far. */
  answer?: WireResponse;
  /** What the wire read, and what it must read; both with the lost members. */
  read?: Members;
  wanted?: Members;
}

const without = (value: unknown, paths: readonly string[]): unknown => {
  const root = { value: structuredClone(value) };
  for (const path of paths) {
    for (const { owner, key } of spotsOf(root, `value.${path}`)) delete owner[key];
  }
  return root.value;
};

function exchange(
  subject: Subject,
  answers: Answers,
  recorded: readonly AnswerFixture[],
  given: Given,
): Exchange {
  const { operation, ctx, input, value } = given;
  const name = `${operation}, ${given.name}`;
  const failed = (...problems: string[]): Exchange => ({ given, problems });
  const wire = answers.wire.get(operation);
  if (!wire) return failed(`${operation} is no operation of the wire`);
  let request: WireRequest;
  try {
    const bytes = bytesOf(input.bytes);
    request = wire.build(ctx, bytes ? { ...input, bytes } : input);
  } catch (error) {
    return failed(`${name} is not built: ${String(error)}`);
  }
  const unlike = [...heardProblems(subject, { operation, name, ctx, input, request })];
  if (unlike.length > 0) return failed(...unlike);
  const heard = subject.speaker.hear(request, { asPage: null });
  const under = given.under ?? heard.operation;
  let answer: WireResponse;
  try {
    answer = answers.say({ ...heard, operation: under }, { ok: true, value: value as Json });
  } catch (error) {
    return failed(`${name} is not said: ${String(error)}`);
  }
  const { sameRequest } = subject;
  const same = (one: string) => sameRequest[one] ?? one;
  const ofIt = recorded.filter(
    (one) => same(one.operation) === same(operation) && one.status === answer.status,
  );
  const ofKind = ofIt.filter((one) => one.of === input.kind);
  const problems = formProblems(answer, ofKind.length > 0 ? ofKind : ofIt).map(
    (problem) => `${name}: ${problem}`,
  );
  const read = wire.parse(ctx, input, answer);
  if (!read.ok) return failed(...problems, `${name} is read as the error ${read.error.code}`);
  const wanted = given.reads === undefined ? value : given.reads;
  const lost = answers.lost[operation] ?? [];
  const [has, needs] = [without(read.value, lost), without(wanted, lost)];
  if (!isDeepStrictEqual(has, needs)) {
    problems.push(`${name}: read ${JSON.stringify(has)}, given ${JSON.stringify(needs)}`);
  }
  return { given, problems, answer, read: { value: read.value }, wanted: { value: wanted } };
}

function* lostProblems(
  { lost }: Answers,
  exchanges: readonly Exchange[],
  names: readonly string[],
) {
  for (const [operation, paths] of Object.entries(lost)) {
    if (!names.includes(operation)) yield `lost: ${operation} is no operation`;
    const done = exchanges.filter(({ given, answer }) => given.operation === operation && answer);
    // As the requests of `unheard`: the value stands for the input, the answer for the request.
    const said = done.map(({ given: { name, ctx, value }, answer }): BuildFixture => {
      const { headers = {}, body } = answer ?? {};
      const request = {
        method: 'GET',
        url: '',
        headers,
        secrets: [],
        ...(body && { body }),
      } as const;
      return { operation, name, ctx, input: { value }, request };
    });
    for (const path of paths) {
      const what = `lost: ${operation} ${path}`;
      const at = `value.${path}`;
      if (said.every(({ input }) => spotsOf(input, at).length === 0))
        yield `${what} is in no value`;
      for (const one of said) {
        const places = sentAnyway(one, at, said);
        if (places.length > 0) yield `${what} is said, ${one.name} at ${places.join(', ')}`;
      }
      const differs = done.some(
        ({ read = {}, wanted = {} }) =>
          !isDeepStrictEqual(valuesAt(read, at), valuesAt(wanted, at)),
      );
      if (!differs) yield `${what} is read as it was given`;
    }
  }
}

function* errorProblems(subject: Subject, { say, wire, errors }: Answers) {
  const recorded = answerFixtures(subject.fixtures, 'error');
  for (const { operation, name, ctx, input, request } of buildFixtures(subject.fixtures)) {
    const codes = errors.filter((one) => one.operation === operation).map(({ code }) => code);
    if (codes.length === 0) yield `${operation} has no error`;
    const heard = subject.speaker.hear(request, { asPage: null });
    for (const code of new Set(codes)) {
      let answer: WireResponse;
      try {
        answer = say(heard, { ok: false, code });
      } catch (error) {
        yield `${name}: ${code} is not said: ${String(error)}`;
        continue;
      }
      // One fixture must have all of it, not several together.
      const unlike = recorded.map((one) => formProblems(answer, [one]));
      if (!unlike.some((problems) => problems.length === 0)) {
        const nearest = unlike.sort((a, b) => a.length - b.length)[0]?.join('; ');
        yield `${name}: ${code} has the form of no error: ${nearest}`;
      }
      const read = wire.get(operation)?.parse(ctx, input, answer);
      // That an object is not there is an answer where one is asked for.
      if (read?.ok && read.value !== null) yield `${name}: ${code} is read as a success`;
    }
    try {
      say(heard, { ok: false, code: 'NO_SUCH_CODE' });
      yield `${name}: a code nobody knows is said`;
    } catch {
      // Refused, as it must be.
    }
  }
}

function* sayProblems(subject: Subject, answers: Answers): Generator<string> {
  const recorded = answerFixtures(subject.fixtures, 'answer');
  const exchanges = answers.given.map((given) => exchange(subject, answers, recorded, given));
  for (const operation of subject.operations) {
    if (!answers.given.some((one) => one.operation === operation))
      yield `${operation} has no value`;
  }
  for (const { problems } of exchanges) yield* problems;
  yield* lostProblems(answers, exchanges, subject.operations);
  yield* errorProblems(subject, answers);
}

// ---------- all of it ----------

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
  const { answers } = subject;
  return [...hearProblems(subject), ...(answers ? sayProblems(subject, answers) : [])];
}
