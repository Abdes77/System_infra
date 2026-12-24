// The local check of a part against the wire's fixtures (Q41.1504), until TADR's replaces it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { wire } from '../../../../../ads-wire-tiktok/src/index.ts';
import type {
  WireContext,
  WireRequest,
  WireResponse,
} from '../../../../../ads-wire-tiktok/src/wire.ts';
import { OWN_COLUMNS } from './lead-file.ts';
import { createTiktokSpeaker, type SpeakerPart, type SpeakerWorld } from './speaker.ts';
import type { Heard, Json, Speaker } from './speaker-types.ts';

export const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../ads-wire-tiktok/test/fixtures',
);

/** Fixtures the check leaves out, with the reason. At most six. */
export const NOT_HELD: Readonly<Record<string, string>> = {
  'listAccounts/answer-centers.json':
    'no account in the value: the Business Centers of the next cursor cannot be said',
  'listAccounts/answer-assets.json':
    'no account in the value: the accounts of the next cursor cannot be said',
  'listAccounts/answer-account-gone.json':
    'an error of one account that the list stage turns into no items; the value says no error',
  'findByMarker/answer-ad-address.json':
    'the marker stands in a second landing address, which the value does not hold',
  'findByMarker/answer-ads-none-yet.json':
    'the value holds none of the rows the wire filtered out of this page, so no page can be said',
  'findTargets/answer-places.json':
    'the labels are composed by the wire from parents and type; the value holds only the text',
};

interface Fixture {
  ctx: WireContext;
  input: Record<string, Json>;
  request: WireRequest & {
    query?: Record<string, Json>;
    body?: Json;
    bodyText?: string;
  };
  account: string | null;
  response: {
    status: number;
    headers?: Record<string, string>;
    body?: Json;
    bodyText?: string;
  };
  value: Json;
  error: { class: string; code: string };
}

interface Operation {
  build(ctx: WireContext, input: unknown): WireRequest;
  parse(
    ctx: WireContext,
    input: unknown,
    response: WireResponse,
  ): { ok: boolean; value?: unknown; error?: { class: string } };
}
const operationOf = (name: string) =>
  (wire.operations as unknown as Record<string, Operation | undefined>)[name]!;

export const filesOf = (operation: string): string[] =>
  existsSync(join(FIXTURES, operation)) ? readdirSync(join(FIXTURES, operation)).sort() : [];

export const load = (name: string) =>
  JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as Fixture;

/** The request of a `build*` fixture as it goes out: the query written into the address. */
export function requestOf({ request }: Fixture): WireRequest {
  const { query, body, bodyText, ...rest } = request;
  const parts = Object.entries(query ?? {}).map(([name, value]) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return `${name}=${encodeURIComponent(text)}`;
  });
  const sent = bodyText ?? (body === undefined ? undefined : JSON.stringify(body));
  return {
    ...rest,
    url: parts.length ? `${rest.url}?${parts.join('&')}` : rest.url,
    ...(sent === undefined ? {} : { body: sent }),
  };
}

const headerOf = (csv: string) => csv.split('\n')[0]!.split(',');

/**
 * A file has no members: its header row starts with TikTok's own columns as a recorded one does.
 * The questions after them are those of the leads, so a file without a lead may have none.
 */
function checkFile(operation: string, said: string, wrong: (what: string) => void): void {
  const recorded = filesOf(operation)
    .filter((f) => f.startsWith('answer'))
    .map((f) => load(`${operation}/${f}`).response.bodyText)
    .filter((text) => text !== undefined)
    .map((text) => headerOf(text).slice(0, OWN_COLUMNS.length));
  const own = headerOf(said).slice(0, OWN_COLUMNS.length);
  if (!recorded.some((columns) => isDeepStrictEqual(columns, own))) {
    wrong(`no recorded file begins with ${own.join(',')}`);
  }
}

/** Every path of member names with the type found there. */
function shapeOf(value: unknown, path = '', into = new Set<string>()): Set<string> {
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  into.add(`${path}:${type}`);
  if (Array.isArray(value)) for (const entry of value) shapeOf(entry, `${path}[]`, into);
  else if (type === 'object') {
    for (const [name, entry] of Object.entries(value as object))
      shapeOf(entry, `${path}.${name}`, into);
  }
  return into;
}

const world = (byHand: boolean): SpeakerWorld => ({
  account: (id) => (id ? current : null),
  byHand: () => byHand,
  now: () => '2026-12-22T00:00:00Z',
  shortPages: true,
});
/** What TikTok knows of the account of the fixture at hand. */
let current = { currency: 'USD', digits: 2, timeZone: 'UTC' };

export type MakeSpeaker = (world: SpeakerWorld, parts: readonly SpeakerPart[]) => Speaker;

/** Requests TikTok would refuse, each one change away from a good one. */
function spoiled(request: WireRequest): [string, WireRequest][] {
  const out: [string, WireRequest][] = [];
  const url = new URL(request.url);
  const withQuery = (name: string, text: string) => {
    const copy = new URL(url);
    copy.searchParams.set(name, text);
    return { ...request, url: copy.href };
  };
  /** Every id of a JSON value as a number. */
  const numbered = (text: string) => text.replace(/"(\d{16,})"/g, '$1');
  if (request.method === 'GET') {
    out.push(['an unknown member', withQuery('zzz', '1')]);
    for (const [name, text] of url.searchParams) {
      if (/^\d{16,}$/.test(text)) out.push([`${name} without digits`, withQuery(name, 'abc')]);
      if (!/^[[{]/.test(text)) continue;
      if (numbered(text) !== text)
        out.push([`a number in ${name}`, withQuery(name, numbered(text))]);
      if (text.startsWith('{')) {
        out.push([`an unknown member of ${name}`, withQuery(name, `{"zzz":1,${text.slice(1)}`)]);
      }
    }
  } else {
    const body = request.body as string;
    out.push(['an unknown member', { ...request, body: `{"zzz":1,${body.slice(1)}` }]);
    if (numbered(body) !== body)
      out.push(['a number for an id', { ...request, body: numbered(body) }]);
    const anonymous = body.replace(/,"identity_(type|id|authorized_bc_id)":"[^"]*"/g, '');
    if (anonymous !== body) out.push(['no identity', { ...request, body: anonymous }]);
  }
  return out;
}

/** Every text that stands as a value of a request, JSON texts of a query opened. */
function valuesOf(value: unknown, into: string[] = []): string[] {
  if (typeof value === 'string') {
    into.push(value);
    // A secret's placeholder starts with a brace and is no JSON.
    if (/^(\[|\{(?!\{))/.test(value)) valuesOf(JSON.parse(value), into);
  } else if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value)) valuesOf(entry, into);
  }
  return into;
}

/** The value without the members at these dotted paths; a list is walked through. */
function without(value: Json, paths: readonly string[]): Json {
  if (Array.isArray(value)) return value.map((entry) => without(entry as Json, paths));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, Json>)
      .filter(([name]) => !paths.includes(name))
      .map(([name, entry]) => [
        name,
        without(
          entry,
          paths.flatMap((p) => (p.startsWith(`${name}.`) ? [p.slice(name.length + 1)] : [])),
        ),
      ]),
  );
}

/** The member at a dotted path; of a list, that of each entry. */
function memberAt(value: Json | undefined, path: string): Json | undefined {
  if (Array.isArray(value)) return value.map((entry) => memberAt(entry as Json, path) ?? null);
  if (value === null || typeof value !== 'object') return undefined;
  const [name, ...rest] = path.split('.');
  const member = (value as Record<string, Json>)[name!];
  return rest.length > 0 ? memberAt(member, rest.join('.')) : member;
}

export function checkPart(
  part: SpeakerPart,
  make: MakeSpeaker = createTiktokSpeaker,
): { problems: string[]; checked: string[] } {
  const problems: string[] = [];
  const checked: string[] = [];
  for (const operation of part.operations) {
    const files = filesOf(operation);
    if (files.length === 0) problems.push(`${operation}: no fixture folder`);
    const answers = files.filter((f) => f.startsWith('answer'));
    const known = new Set<string>();
    for (const f of answers) shapeOf(load(`${operation}/${f}`).response.body, '', known);
    for (const file of files) {
      const name = `${operation}/${file}`;
      if (Object.hasOwn(NOT_HELD, name)) continue;
      const fixture = load(name);
      const { ctx, input } = fixture;
      current = {
        currency: ctx.currency,
        digits: ctx.currencyDigits,
        timeZone: ctx.timeZone,
      };
      const wrong = (what: string) => problems.push(`${name}: ${what}`);
      try {
        const then = part.recorded?.(fixture) ?? part;
        if (file.startsWith('build')) {
          checked.push(name);
          checkBuild(then, make, operation, name, fixture, wrong);
          continue;
        }
        if (file.startsWith('error') && !/^(\d+|error_list)$/.test(fixture.error.code)) continue;
        checked.push(name);
        const request = operationOf(operation).build(ctx, input);
        const byHand = !new URL(request.url).pathname.includes('/smart_plus/');
        const speaker = make(world(byHand), [then]);
        const heard = speaker.hear(request, { asPage: null });
        let response: WireResponse;
        if (file.startsWith('error')) {
          response = speaker.say(heard, {
            ok: false,
            code: fixture.error.code,
          });
        } else {
          response = speaker.say(heard, {
            ok: true,
            value: asSaid(operation, heard, fixture),
          });
        }
        const parsed = operationOf(operation).parse(ctx, input, response);
        if (file.startsWith('error')) {
          if (parsed.error?.class !== fixture.error.class) wrong('another class of error');
          continue;
        }
        if (!parsed.ok || !isDeepStrictEqual(parsed.value, fixture.value)) {
          wrong(`another value: ${JSON.stringify(parsed.ok ? parsed.value : parsed.error)}`);
        }
        const text = new TextDecoder().decode(response.body);
        if (response.headers['content-type'] === 'text/csv') {
          checkFile(operation, text, wrong);
          continue;
        }
        const said = JSON.parse(text) as unknown;
        for (const path of shapeOf(said)) {
          if (!known.has(path)) wrong(`no recorded answer has ${path}`);
        }
      } catch (error) {
        wrong((error as Error).message);
      }
    }
    for (const file of answers) {
      const name = `${operation}/${file}`;
      if (!Object.hasOwn(NOT_HELD, name)) problems.push(...eastOfUtc(part, make, operation, name));
    }
  }
  return { problems, checked };
}

/**
 * The accounts of the fixtures lie west of UTC, where the end of a day said in UTC by mistake is
 * read as the same day. So each answer with an end day is said once more east of it.
 */
function eastOfUtc(part: SpeakerPart, make: MakeSpeaker, operation: string, name: string) {
  const fixture = load(name);
  if (!JSON.stringify(fixture.value).includes('"endDay":"')) return [];
  const ctx = { ...fixture.ctx, timeZone: 'Asia/Tokyo' };
  current = { currency: ctx.currency, digits: ctx.currencyDigits, timeZone: ctx.timeZone };
  const { build, parse } = operationOf(operation);
  try {
    const request = build(ctx, fixture.input);
    const byHand = !new URL(request.url).pathname.includes('/smart_plus/');
    const speaker = make(world(byHand), [part]);
    const heard = speaker.hear(request, { asPage: null });
    const value = asSaid(operation, heard, fixture);
    const parsed = parse(ctx, fixture.input, speaker.say(heard, { ok: true, value }));
    if (parsed.ok && isDeepStrictEqual(parsed.value, fixture.value)) return [];
    return [`${name}: another end of a day in ${ctx.timeZone}`];
  } catch (error) {
    return [`${name}: ${(error as Error).message}`];
  }
}

/**
 * The value as the simulated platform would give it for this request: a next page is what the
 * recorded answer's `page_info` says, not the wire's own cursor; a twin that asks for one object
 * gives that one.
 */
function asSaid(operation: string, heard: Heard, fixture: Fixture): Json {
  const value = fixture.value as {
    items?: Json[];
    nextCursor?: string | null;
  } | null;
  if (heard.operation !== operation && heard.operation === 'getAccount') return value!.items![0]!;
  if (value === null || value.nextCursor === undefined) return fixture.value;
  const body = fixture.response.body as {
    data?: { page_info?: { page: number; total_page: number } };
  };
  const info = body?.data?.page_info;
  const nextCursor = info && info.page < info.total_page ? String(info.page + 1) : null;
  return { ...value, nextCursor } as Json;
}

function checkBuild(
  part: SpeakerPart,
  make: MakeSpeaker,
  operation: string,
  name: string,
  fixture: Fixture,
  wrong: (what: string) => void,
): void {
  const speaker = make(world(false), [part]);
  const request = requestOf(fixture);
  const heard = speaker.hear(request, { asPage: null });
  const asked = part.twins?.[name] ?? operation;
  if (heard.operation !== asked) wrong(`heard as ${heard.operation}, not ${asked}`);
  if (heard.accountId !== fixture.account) wrong(`heard the account ${heard.accountId}`);

  // Named for the operation, or for one fixture that cannot send it: a member, or a path below one.
  const unheard = Object.keys(part.unheard[operation] ?? {});
  const names = [...unheard, ...Object.keys(part.unheard[name] ?? {})];
  const paths = names.filter((n) => n.includes('.'));
  const given = without(fixture.input, paths) as Record<string, Json>;
  const got = without(heard.input, paths) as Record<string, Json>;
  const sent = valuesOf(fixture.request);
  for (const member of new Set([...Object.keys(given), ...Object.keys(got)])) {
    if (isDeepStrictEqual(given[member], got[member])) continue;
    if (!names.includes(member)) wrong(`${member} is heard as ${JSON.stringify(got[member])}`);
    else if (typeof given[member] === 'string' && sent.includes(given[member])) {
      wrong(`${member} is named unheard and stands in the request`);
    }
  }
  // A path below a member is left out of the comparison above, so it is looked for here.
  for (const path of paths) {
    const texts = valuesOf(memberAt(fixture.input, path));
    // As often as it is given: one entry of a list may send what another entry cannot.
    const times = (list: string[], text: string) => list.filter((one) => one === text).length;
    if (texts.length > 0 && texts.every((text) => times(sent, text) >= times(texts, text))) {
      wrong(`${path} is named unheard and is sent`);
    }
  }
  // A name for this fixture alone is needed only where the member is heard otherwise.
  for (const path of Object.keys(part.unheard[name] ?? {})) {
    if (isDeepStrictEqual(memberAt(fixture.input, path), memberAt(heard.input, path))) {
      wrong(`${path} is named unheard and is heard`);
    }
  }
  // A name that stands in every request that has it is not unheard at all.
  for (const member of unheard) {
    const values = filesOf(operation)
      .filter((f) => f.startsWith('build'))
      .map((f) => load(`${operation}/${f}`))
      .flatMap((b) => {
        const value = b.input[member];
        return typeof value === 'string' ? [valuesOf(b.request).includes(value)] : [];
      });
    if (values.length > 0 && values.every(Boolean)) wrong(`${member} is named unheard and is sent`);
  }
  for (const [what, bad] of spoiled(request)) {
    try {
      speaker.hear(bad, { asPage: null });
    } catch {
      continue;
    }
    wrong(`accepted with ${what}`);
  }
}
