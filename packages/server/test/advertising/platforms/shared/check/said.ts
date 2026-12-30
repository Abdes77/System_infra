// What a speaker says of a value: it has the form of a recorded answer, and the real wire reads it back as
// what was given.
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'csv-parse/sync';
import type {
  WireAnswer,
  WireContext,
  WireResponse,
} from '../../../../../src/advertising/transport/wire-types.ts';
import type { RecordedFixture } from '../fixtures.ts';
import type { Json, SayResult } from '../speaker.ts';
import type { SayingSubject } from '../speaker-check.ts';
import { bodyOf, type Form, formOf, formProblems, isCsv, OTHER_BODY, textOf } from './form.ts';
import { type Asked, differences, hearBy } from './heard.ts';
import { without } from './lists.ts';
import { placesOf, type Shown, stands, standsAnyway } from './request.ts';
import {
  asJson,
  isBranch,
  isObject,
  messageOf,
  spotsOf,
  textsOf,
  valuesAt,
  wholesOf,
} from './values.ts';

function attempt<Result>(what: string, act: () => Result): Result {
  try {
    return act();
  } catch (error) {
    throw new Error(`${what}: ${messageOf(error)}`);
  }
}

/**
 * The request the wire builds for this input, heard by a new speaker. What it says of a result comes back
 * as it is, as its form and as the wire reads it. A step that cannot be done throws a sentence.
 */
export function talk(subject: SayingSubject, asked: Asked) {
  const { operation, ctx, input } = asked;
  const wired = subject.kit.operations.get(operation);
  if (!wired) throw new Error('belongs to no operation');
  const request = attempt('is not built', () => wired.build(ctx, structuredClone(input)));
  const speaker = attempt('has no speaker', () => subject.speakerFor(asked));
  const heard = attempt('is not heard', () => hearBy(speaker, ctx, request));
  return {
    say: (result: SayResult): WireResponse => speaker.say(heard, result),
    formOf: (answer: WireResponse, value: unknown): Form =>
      attempt('has no form', () => formOfAnswer(subject, asked, answer, value)),
    read: (answer: WireResponse): WireAnswer<unknown> =>
      attempt('is not read', () => wired.parse(ctx, structuredClone(input), answer)),
  };
}

export function formOfAnswer(
  { formOf: own }: SayingSubject,
  { operation, input }: Pick<Asked, 'operation' | 'input'>,
  answer: WireResponse,
  value: unknown,
): Form {
  const body = bodyOf(answer, own && (() => own(operation, answer)));
  return formOf({ headers: answer.headers, body }, new Set(textsOf([asJson(input), value])));
}

export type RecordedForm = (fixture: RecordedFixture) => Form;
/** The form of a recorded answer or error, worked out once for each. */
export function formsOnRecord(subject: SayingSubject): RecordedForm {
  const known = new Map<RecordedFixture, Form>();
  return (fixture) => {
    const { name, response, value } = fixture;
    const form =
      known.get(fixture) ??
      attempt(`${name} has no form`, () =>
        formOfAnswer(subject, fixture, response as WireResponse, value),
      );
    known.set(fixture, form);
    return form;
  };
}

/** The errors of a value that has one for every entry (`sendResults` of a request that was refused whole). */
export function errorsIn(value: unknown): Readonly<Record<string, unknown>>[] {
  if (!Array.isArray(value)) return [];
  const errors = value.map((one) => (isObject(one) ? one.error : null));
  return errors.every(isObject) ? errors : [];
}
/**
 * By what is read, never by the file's name: three `answer` files hold an error, nine `error-*` files a value.
 * Only of a batch the name says which it is: an `error-*` file with an error for every entry was refused
 * whole, an `answer` file was judged entry by entry.
 */
export const isRefusal = ({ error, kind, response, value }: RecordedFixture): boolean =>
  error !== null ||
  (kind === 'error' && (response?.status ?? 0) >= 400 && errorsIn(value).length > 0);

/** Two operations with one request have one answer, so what is recorded for one shows the form for both. */
function heardAs({ kit: { sameRequest } }: SayingSubject, { name, operation }: Asked): string {
  const key = [name, operation].find((one) => Object.hasOwn(sameRequest, one));
  return key === undefined ? operation : (sameRequest[key] ?? operation);
}

/** One value, said and read back. `wanted`: what the wire must read. */
interface Exchange {
  operation: string;
  ctx: WireContext;
  value: unknown;
  read: unknown;
  wanted: unknown;
  answer: WireResponse;
}
interface Probe extends Asked {
  value: unknown;
  wanted: unknown;
  isRecorded: boolean;
  received?: number;
}

const hasEndDay = (value: unknown): boolean =>
  isBranch(value) &&
  (typeof value.endDay === 'string' || Object.values(value).some((part) => hasEndDay(part)));

/** An error the fixtures have without a message is the wire's own: any text of 1 to 1,000 characters. */
function withoutOwnMessages(got: unknown, wanted: unknown): unknown {
  if (!isBranch(got) || !isBranch(wanted)) return got;
  const isOwn =
    ['class', 'code', 'outcome'].every((name) => Object.hasOwn(wanted, name)) &&
    !Object.hasOwn(wanted, 'message') &&
    isMessage(got.message);
  if (Array.isArray(got)) return got.map((part, at) => withoutOwnMessages(part, wanted[at]));
  return Object.fromEntries(
    Object.entries(got).flatMap(([name, part]) =>
      isOwn && name === 'message' ? [] : [[name, withoutOwnMessages(part, wanted[name])]],
    ),
  );
}
export const isMessage = (text: unknown): boolean =>
  typeof text === 'string' && /^[\s\S]{1,1000}$/.test(text);

function lostAt({ lost }: SayingSubject, operation: string): readonly string[] {
  return Object.hasOwn(lost, operation) ? (lost[operation] ?? []) : [];
}
const lessLost = (subject: SayingSubject, operation: string, value: unknown): unknown =>
  lostAt(subject, operation).reduce(without, value);

/** Says one value; `exchange` is null when it did not come so far. */
function sayOnce(
  subject: SayingSubject,
  probe: Probe,
  recorded: readonly RecordedFixture[],
  onRecord: RecordedForm,
): { problems: string[]; exchange: Exchange | null } {
  const { operation, ctx, value, wanted, isRecorded, received } = probe;
  const problems: string[] = [];
  try {
    const talked = talk(subject, probe);
    const result: SayResult = {
      ok: true,
      value: value as Json,
      ...(received === undefined ? {} : { received }),
    };
    const answer = attempt('is not said', () => talked.say(result));
    const form = talked.formOf(answer, value);
    const same = recorded.filter((one) => one.response?.status === answer.status);
    // An `error-*` file that holds a value shows the form only where no answer has that status.
    const answers = same.filter(({ kind }) => kind === 'answer');
    const forms = (answers.length > 0 ? answers : same).map(onRecord);
    if (forms.length === 0) problems.push(`the status ${answer.status} is in no recorded answer`);
    else problems.push(...formProblems(form, forms));
    if (form.members.get('body')?.[0]?.type === OTHER_BODY) {
      problems.push(`the body is ${OTHER_BODY}, and no \`formOf\` says its form`);
    }
    const read = talked.read(answer);
    if (!read.ok) {
      const { code, message } = read.error;
      problems.push(`is read as the error ${code}: ${message}`);
      return { problems, exchange: null };
    }
    const got = asJson(read.value ?? null);
    const [has, needs] = [isRecorded ? withoutOwnMessages(got, wanted) : got, wanted].map((one) =>
      lessLost(subject, operation, one),
    );
    problems.push(...differences(has, needs, '', 'read'));
    return { problems, exchange: { operation, ctx, value, read: got, wanted, answer } };
  } catch (error) {
    return { problems: [...problems, messageOf(error)], exchange: null };
  }
}

/** Every place of an answer; a file by its cells, one that is cut off as it stands. */
function placesIn(answer: WireResponse) {
  let body = textOf(answer);
  try {
    if (isCsv(answer))
      body = JSON.stringify(
        parse(body, { bom: true, relax_column_count: true, relax_quotes: true }),
      );
  } catch {
    // No whole CSV: what is wrong with it is said where its form is compared or it is read.
  }
  return placesOf({ method: 'GET', url: '', headers: answer.headers, secrets: [], body });
}

/** The rules of `unheard`: a lost member stands in a value, is not read as it was given and is not said. */
function* lostProblems(subject: SayingSubject, exchanges: readonly Exchange[]): Generator<string> {
  for (const [operation, paths] of Object.entries(subject.lost)) {
    if (!subject.kit.operations.has(operation)) {
      yield `lost: ${operation} is no operation`;
      continue;
    }
    const done = exchanges.filter((one) => one.operation === operation);
    const shown = done.map(
      ({ ctx, value: root, answer }): Shown => ({ ctx, root, places: placesIn(answer) }),
    );
    for (const path of paths) {
      const what = `lost: ${operation} names "${path}"`;
      const having = done.filter(({ value }) => spotsOf({ root: value }, path).length > 0);
      if (having.length === 0) {
        yield `${what} for nothing: no value has it`;
        continue;
      }
      const isLost = having.some(
        ({ read, wanted }) =>
          [...differences(valuesAt(read, path), valuesAt(wanted, path), '')].length > 0,
      );
      if (!isLost) yield `${what} for nothing: it is read as it was given`;
      for (const one of shown) {
        const others = shown.filter((other) => other !== one);
        for (const text of new Set(textsOf(valuesAt(one.root, path)))) {
          for (const place of standsAnyway(one, path, text, others)) {
            yield `${what}, and ${text} of it stands in an answer at ${place}`;
          }
        }
      }
    }
  }
}

/** Whether the wire reads one of the recorded answers as this value too: then it proves nothing of the speaker. */
function isReplayed(
  subject: SayingSubject,
  { operation, ctx, input, wanted }: Probe,
  recorded: readonly RecordedFixture[],
): boolean {
  const said = (value: unknown) => lessLost(subject, operation, asJson(value ?? null));
  return recorded.some(({ response }) => {
    try {
      const wired = subject.kit.operations.get(operation);
      const read = wired?.parse(ctx, structuredClone(input), response as WireResponse);
      return read?.ok === true && isDeepStrictEqual(said(read.value), said(wanted));
    } catch {
      return false;
    }
  });
}

/** Whether a recorded value has a text that stands in the answer and that the wire cannot have from its input. */
function hasOwnWords({ ctx, input, value, response }: RecordedFixture): boolean {
  const asked = new Set(textsOf(asJson([input, ctx])).flatMap(wholesOf));
  const places = placesIn(response as WireResponse);
  return textsOf(asJson(value ?? null)).some((text) => !asked.has(text) && stands(places, text));
}

/** The fixture an operation takes its context and its request from where no other is named. */
export const firstBuild = (
  subject: SayingSubject,
  operation: string,
): RecordedFixture | undefined =>
  subject.fixtures.find(({ name }) => name === `${operation}/build.json`) ??
  subject.fixtures.find((one) => one.kind === 'build' && one.operation === operation);

const EAST = 'Asia/Tokyo';

/** Everything about the values: those of the fixtures, those of `given`, and `lost`. */
export function* valueProblems(subject: SayingSubject): Generator<string> {
  const { fixtures, given, notHeld, kit } = subject;
  const valued = fixtures.filter((one) => one.response !== null && !isRefusal(one));
  const exchanges: Exchange[] = [];
  /** The operations with a value in `given` that no recorded answer is read as. */
  const proven = new Set<string>();
  const onRecord = formsOnRecord(subject);

  /** Both sides of UTC: the end of a day said in UTC by mistake is read as the same day in the west. */
  const ofProbe = (probe: Probe) => {
    const under = heardAs(subject, probe);
    const recorded = valued.filter((one) => heardAs(subject, one) === under);
    const first = sayOnce(subject, probe, recorded, onRecord);
    if (first.problems.length > 0 || !hasEndDay(probe.value)) return first;
    const east = { ...probe, ctx: { ...probe.ctx, timeZone: EAST } };
    const { problems } = sayOnce(subject, east, recorded, onRecord);
    return { ...first, problems: problems.map((one) => `for an account in ${EAST}: ${one}`) };
  };

  for (const fixture of valued) {
    const { name, operation, ctx, input } = fixture;
    if (!kit.operations.has(operation)) continue;
    const value = asJson(fixture.value ?? null);
    const probe = { name, operation, ctx, input, value, wanted: value, isRecorded: true };
    const { problems, exchange } = ofProbe(probe);
    if (Object.hasOwn(notHeld, name)) {
      if (problems.length === 0) yield `notHeld: ${name} is named for nothing, it holds`;
      continue;
    }
    for (const one of problems) yield `${name}: ${one}`;
    if (exchange) exchanges.push(exchange);
  }

  for (const one of given) {
    const { name, operation, input, value, reads, received } = one;
    const label = `${operation}, given "${name}"`;
    const base = firstBuild(subject, operation);
    if (!base) {
      yield `${label}: there is no build fixture of ${operation}`;
      continue;
    }
    const ctx = { ...base.ctx, ...one.ctx };
    const wanted = reads === undefined ? value : reads;
    const probe = { name, operation, ctx, input, value, wanted, isRecorded: false, received };
    const { problems, exchange } = ofProbe(probe);
    for (const problem of problems) yield `${label}: ${problem}`;
    if (exchange) exchanges.push(exchange);
    const own = valued.filter((other) => other.operation === operation);
    if (!isReplayed(subject, probe, own)) proven.add(operation);
  }

  for (const operation of kit.operations.keys()) {
    const own = fixtures.filter((one) => one.operation === operation);
    if (!own.some(({ kind }) => kind === 'answer')) yield `${operation} has no answer fixture`;
    // A platform that always gives the recorded answer must not pass. `{ ok: true }` has nothing to vary.
    const said = (value: unknown) => lessLost(subject, operation, asJson(value ?? null));
    const answers = own.filter((one) => valued.includes(one));
    const known = answers.map(({ value }) => said(value));
    const hasOther = given
      .filter((one) => one.operation === operation)
      .map(({ value, reads = value }) => said(reads))
      .some((value) => !known.some((one) => isDeepStrictEqual(one, value)));
    if (textsOf(known).length > 0 && !hasOther)
      yield `${operation} has no value in \`given\` beside the recorded ones`;
    // Another value may differ in what the wire takes from its input alone (the kind it asked for).
    else if (hasOther && !proven.has(operation) && answers.some(hasOwnWords))
      yield `${operation} has only values in \`given\` that a recorded answer is read as too`;
  }
  yield* lostProblems(subject, exchanges);
}
