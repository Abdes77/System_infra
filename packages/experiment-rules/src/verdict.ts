// What the figures of a test say now (rules section 3, Q43.703). The order of the steps is part of the rule.
import { fail, isAmount } from './check.ts';
import { HALVED_ERROR, WINNER_ERROR } from './constants.ts';
import type { GoalRules, Key, Lead, StageTotals, Verdict, VerdictInput } from './contract.ts';
import { checkGoal, leadAt } from './lead.ts';
import { isBrokenAt } from './split.ts';

const FN = 'verdictOf';
/** In the order in which equal leads and drops are told. */
const CHALLENGERS: readonly Key[] = ['b', 'c', 'd'];

/** [S4]: how many challengers the test began with, as far as `stages` shows it, or as many as are given. */
function challengersAtStart(stages: readonly StageTotals[], given: number): number {
  let hasB = false;
  let hasC = false;
  let hasD = false;
  for (let i = 0; i < stages.length; i += 1) {
    const { b = 0, c = 0, d = 0 } = (stages[i] as StageTotals).shares;
    if (!isAmount(b)) fail(FN, `stages[${i}].shares.b`);
    if (!isAmount(c)) fail(FN, `stages[${i}].shares.c`);
    if (!isAmount(d)) fail(FN, `stages[${i}].shares.d`);
    hasB ||= b > 0;
    hasC ||= c > 0;
    hasD ||= d > 0;
  }
  return Math.max(Number(hasB) + Number(hasC) + Number(hasD), given);
}

/** The first goal that shows `key` worse: 0 is the winner goal, `i + 1` is `guards[i]`. Null: none does. */
function worseBy(input: VerdictInput, key: Key, lead: Lead, guardError: number): number | null {
  if (lead.enough && lead.high < 0) return 0;
  const { guards } = input;
  for (let i = 0; i < guards.length; i += 1) {
    const { goal, stages } = guards[i] as VerdictInput['guards'][number];
    const guard = leadAt(FN, `guards[${i}].stages`, stages, goal, key, guardError);
    if (guard.enough && guard.high < 0) return i + 1;
  }
  return null;
}

/** Whether the winner's two leads, each in parts of its baseline, differ by more than the tolerance. */
function differ(goal: GoalRules, { lead, uncutLead }: Lead): boolean {
  if (goal.measure !== 'amount') return false;
  const apart = Math.abs(lead / goal.baseline - (uncutLead ?? 0) / (goal.uncutBaseline ?? 0));
  // Not "apart > tolerance": what is no number differs too.
  return !(apart <= goal.tolerance);
}

function checkInput({ goal, guards, days, minDays }: VerdictInput): void {
  checkGoal(FN, 'goal', goal);
  for (let i = 0; i < guards.length; i += 1) {
    checkGoal(FN, `guards[${i}].goal`, (guards[i] as VerdictInput['guards'][number]).goal);
  }
  if (!isAmount(days)) fail(FN, 'days');
  if (!isAmount(minDays)) fail(FN, 'minDays');
}

export function verdictOf(input: VerdictInput): Verdict {
  const { goal, guards, stages, challengers, uncut, drawnCounts, complete } = input;
  checkInput(input);
  for (let i = 0; i < drawnCounts.length; i += 1) {
    const { shares, counts } = drawnCounts[i] as VerdictInput['drawnCounts'][number];
    if (isBrokenAt(i, shares, counts)) {
      return { state: 'broken', winner: null, drop: [], leads: {}, leadsDiffer: false };
    }
  }

  const atStart = challengersAtStart(stages, challengers.length);
  const error = (input.watching ? HALVED_ERROR : WINNER_ERROR) / atStart;
  const guardError = HALVED_ERROR / (atStart * guards.length);
  const band = goal.tolerance * goal.baseline;
  const leads: Partial<Record<Key, Lead>> = {};
  const drop: { key: Key; goal: number }[] = [];
  let known = 0;
  let ahead: Key | null = null;
  let best: Lead | null = null;
  let areEqual = true;
  for (let i = 0; i < CHALLENGERS.length; i += 1) {
    const key = CHALLENGERS[i] as Key;
    if (!challengers.includes(key)) continue;
    known += 1;
    const lead = leadAt(FN, 'stages', stages, goal, key, error, uncut);
    // By name, because a changing one makes this the slowest line of all.
    if (key === 'b') leads.b = lead;
    else if (key === 'c') leads.c = lead;
    else leads.d = lead;
    const worse = worseBy(input, key, lead, guardError);
    if (worse !== null) {
      drop.push({ key, goal: worse });
      continue;
    }
    if (lead.enough && lead.low > 0 && (best === null || lead.lead > best.lead)) {
      ahead = key;
      best = lead;
    }
    if (!(lead.enough && lead.low > -band && lead.high < band)) areEqual = false;
  }
  // `a`, an unknown key or one named twice.
  if (known !== challengers.length) fail(FN, 'challengers');

  const open = complete ? 'undecided' : 'too_early';
  if (drop.length === known) {
    return { state: 'no_better', winner: null, drop, leads, leadsDiffer: false };
  }
  if (best !== null) {
    // The largest lead is chosen first and then checked: a second one does not take its place.
    const isProven =
      input.days >= input.minDays &&
      (goal.measure !== 'amount' || (best.uncutLead !== null && best.uncutLead >= 0));
    return isProven
      ? { state: 'winner', winner: ahead, drop, leads, leadsDiffer: differ(goal, best) }
      : { state: open, winner: null, drop, leads, leadsDiffer: false };
  }
  return {
    state: areEqual ? 'no_difference' : open,
    winner: null,
    drop,
    leads,
    leadsDiffer: false,
  };
}
