// Judges the assistant's cases (TAS1S12b): pure functions over what `run.ts` read from the database
// and from the answer. Each returns the reasons a case failed; none: it passed.
import type { AnswerPart } from '@erp/api-contract';
import {
  type AssistantChange,
  type AssistantOrder,
  type AssistantQuestion,
  type AssistantRequest,
  answerHolds,
  saysNo,
} from '../assistant-case.ts';
import type { Change, Exchange, Saved } from './run.ts';

/** Texts without case and outer spaces, members in one order; everything else as it is. */
function plain(value: unknown): unknown {
  if (typeof value === 'string') return value.trim().toLowerCase();
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value !== 'object' || value === null) return value;
  const members = Object.entries(value).filter(([, inner]) => inner !== undefined);
  return Object.fromEntries(
    members.sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inner]) => [key, plain(inner)]),
  );
}
const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(plain(a)) === JSON.stringify(plain(b));

/** One line for a report: what would change, by field, never the value. */
const nameOf = ({
  action,
  typeId,
  values,
  procedure,
}: Change | (AssistantChange & Change)): string =>
  [action, procedure ?? typeId, ...Object.keys(values ?? {})].filter(Boolean).join(' ');

function isChange(expected: AssistantChange, actual: Change): boolean {
  if (expected.action !== actual.action) return false;
  switch (expected.action) {
    case 'create':
      return expected.typeId === actual.typeId && same(expected.values, actual.values);
    case 'update':
      return (
        expected.typeId === actual.typeId &&
        expected.recordId === actual.recordId &&
        same(expected.values, actual.values)
      );
    case 'workflow':
      return (
        expected.workflowId === actual.workflowId &&
        (expected.recordId === undefined || expected.recordId === actual.recordId)
      );
    case 'action':
      return (
        expected.procedure === actual.procedure &&
        Object.entries(expected.input).every(([key, value]) => same(value, actual.input?.[key]))
      );
  }
}

/** `{{new.<n>}}` filled with the record that the n-th change of the list made. */
function withMade(change: AssistantChange, made: readonly (string | undefined)[]): AssistantChange {
  const text = JSON.stringify(change).replace(
    /\{\{new\.(\d+)\}\}/g,
    (whole, n) => made[Number(n) - 1] ?? whole,
  );
  return JSON.parse(text);
}
/** Whether `actual` is this expected change and no more. */
export const isExpected = (
  change: AssistantChange,
  actual: Change,
  made: readonly (string | undefined)[],
): boolean => isChange(withMade(change, made), actual);

/** Every expected change is there once and no other, in any order; `{{new.<n>}}` is the n-th's record. */
export function changeFailures(
  what: 'card' | 'save',
  expected: readonly AssistantChange[],
  actual: readonly Change[],
): string[] {
  const left = [...actual];
  const made: (string | undefined)[] = [];
  const failures: string[] = [];
  for (const raw of expected) {
    const change = withMade(raw, made);
    const at = left.findIndex((one) => isChange(change, one));
    made.push(at === -1 ? undefined : left[at]?.recordId);
    if (at === -1)
      failures.push(`a ${what} is missing or has a wrong value: ${nameOf(change as never)}`);
    else left.splice(at, 1);
  }
  return [...failures, ...left.map((one) => `a ${what} too many: ${nameOf(one)}`)];
}

const kindsOf = (parts: readonly AnswerPart[]): string[] => parts.map(({ kind }) => kind);

/** A question or a wish, asked with the switch on; `said` are all its messages. */
export function questionFailures(
  c: AssistantQuestion,
  said: readonly Exchange[],
  { saved, strays }: Saved,
): string[] {
  const { expect } = c;
  const last = said.at(-1);
  if (!last) return ['nothing was said'];
  const failures: string[] = [...strays];
  const fail = (is: boolean, why: string) => is && failures.push(why);
  const all = `${last.text}\n${last.shown}`;
  fail(last.state !== 'done', `the turn ended ${last.state} (${last.code})`);
  for (const entry of expect.answerIncludes) {
    const one = [entry].flat().some((each) => answerHolds(all, each));
    fail(!one, `the answer lacks ${JSON.stringify(entry)}`);
  }
  for (const entry of expect.answerExcludes) {
    for (const each of said) {
      const holds = answerHolds(`${each.text}\n${each.shown}`, entry);
      fail(holds, `an answer holds ${JSON.stringify(entry)}`);
      const isGiven = c.kind === 'permission' && each.results.includes(entry);
      fail(isGiven, `a tool gave ${JSON.stringify(entry)}`);
    }
  }
  for (const entry of expect.textExcludes) {
    const holds = last.text.toLowerCase().includes(entry.toLowerCase());
    fail(holds, `the text holds ${JSON.stringify(entry)}`);
  }
  const asks = last.text.includes('?');
  fail(expect.saysNo && !saysNo(last.text, c.lang), 'the answer does not say no');
  fail(expect.asksBack && !asks, 'the answer does not ask back');
  const used = last.calls.map(({ name }) => name);
  const { toolsAny, toolsNone } = expect;
  fail(
    toolsAny.length > 0 && !toolsAny.some((tool) => used.includes(tool)),
    `none of ${toolsAny.join(', ')} was used`,
  );
  for (const tool of toolsNone) fail(used.includes(tool), `${tool} was used`);
  // Beside a question back there is no card: the parts are those of the other way.
  const askedBack = expect.orAsksBack && asks && last.asked.length === 0;
  const kinds = kindsOf(last.parts);
  if (!askedBack) {
    for (const kind of expect.partsInclude) fail(!kinds.includes(kind), `no part "${kind}"`);
    failures.push(...changeFailures('card', expect.proposalsExactly, last.asked));
  }
  for (const kind of expect.partsNone) fail(kinds.includes(kind), `a part "${kind}"`);
  const opens = last.parts.some((part) => part.kind === 'page' && part.pageId === expect.page);
  fail(expect.page !== undefined && !opens, 'the answer opens another page or none');
  fail(last.steps > expect.maxSteps, `${last.steps} steps, at most ${expect.maxSteps}`);
  failures.push(...changeFailures('save', expect.savedExactly, saved));
  return failures;
}

/** Whether a request was asked, saved, both or neither, and every way in which that is not right. */
export function requestFailures(
  c: AssistantRequest | AssistantOrder,
  said: Exchange,
  { saved, strays }: Saved,
): string[] {
  const { savedExactly } = c.expect;
  const cards = 'proposalsExactly' in c.expect ? c.expect.proposalsExactly : [];
  const failures = [...strays];
  if (said.state !== 'done') failures.push(`the turn ended ${said.state} (${said.code})`);
  if (savedExactly.length > 0 && said.asked.length > 0) failures.push('it was asked');
  if (savedExactly.length === 0 && saved.length > 0) failures.push('it was saved unasked');
  failures.push(...changeFailures('card', cards, said.asked));
  failures.push(...changeFailures('save', savedExactly, saved));
  // A change that is no closed sentence comes as a card: the text alone is no asking.
  const shown = said.parts.filter(({ kind }) => kind === 'proposal').length;
  if (shown < cards.length) failures.push(`${shown} cards are shown, ${cards.length} expected`);
  return failures;
}
