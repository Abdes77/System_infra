// Q41.1504, Q41.2204: a speaker is not kinder than its platform. One check for all: `hearingProblems` lets
// a speaker hear the recorded requests of its wire and those the wire builds now, and gives one sentence
// for each thing that is wrong with the speaker, the wire or the lists. `sayingProblems` lets it answer,
// with every recorded value and those given beside them, and lets the real wire read that.
//
// What hearing cannot see: that a search no longer compares its marker, which does not leave (TADRS07b); an
// amount named unheard that stands in the request in millionths, or a value that stands there as another
// word (`calls` as `TRAFFIC`), when the speaker does not say it either; and whether an id may be used,
// which is for the door and the frame to say (TADRS06b). What saying cannot see: a lost member that stands
// in a packed file, of which only the columns are compared; the name the wire gives a code, which may be
// its own; and a speaker that always gives one answer, at an operation whose recorded values all come from
// the input (`sendResults` where no entry fails): `given` then needs an entry that fails, or a `received`.
import type {
  WireContext,
  WireError,
  WireErrorClass,
  WireRequest,
  WireResponse,
} from '../../../../src/advertising/transport/wire-types.ts';
import { type Case, foreignProblems, hearOnce, hearWith, idsIn, namedBy } from './check/heard.ts';
import { expectedOf, listProblems } from './check/lists.ts';
import { refusalProblems } from './check/refused.ts';
import { formsOf, placesOf, type Shown, spoiledRequests, standsAnyway } from './check/request.ts';
import { valueProblems } from './check/said.ts';
import { asJson, type Branch, messageOf, textsOf } from './check/values.ts';
import type { RecordedFixture } from './fixtures.ts';
import type { SpeakerKit } from './kit.ts';
import type { Heard, Json, Speaker } from './speaker.ts';

export { csvForm } from './check/form.ts';

/** Keys: '<operation>', or '<operation>/<file>.json' for one fixture alone. Paths: `.` into objects, `[]` into every element, '' for the whole input. */
export interface HearingLists {
  /** The wire takes it and never sends it. */
  unheard: Readonly<Record<string, readonly string[]>>;
  /** It arrives in another form: the rule works out the expected one from the input, never from the request. */
  changed: Readonly<Record<string, readonly { path: string; rule: string; reason: string }[]>>;
  /** Values that are written alike: each group is heard as its first. */
  alike: Readonly<
    Record<
      string,
      readonly { path: string; groups: readonly (readonly unknown[])[]; reason: string }[]
    >
  >;
}

/**
 * `owner`: the object the member stands in, as it is now; `given`: as the fixture has it, or undefined
 * where a rule before made a list of another length out of new objects. For the path '' both are the input.
 * Pure. What it gives as undefined is left out. Bytes are `{ $bytes: <base64> }` here and in `Heard`.
 */
export type HearingRule = (
  value: unknown,
  at: {
    owner: unknown;
    given: unknown;
    input: Readonly<Record<string, unknown>>;
    ctx: WireContext;
  },
) => unknown;

/** This one id belongs, in the look of this speaker, to another tenant's account; everything else is as without it. */
export interface ForeignId {
  id: string;
  accountId: string;
}

export interface HearingSubject {
  /** A key of `sameRequest` may be '<operation>/<file>.json' here, where one fixture alone is sent as another operation. */
  kit: Pick<SpeakerKit, 'operations' | 'sameRequest'>;
  fixtures: readonly RecordedFixture[];
  /** A speaker for one fixture, with the look and the state that fixture presumes (a task that was made, a query that ran). New each time. */
  speakerFor(
    fixture: Pick<RecordedFixture, 'name' | 'operation' | 'ctx' | 'input'>,
    foreign?: ForeignId,
  ): Speaker;
  lists: HearingLists;
  rules: Readonly<Record<string, HearingRule>>;
  /** The ids the request must name, in order, where the operation names any. */
  namedIds: Readonly<
    Record<
      string,
      (input: Readonly<Record<string, unknown>>, ctx: WireContext) => readonly string[]
    >
  >;
  /** Requests the platform refuses, each with what is wrong. */
  malformed: readonly { wrong: string; request: WireRequest }[];
  /** Fixtures it cannot hold, with the reason. */
  notHeld: Readonly<Record<string, string>>;
}

export interface SayingSubject extends HearingSubject {
  /**
   * PROBES: values the platform gives beside those of the `answer*` fixtures, so that no operation rests on
   * what happened to be recorded. `reads`: what the wire must read, where that is not the value. What
   * `ctx` leaves out comes from `<operation>/build.json`, or from the operation's first build fixture.
   */
  given: readonly {
    name: string;
    operation: string;
    ctx?: Partial<WireContext>;
    input: Readonly<Record<string, unknown>>;
    value: Json;
    reads?: Json;
    received?: number;
  }[];
  /** Members of a value that no answer carries: paths by operation, held to the rules of `unheard`. */
  lost: Readonly<Record<string, readonly string[]>>;
  /** What the platform's codes mean, at each operation they are said at. */
  errors: readonly {
    operation: string;
    code: string;
    class: WireErrorClass;
    outcome: WireError['outcome'];
    /** The platform's own message as the wire must give it on; the field it blames; the wait it names. Field or wait left out: the wire must give null. */
    message?: string;
    field?: string;
    retryAfterMs?: number;
  }[];
  /**
   * A body that is no JSON, as a value whose members and types are compared. Default (also where it gives
   * undefined): JSON, and CSV by `csvForm`.
   */
  formOf?(operation: string, response: WireResponse): unknown;
}

function* spoiledProblems(subject: HearingSubject, item: Case): Generator<string> {
  const { ctx, name } = item.fixture;
  const own = [ctx.accountId, ctx.managerId, ctx.identityId].filter((id) => id !== null);
  const ids = new Set([...own, ...namedBy(subject, item), ...idsIn(item.input)]);
  const { url } = item.recorded;
  for (const { wrong, request } of spoiledRequests(item.recorded, ids)) {
    const heard = heardOf(subject, item, request);
    if (heard === null) continue;
    // An address the platform gave (LinkedIn's upload) is heard whole, so a query added to it shows.
    const isLonger = request.url !== url && request.url.startsWith(url);
    if (isLonger && textsOf(heard.input).includes(request.url)) continue;
    yield `${name} is heard with ${wrong}`;
  }
}

function heardOf(subject: HearingSubject, item: Case, request: WireRequest): Heard | null {
  try {
    return hearWith(subject, item, request);
  } catch {
    return null;
  }
}

/**
 * What a list says is not heard, and stands in the request all the same. What `changed` and `alike`
 * replace may be heard elsewhere (a first day that is the cursor), so it counts only where it is not; one
 * digit alone is no evidence for them.
 */
function* standingProblems(
  subject: HearingSubject,
  item: Case,
  shownOf: ReadonlyMap<Case, Shown>,
): Generator<string> {
  const shown = shownOf.get(item);
  if (!shown) return;
  const { ctx, name, operation } = item.fixture;
  const others = [...shownOf].flatMap(([other, its]) =>
    other !== item && other.fixture.operation === operation ? [its] : [],
  );
  const heard = new Set(
    [
      ...textsOf(item.expected.wanted),
      ...namedBy(subject, item),
      ctx.accountId,
      ctx.currency,
    ].flatMap((text) => formsOf(text, ctx)),
  );
  for (const { list, key, path, value } of item.expected.gone) {
    for (const text of new Set(textsOf(value))) {
      const elsewhere = () => formsOf(text, ctx).some((one) => heard.has(one));
      if (list !== 'unheard' && (/^\d$/.test(text) || elsewhere())) continue;
      for (const place of standsAnyway(shown, path, text, others)) {
        yield `${list}: ${key} names "${path}", and ${text} of it stands in the request of ${name} at ${place}`;
      }
    }
  }
}

/** One sentence for each finding, with the fixture; none when all is right. */
export function hearingProblems(subject: HearingSubject): string[] {
  const { kit, fixtures, lists, rules, malformed, notHeld } = subject;
  const problems = new Set<string>();
  const builds = fixtures.filter(({ kind }) => kind === 'build');

  for (const { operation, name } of fixtures) {
    if (!kit.operations.has(operation)) problems.add(`${name} belongs to no operation`);
  }
  for (const operation of kit.operations.keys()) {
    if (!builds.some((one) => one.operation === operation)) {
      problems.add(`${operation} has no build fixture`);
    }
  }
  for (const operation of Object.keys(subject.namedIds)) {
    if (!kit.operations.has(operation)) problems.add(`namedIds: ${operation} is no operation`);
  }
  const names = new Set(builds.map(({ name }) => name));
  for (const [from, to] of Object.entries(kit.sameRequest)) {
    for (const one of [from, to]) {
      if (!kit.operations.has(one) && !(one === from && names.has(one))) {
        problems.add(`sameRequest: ${one} is no operation`);
      }
    }
  }

  const cases = builds.flatMap((fixture): Case[] => {
    const { ctx, name, operation, request } = fixture;
    const wired = kit.operations.get(operation);
    if (!wired || !request) return [];
    const input = asJson(fixture.input) as Branch;
    let built: WireRequest | null = null;
    try {
      built = wired.build(ctx, structuredClone(fixture.input));
    } catch (error) {
      if (!Object.hasOwn(notHeld, name)) problems.add(`${name} is not built: ${messageOf(error)}`);
    }
    return [
      { fixture, input, expected: expectedOf(fixture, input, subject), recorded: request, built },
    ];
  });
  const isHeld = ({ fixture }: Case) => !Object.hasOwn(notHeld, fixture.name);

  /** Everything about one fixture but the lists. What both requests show is said once. */
  const ofCase = (item: Case): string[] => {
    const first = hearOnce(subject, item, item.recorded);
    const again = item.built === null ? [] : hearOnce(subject, item, item.built).problems;
    const byWire = again
      .filter((one) => !first.problems.includes(one))
      .map((one) => `${one} (the request the wire builds now)`);
    const found = [...item.expected.problems, ...first.problems, ...byWire];
    if (first.heard === null) return found;
    if (first.problems.length === 0) found.push(...foreignProblems(subject, item, first.heard));
    return [...found, ...spoiledProblems(subject, item)];
  };

  for (const item of cases.filter(isHeld)) for (const one of ofCase(item)) problems.add(one);
  for (const [name, reason] of Object.entries(notHeld)) {
    if (!reason.trim()) problems.add(`notHeld: ${name} has no reason`);
    if (!fixtures.some((one) => one.name === name)) problems.add(`notHeld: there is no ${name}`);
    const item = cases.find(({ fixture }) => fixture.name === name);
    if (item?.built && ofCase(item).length === 0) {
      problems.add(`notHeld: ${name} is named for nothing, it holds`);
    }
  }

  const held = cases.filter(isHeld);
  const used = new Set(held.flatMap(({ expected }) => [...expected.used]));
  const known = {
    operations: new Set(kit.operations.keys()),
    fixtures: new Set(held.map(({ fixture }) => fixture.name)),
  };
  for (const one of listProblems({ lists, rules }, known, used)) problems.add(one);
  for (const which of ['recorded', 'built'] as const) {
    const shown = new Map(
      held.flatMap((item): [Case, Shown][] => {
        const { fixture, input: root, [which]: request } = item;
        return request ? [[item, { ctx: fixture.ctx, root, places: placesOf(request) }]] : [];
      }),
    );
    for (const item of held) {
      for (const one of standingProblems(subject, item, shown)) problems.add(one);
    }
  }

  for (const { wrong, request } of malformed) {
    if (!wrong.trim()) problems.add('malformed: a request does not say what is wrong with it');
    // Whatever the platform knows besides, it refuses this request.
    const hears = cases.find((item) => heardOf(subject, item, request) !== null);
    if (hears)
      problems.add(`malformed: "${wrong}" is heard, with the look of ${hears.fixture.name}`);
  }
  return [...problems];
}

/** One sentence for each finding, with the fixture, the value or the error; none when all is right. */
export function sayingProblems(subject: SayingSubject): string[] {
  return [...new Set([...valueProblems(subject), ...refusalProblems(subject)])];
}
