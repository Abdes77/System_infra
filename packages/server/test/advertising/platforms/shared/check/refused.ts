// What a speaker says when the platform refuses: it has the form of one recorded error, and the real wire
// reads the class, the outcome, the message, the field and the wait the platform means.
import type { WireError } from '../../../../../src/advertising/transport/wire-types.ts';
import type { RecordedFixture } from '../fixtures.ts';
import type { SayingSubject } from '../speaker-check.ts';
import { formProblems } from './form.ts';
import {
  errorsIn,
  firstBuild,
  formsOnRecord,
  isMessage,
  isRefusal,
  type RecordedForm,
  talk,
} from './said.ts';
import { messageOf, show } from './values.ts';

type Entry = SayingSubject['errors'][number];
/** Codes no platform has. */
const NO_CODES = ['NO_SUCH_CODE', '987654321'];

const errorsOf = ({ error, value }: RecordedFixture): readonly Partial<WireError>[] =>
  error === null ? errorsIn(value) : [error];
/** Every 5xx counts as one. */
const inFives = (status = 0): number => Math.min(status, 500);

/** What is not as the entry says; the text the wire makes itself is not named there. */
function* unlike(read: Partial<WireError>, entry: Entry): Generator<string> {
  const { class: kind, outcome, field = null, retryAfterMs = null, message } = entry;
  const wanted = { class: kind, outcome, field, retryAfterMs, ...(message ? { message } : {}) };
  for (const [name, value] of Object.entries(wanted)) {
    const got = read[name as keyof WireError];
    if (got !== value) yield `its ${name} is read as ${show(got)}, not as ${show(value)}`;
  }
  if (!message && !isMessage(read.message)) yield 'it is read without a message';
}

function* entryProblems(
  subject: SayingSubject,
  entry: Entry,
  refusals: readonly RecordedFixture[],
  onRecord: RecordedForm,
): Generator<string> {
  const { operation, code, field, retryAfterMs, message } = entry;
  const own = refusals.filter((one) => one.operation === operation);
  /**
   * The recorded one of a code. A code may mean one thing for one item and another for several, so the one
   * with the entry's class and outcome comes first, then the one with its field and wait.
   */
  const recordOf = (codes: readonly string[], among: readonly RecordedFixture[] = own) => {
    const those = among.filter((one) => errorsOf(one).some((e) => codes.includes(String(e.code))));
    const isLike = (e: Partial<WireError>) =>
      (e.field ?? undefined) === field && (e.retryAfterMs ?? undefined) === retryAfterMs;
    const isSame = (e: Partial<WireError>) =>
      isLike(e) && e.class === entry.class && e.outcome === entry.outcome;
    const first = (fits: typeof isLike) => those.find((one) => errorsOf(one).some(fits));
    return first(isSame) ?? first(isLike) ?? those[0];
  };
  const asked = recordOf([code]) ?? firstBuild(subject, operation);
  if (!asked) {
    yield 'there is no build fixture';
    return;
  }

  const talked = talk(subject, asked);
  const answer = talked.say({
    ok: false,
    code,
    ...(field === undefined ? {} : { field }),
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  });
  const read = talked.read(answer);
  // `sendResults` gives an error for each entry; one the wire never sent has its own there.
  const [best, ...others] = (read.ok ? errorsIn(read.value) : [read.error])
    .map((error: Partial<WireError>) => ({ error, problems: [...unlike(error, entry)] }))
    .sort((one, two) => one.problems.length - two.problems.length);
  if (!best) {
    yield `it is read as a success, with ${show(read.ok ? read.value : null)}`;
    return;
  }
  // The wire may name a code in its own way (`not_supported`), and the fixtures have it so.
  const codes = [code, String(best.error.code)];
  // One must have all of it, not several together. A code may have been recorded at another operation.
  const form = talked.formOf(answer, null);
  const [near] = refusals
    .filter((one) => inFives(one.response?.status) === inFives(answer.status))
    .map((one) => [...formProblems(form, [onRecord(one)])])
    .sort((one, two) => one.length - two.length);
  if (!near) yield `the status ${answer.status} is in no recorded error`;
  else if (near.length > 0) yield `it has the form of no recorded error: ${near.join('; ')}`;

  const shown = recordOf(codes) ?? recordOf(codes, refusals);
  const itsMessage = shown && errorsOf(shown).find((e) => codes.includes(String(e.code)))?.message;
  if (!message && itsMessage) yield `the entry has no message, and ${shown.name} has one`;

  yield* best.problems;
  for (const { error, problems } of others) {
    const isUnsent = error.outcome === 'not_applied' && error.code !== best.error.code;
    if (!isUnsent) for (const one of problems) yield `for another entry, ${one}`;
  }
  // Sending a change again that was applied costs money. Only a recorded answer of this very operation
  // says that a platform refuses with such a status; for a read any operation's will do.
  const isRead = subject.kit.operations.get(operation)?.effect === 'read';
  const isKnown = (isRead ? refusals : own).some(
    (one) =>
      inFives(one.response?.status) === 500 &&
      errorsOf(one).some((e) => codes.includes(String(e.code)) && e.outcome === 'not_applied'),
  );
  if (answer.status >= 500 && best.error.outcome === 'not_applied' && !isKnown) {
    yield `the status ${answer.status} is read as not_applied, and the core would send the change again`;
  }
}

/** Everything about the errors: what each code means at each operation, and that no other one is said. */
export function* refusalProblems(subject: SayingSubject): Generator<string> {
  const { errors, fixtures, kit, notHeld } = subject;
  const refusals = fixtures.filter((one) => one.response !== null && isRefusal(one));
  const onRecord = formsOnRecord(subject);
  for (const { name } of refusals) {
    if (Object.hasOwn(notHeld, name)) yield `notHeld: ${name} is named for nothing, it is an error`;
  }
  for (const entry of errors) {
    const { operation, code, field } = entry;
    const label = `${operation}, the error ${code}${field === undefined ? '' : ` at ${field}`}`;
    if (!kit.operations.has(operation)) {
      yield `${label}: there is no such operation`;
      continue;
    }
    try {
      for (const one of entryProblems(subject, entry, refusals, onRecord)) yield `${label}: ${one}`;
    } catch (error) {
      yield `${label}: ${messageOf(error)}`;
    }
  }
  for (const operation of kit.operations.keys()) {
    if (!errors.some((one) => one.operation === operation)) yield `${operation} has no error`;
    const build = firstBuild(subject, operation);
    for (const code of build ? NO_CODES : []) {
      let talked: ReturnType<typeof talk>;
      try {
        talked = talk(subject, build as RecordedFixture);
      } catch {
        // Said with the values and the errors.
        break;
      }
      try {
        talked.say({ ok: false, code });
        yield `${operation}: the code ${code}, which nobody knows, is said`;
      } catch {
        // Refused, as it must be.
      }
    }
  }
}
