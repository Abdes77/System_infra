// When the AI may ask about a subject, when an answer may become a test, and what is chosen once a
// day (track TAB4). The two rules are pure: they decide on the facts of one subject and on `now`,
// and no other place says when. Choosing is called by the runner of the proposals alone, never by the
// fleet tick: that also runs where there is no model, and would write rows nobody asks.
import { platformApi } from '@erp/db';
import type { Json } from '@erp/experiments';
import { proposalHash, type TestKind, testKinds, unstorableText } from '@erp/server/experiments';
import { claimSlot } from '../../fleet/cursors.ts';
import { dayOf } from '../../fleet/tick.ts';
import { answerOf, reportFailure } from '../walk.ts';
import { DAY_MS, type Proposal, type ProposalHome, type ProposalSubject } from './home.ts';

/** The most that is chosen on a UTC day, all kinds together. */
const MOST_A_DAY = 5;
const MOST_SUBJECT = 200;

/** No question beside one of these; a subject has at most one. */
const UNANSWERED: ReadonlySet<Proposal['state']> = new Set(['due', 'asking', 'written', 'waits']);
/** A row closed with one of these was no question. */
const NOT_A_QUESTION: readonly string[] = ['amount_used', 'not_asked'];

/** What is known of one subject. */
export interface SubjectFacts {
  /** Testing is switched off, for all, the kind or the tenant. */
  off: boolean;
  /** A test of it is `running`, `waits` or is `watching`. */
  open: boolean;
  /** When a test of it last went back. */
  returnedAt: Date | null;
  proposals: readonly Pick<Proposal, 'id' | 'state' | 'codes' | 'askedAt'>[];
}

/** Why not; null: it may. */
export type NotNow = null | 'off' | 'open_test' | 'unanswered' | 'rests';

export async function factsOf(
  home: ProposalHome,
  kind: string,
  subject: string,
): Promise<SubjectFacts> {
  const tenantId = home.read.scope === 'tenant' ? home.read.tenantId : null;
  const [off, tests, proposals] = await Promise.all([
    platformApi('admin').experiment_off(kind, tenantId),
    home.testsOf(kind, subject),
    home.of(kind, subject),
  ]);
  return { off, open: tests.open, returnedAt: tests.returnedAt, proposals };
}

/** Whether less than `ms` went by since `at`: at the border a rest is over. */
const within = (at: Date | null, ms: number, now: Date): boolean =>
  at !== null && now.getTime() - at.getTime() < ms;

/** The proposals that were a question to the model, with the time it was asked. */
const questionsOf = (facts: SubjectFacts) =>
  facts.proposals.filter((p) => !p.codes.some((code) => NOT_A_QUESTION.includes(code)));

const before = (facts: SubjectFacts, not: string | undefined): NotNow => {
  if (facts.off) return 'off';
  if (facts.open) return 'open_test';
  const beside = facts.proposals.some((p) => p.id !== not && UNANSWERED.has(p.state));
  return beside ? 'unanswered' : null;
};

/**
 * Before a question. `claimed`: the id of the `due` row the runner is about to claim, which must not
 * refuse itself.
 */
export function mayAsk(facts: SubjectFacts, now: Date, claimed?: string): NotNow {
  const stop = before(facts, claimed);
  if (stop) return stop;
  const rests =
    within(facts.returnedAt, 30 * DAY_MS, now) ||
    questionsOf(facts).some((p) => {
      if (p.codes.includes('unavailable')) return within(p.askedAt, DAY_MS, now);
      const tooFew = p.state === 'too_few' || p.codes.includes('too_few');
      return within(p.askedAt, (tooFew ? 30 : 7) * DAY_MS, now);
    });
  return rests ? 'rests' : null;
}

/**
 * Before a proposal becomes a test, by the AI or by staff. It never looks at the proposal itself:
 * the rests after a question and after `too_few` come from that very one.
 */
export function mayEnter(facts: SubjectFacts, proposalId: string, now: Date): NotNow {
  const stop = before(facts, proposalId);
  if (stop) return stop;
  return within(facts.returnedAt, 30 * DAY_MS, now) ? 'rests' : null;
}

/** A kind the AI writes versions of in this home. Automations are written by parts 41 and 44. */
export const proposes = (home: Pick<ProposalHome, 'scope'>, kind: TestKind): boolean =>
  kind.propose !== undefined && kind.scope === home.scope && kind.family !== 'automation';

/** A failure by a code and the kind: a subject may name what a log must not hold. */
const report = (error: unknown, kind: TestKind): void => {
  reportFailure(error, 'choose', ` for the kind ${kind.key}`);
};
/** An error of our own that a report names by its code. */
export const fault = (code: string) => Object.assign(new Error(code), { code });

const storable = (subject: unknown): subject is string =>
  typeof subject === 'string' &&
  subject !== '' &&
  [...subject].length <= MOST_SUBJECT &&
  !unstorableText(subject);

/** What a kind wants asked and may be, the longest not asked first. */
interface Turn {
  kind: TestKind;
  /** When any of its subjects was last asked about. */
  last: number;
  due: string[];
}

/** By time, never asked (`-Infinity`) first. */
const earlier = (a: number, b: number): number => (a < b ? -1 : a > b ? 1 : 0);

async function turnOf(home: ProposalHome, kind: TestKind, now: Date): Promise<Turn | null> {
  let listed: unknown;
  try {
    listed = await answerOf(Promise.resolve().then(() => kind.propose?.subjects(home.read)));
    if (!Array.isArray(listed)) throw fault('bad_answer');
  } catch (error) {
    report(error, kind);
    return null;
  }
  let last = -Infinity;
  const due: { subject: string; last: number }[] = [];
  for (const subject of new Set<unknown>(listed as unknown[])) {
    if (!storable(subject)) {
      report(fault('bad_subject'), kind);
      continue;
    }
    const facts = await factsOf(home, kind.key, subject);
    const asked = Math.max(
      -Infinity,
      ...questionsOf(facts).flatMap((p) => (p.askedAt ? [p.askedAt.getTime()] : [])),
    );
    last = Math.max(last, asked);
    if (mayAsk(facts, now) === null) due.push({ subject, last: asked });
  }
  // A stable sort: among equals the kind's own order, the most promising first.
  due.sort((a, b) => earlier(a.last, b.last));
  return { kind, last, due: due.map((d) => d.subject) };
}

/** What a question is about: the version in use and the figures. */
export interface Known {
  inUse: { ref: string; content: Json };
  facts: Json;
}

/**
 * What the kind says of the subject; null when nothing is in use. Throws what the kind throws, when
 * it is silent, and when what is in use is no JSON.
 */
export async function knownOf(
  home: ProposalHome,
  kind: TestKind,
  subject: string,
): Promise<Known | null> {
  const inUse = await answerOf(Promise.resolve().then(() => kind.current(home.read, subject)));
  if (!inUse) return null;
  // Throws for what is no JSON: here it costs nothing, after the answer it would cost the answer.
  proposalHash(inUse.content);
  const facts = await answerOf(
    Promise.resolve().then(() => kind.propose?.facts(home.read, subject)),
  );
  return { inUse, facts: facts ?? null };
}

/** Whether the kind has something in use and figures for the subject. */
async function canBeAsked(home: ProposalHome, kind: TestKind, subject: string): Promise<boolean> {
  try {
    return (await knownOf(home, kind, subject)) !== null;
  } catch (error) {
    report(error, kind);
    return false;
  }
}

/**
 * Takes the kind's next subject that can be asked about; null when none is left. The next one is of
 * the same kind: were the turn given away, a kind whose first subject is broken for good would lose
 * it on every day whose places the other kinds fill.
 */
async function nextOf(home: ProposalHome, { kind, due }: Turn): Promise<string | null> {
  for (let subject = due.shift(); subject !== undefined; subject = due.shift()) {
    if (await canBeAsked(home, kind, subject)) return subject;
  }
  return null;
}

/**
 * At most `most` subjects worth a question: the kinds in turn, beginning with the one asked the
 * longest ago. A subject that cannot be asked about is passed by for the next one, else it would
 * stay never asked and come first every day.
 */
export async function chooseSubjects(
  home: ProposalHome,
  kinds: readonly TestKind[],
  now: Date,
  most: number,
): Promise<ProposalSubject[]> {
  const turns: Turn[] = [];
  if (most <= 0) return [];
  for (const kind of kinds) {
    if (!proposes(home, kind)) continue;
    const turn = await turnOf(home, kind, now);
    if (turn) turns.push(turn);
  }
  turns.sort((a, b) => earlier(a.last, b.last) || (a.kind.key < b.kind.key ? -1 : 1));

  const chosen: ProposalSubject[] = [];
  let left = turns;
  while (left.length > 0) {
    const again: Turn[] = [];
    for (const turn of left) {
      if (chosen.length >= most) return chosen;
      const subject = await nextOf(home, turn);
      if (subject === null) continue;
      chosen.push({ kind: turn.kind.key, subject });
      again.push(turn);
    }
    left = again;
  }
  return chosen;
}

/**
 * The choice of the day: once per UTC day, however often and by however many it is called; answers
 * how many `due` rows it wrote. A process that dies after it took the day costs that day's choice.
 */
export async function chooseToday(
  home: ProposalHome,
  now: Date,
  { cursorPrefix = 'fleet' }: { cursorPrefix?: string } = {},
): Promise<number> {
  const kinds = testKinds().filter((kind) => proposes(home, kind));
  if (kinds.length === 0) return 0;
  const day = dayOf(now);
  if (!(await claimSlot(`${cursorPrefix}.experiment-proposals`, day))) return 0;
  const room = MOST_A_DAY - (await home.chosenOn(day));
  if (room <= 0) return 0;
  const chosen = await chooseSubjects(home, kinds, now, room);
  return chosen.length === 0 ? 0 : home.addDue(chosen, now);
}
