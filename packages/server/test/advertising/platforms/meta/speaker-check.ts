// The local half of Q41.1504: is a speaker no kinder than Meta, and does the wire speak to it as its
// fixtures say? TADF2S05b replaces it by TADR's shared check where that does as much. A rule may be added
// here, none taken away.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import type { WireAnswer, WireContext, WireRequest } from '@erp/ads-wire-meta';
import { type AnyOperation, type WireFixture, wireFixtures } from './fixtures.ts';
import type { Heard, Json, Look, Money, Speaker } from './speaker.ts';

type Members = Readonly<Record<string, Json>>;

/** What is sent in another form than the wire takes it: per operation, what can be heard of an input. */
export interface HeardAs {
  reason: string;
  heard(input: Members, ctx: WireContext): Members;
}
export const HEARD_AS: Readonly<Record<string, HeardAs>> = {};

/** Members the wire takes and never sends, by `<operation>` or `<operation>/<fixture file>`. */
export type Unheard = Readonly<Record<string, readonly string[]>>;
export const UNHEARD = JSON.parse(
  readFileSync(new URL('./unheard.json', import.meta.url), 'utf8'),
) as Unheard;

export interface CheckedAgainst {
  unheard?: Unheard;
  heardAs?: Readonly<Record<string, HeardAs>>;
}

/** What a fixture's context says about its account, for a speaker that must look it up. */
export function lookOf(ctx: WireContext): Look {
  const { accountId, currency, currencyDigits: digits, timeZone } = ctx;
  const money: Money = { accountId, currency, digits, timeZone };
  return {
    account: (id) => (id === accountId ? money : null),
    owner: () => money,
    pageOf: () => ctx.identityId,
  };
}

const short = (value: unknown) => (JSON.stringify(value) ?? 'nothing').slice(0, 200);
const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** As JSON, with bytes in the form the fixtures write them. */
const asJson = (value: unknown): Json =>
  JSON.parse(
    JSON.stringify(value, (_key, part) =>
      part instanceof Uint8Array ? { $bytes: Buffer.from(part).toString('base64') } : part,
    ),
  );

/** Every text and number in a value, as text. */
function leavesOf(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === 'object') return Object.values(value).flatMap(leavesOf);
  return [String(value)];
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
const textOf = (body: string | Uint8Array | undefined) =>
  typeof body === 'string' ? body : new TextDecoder().decode(body);

/** Every whole value a request holds: parts of the path, of the query, of the headers, of the body. */
function valuesIn({ url, headers, body }: WireRequest): Set<string> {
  const { pathname, searchParams } = new URL(url);
  const query = [...searchParams.values()];
  return new Set([
    ...pathname.split('/'),
    ...query,
    ...query.flatMap((text) => leavesOf(parsed(text))),
    ...Object.values(headers),
    ...leavesOf(parsed(textOf(body))),
  ]);
}

function recordedRequest({ request }: WireFixture): WireRequest | null {
  if (!request) return null;
  const { body, ...rest } = request;
  const bytes = body instanceof Uint8Array || typeof body === 'string' || body === undefined;
  const written = bytes ? (body as string | Uint8Array | undefined) : JSON.stringify(body);
  return { ...rest, ...(written === undefined ? {} : { body: written }) } as WireRequest;
}

// The form of an answer

interface Form {
  types: Set<string>;
  /** The member names of each object that stands at this place. */
  objects: Set<string>[];
}
function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'list';
  // Only an id is a number that JavaScript cannot hold. Meta's pages have ids as numeric text; one
  // fixture sends them bare, to show that no digit is lost.
  if (typeof value === 'number' && Math.abs(value) > Number.MAX_SAFE_INTEGER) return 'bare id';
  return typeof value;
}

/** The form of every place in some bodies. All entries of a list share one place. */
function formsOf(bodies: readonly unknown[]): Map<string, Form> {
  const forms = new Map<string, Form>();
  const visit = (value: unknown, at: string): void => {
    const form = forms.get(at) ?? { types: new Set(), objects: [] };
    forms.set(at, form);
    form.types.add(typeOf(value));
    if (Array.isArray(value)) for (const one of value) visit(one, `${at}[]`);
    else if (typeof value === 'object' && value !== null) {
      form.objects.push(new Set(Object.keys(value)));
      for (const [name, one] of Object.entries(value)) visit(one, `${at}.${name}`);
    }
  };
  for (const body of bodies) visit(body, '');
  return forms;
}

/** What a body has that no recorded one has, and what it lacks that each of `alike` has. */
function strangeIn(body: unknown, recorded: readonly unknown[], alike: readonly unknown[]) {
  const known = formsOf(recorded);
  const usual = formsOf(alike);
  const found: string[] = [];
  for (const [at, { types, objects }] of formsOf([body])) {
    const form = known.get(at);
    if (!form) {
      // Below a member that is already named, everything is strange.
      const above = at.replace(/(?:\.[^.[\]]*|\[\])$/, '');
      if (known.has(above)) found.push(`says ${at}, which no recorded answer has`);
      continue;
    }
    for (const type of types) {
      const bare = type === 'string' && form.types.has('bare id');
      if (!form.types.has(type) && !bare) {
        found.push(`says ${at} as ${type}, recorded as ${[...form.types].join(' or ')}`);
      }
    }
    // One recorded object alone does not show what is always there.
    const [first, ...others] = usual.get(at)?.objects ?? [];
    if (others.length === 0) continue;
    for (const name of first ?? []) {
      if (!others.every((one) => one.has(name))) continue;
      if (!objects.every((one) => one.has(name))) {
        found.push(`leaves out ${at}.${name}, which every such recorded answer has`);
      }
    }
  }
  return found;
}

const bodyOf = ({ response }: WireFixture): unknown =>
  response?.body ?? parsed(response?.bodyText ?? '');
interface MetaError {
  code: number;
  error_subcode?: number;
}
const errorIn = (body: unknown): MetaError | undefined =>
  (body as { error?: MetaError } | null | undefined)?.error;
/** Answers about different kinds of object have different members. */
const partOf = ({ input }: WireFixture) => input.kind ?? input.level;

// The check

/**
 * Every finding, each with the fixture it was found at; none when the speaker is no kinder than Meta.
 * `operations` are the wire's own, by the names of `fixtures.ts`: a copy with a fault shows the fault.
 */
export function checkSpeaker(
  speaker: (look: Look) => Speaker,
  operations: ReadonlyMap<string, AnyOperation>,
  { unheard = UNHEARD, heardAs = HEARD_AS }: CheckedAgainst = {},
): string[] {
  const found = new Set<string>();
  const errorBodies = wireFixtures.filter((one) => one.kind === 'error').map(bodyOf);
  const errors = errorBodies.filter(errorIn);

  for (const [name, operation] of operations) {
    const fixtures = wireFixtures.filter((one) => one.operation === name);
    const answers = fixtures.filter((one) => one.kind === 'answer');
    const needed = new Set<string>();
    let otherForm = false;

    const say = (file: string, what: string) => found.add(`${file}: ${what}`);
    const hear = (fixture: WireFixture, request: WireRequest): Heard | null => {
      try {
        const { identityId: asPage } = fixture.ctx;
        return speaker(lookOf(fixture.ctx)).hear(request, { asPage });
      } catch (error) {
        say(fixture.file, `is not heard: ${wordsOf(error)}`);
        return null;
      }
    };
    const built = (fixture: WireFixture): WireRequest | null => {
      try {
        return operation.build(fixture.ctx, fixture.input);
      } catch (error) {
        say(fixture.file, `is not built: ${wordsOf(error)}`);
        return null;
      }
    };

    const checkHeard = (fixture: WireFixture, request: WireRequest): void => {
      const { file, ctx } = fixture;
      const heard = hear(fixture, request);
      if (!heard) return;
      if (heard.operation !== name) return void say(file, `is heard as ${heard.operation}`);

      const input = asJson(fixture.input) as Members;
      const wanted: Record<string, Json> = { ...(heardAs[name]?.heard(input, ctx) ?? input) };
      if (!isDeepStrictEqual(wanted, input)) otherForm = true;
      const there = valuesIn(request);
      for (const key of [name, `${name}/${file.split('/').at(-1)}`]) {
        for (const member of unheard[key] ?? []) {
          if (!Object.hasOwn(input, member)) continue;
          needed.add(`${key} ${member}`);
          delete wanted[member];
          // A list is sent when each of its entries is. `true` alone could be any member's.
          const parts = typeof input[member] === 'boolean' ? [] : leavesOf(input[member]);
          const sent = parts.length > 0 && parts.every((one) => one !== '' && there.has(one));
          if (Object.hasOwn(heard.input as Members, member) || sent) {
            say(file, `"${member}" of ${key} in unheard.json does stand in the request`);
          }
        }
      }
      const got = heard.input as Members;
      for (const member of new Set([...Object.keys(wanted), ...Object.keys(got)])) {
        if (isDeepStrictEqual(got[member], wanted[member])) continue;
        const [is, was] = [short(got[member]), short(wanted[member])];
        say(file, `"${member}" is heard as ${is}, not as ${was}`);
      }

      // The ids beside the input: a swapped account shows nowhere else.
      const inAddress = /\/act_\d+(?:[/?]|$)/.test(request.url);
      if (heard.accountId === null ? inAddress : heard.accountId !== ctx.accountId) {
        say(file, `the account is heard as ${heard.accountId}, not as ${ctx.accountId}`);
      }
      const ours = new Set(leavesOf([fixture.input, ctx]));
      for (const id of [heard.managerId, ...heard.objectIds]) {
        if (id !== null && !ours.has(id))
          say(file, `the id ${id} is heard, which is not in the input`);
      }
    };

    /** What the speaker says after it heard the wire's own request, and what the wire reads in it. */
    const checkSaid = (
      fixture: WireFixture,
      result: Parameters<Speaker['say']>[1],
      judge: (body: unknown, answer: WireAnswer<unknown>) => void,
    ): void => {
      const request = built(fixture);
      const heard = request && hear(fixture, request);
      if (!heard) return;
      try {
        const response = speaker(lookOf(fixture.ctx)).say(heard, result);
        const body = parsed(textOf(response.body));
        judge(body, operation.parse(fixture.ctx, fixture.input, response));
      } catch (error) {
        say(fixture.file, `is not said: ${wordsOf(error)}`);
      }
    };
    const checkValue = (fixture: WireFixture, answer: WireAnswer<unknown>): void => {
      if (!answer.ok) say(fixture.file, `the wire reads the error ${answer.error.code}`);
      else if (!isDeepStrictEqual(answer.value, fixture.value)) {
        say(fixture.file, `the wire reads ${short(answer.value)}, not ${short(fixture.value)}`);
      }
    };

    for (const kind of ['build', 'answer'] as const) {
      if (!fixtures.some((one) => one.kind === kind)) say(name, `has no fixture "${kind}"`);
    }
    for (const fixture of fixtures) {
      if (fixture.kind === 'build') {
        for (const request of [recordedRequest(fixture), built(fixture)]) {
          if (request) checkHeard(fixture, request);
        }
      }
      if (fixture.kind === 'answer' || (fixture.kind === 'error' && fixture.value !== undefined)) {
        checkSaid(fixture, { ok: true, value: asJson(fixture.value) }, (body, answer) => {
          checkValue(fixture, answer);
          if (fixture.kind === 'error') return;
          const alike = answers.filter((one) => partOf(one) === partOf(fixture));
          for (const what of strangeIn(body, answers.map(bodyOf), alike.map(bodyOf))) {
            say(fixture.file, what);
          }
        });
      }
      // An answer without Meta's own error (a `success` that is not there) has no code to be said by.
      const recorded = fixture.kind === 'error' ? errorIn(bodyOf(fixture)) : undefined;
      if (recorded) {
        const { code, error_subcode: sub } = recorded;
        const error = fixture.error as { class: string; code: string; outcome: string } | undefined;
        const asked = error?.code ?? (sub === undefined ? `${code}` : `${code}/${sub}`);
        checkSaid(fixture, { ok: false, code: asked }, (body, answer) => {
          for (const what of strangeIn(body, errors, errors)) say(fixture.file, what);
          const said = errorIn(body);
          if (said?.code !== code || said.error_subcode !== sub) {
            say(fixture.file, `${asked} is said as ${said?.code}/${said?.error_subcode}`);
          }
          if (!error) return checkValue(fixture, answer);
          const read = answer.ok ? undefined : answer.error;
          for (const member of ['class', 'code', 'outcome'] as const) {
            if (read?.[member] === error[member]) continue;
            say(
              fixture.file,
              `the wire reads the ${member} ${read?.[member]}, not ${error[member]}`,
            );
          }
        });
      }
    }

    for (const [key, list] of Object.entries(unheard)) {
      if (key !== name && !key.startsWith(`${name}/`)) continue;
      for (const member of list) {
        if (!needed.has(`${key} ${member}`)) say(key, `unheard.json names "${member}" for nothing`);
      }
    }
    if (heardAs[name] && !otherForm) say(name, 'HEARD_AS changes no fixture of it');
  }

  const all = new Set(wireFixtures.flatMap((one) => [one.operation, fileKey(one)]));
  for (const key of [...Object.keys(unheard), ...Object.keys(heardAs)]) {
    if (!all.has(key)) found.add(`${key}: is no operation and no fixture`);
  }
  return [...found];
}

const fileKey = ({ operation, file }: WireFixture) => `${operation}/${file.split('/').at(-1)}`;
