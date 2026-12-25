// The budgets of one account day (Q41.1316): one step for `keep_course` and `move_budget`, so that a
// campaign gets at most one new budget a day and the month's limit is used and not passed. Pure. The
// pace (`pace.ts`) holds raises and starts back and never asks for a cut.
import { pacing, splitBudget, totals } from '@erp/ads-signals';
import { mayRun, mostAccount, mostDaily, type PaceInput } from '../pace.ts';
import type { DayCampaign, DayDecision, DayInput, Finding } from './day.ts';
import { paramsOf } from './format.ts';
import { GAP_MS, instant, iso, paceAt } from './pace-sums.ts';
import { addDays, isMonday, judgeable, monthSoFar, seriesOf, soundRows } from './series.ts';
import type { PolicyKey } from './types.ts';

type Split = NonNullable<Parameters<typeof splitBudget>[2]>;
type Item = Parameters<typeof splitBudget>[0][number];

/** Settled days whose leads and clicks tell the weak campaigns from the strong ones. */
const FIGURE_DAYS = 28;
/** The largest amount `@erp/ads-signals` takes. */
const MOST_SPENDING = 1_000_000_000_000;
/** `splitBudget` over items without figures keeps their proportions; only their own bounds hold. */
const IN_PROPORTION: Split = { maxShift: 1, customerWeight: 0, weight: 0, floor: 0 };

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sumOf = <T>(list: readonly T[], amount: (one: T) => number): number =>
  list.reduce((sum, one) => sum + amount(one), 0);

/** A raise of this campaign was sent less than 48 hours ago, so the pace lets it rise no further yet. */
function raisedLately(pace: PaceInput, id: string): boolean {
  const at = pace.items.find((item) => item.id === id)?.lastRaiseAt ?? null;
  return at !== null && instant(pace.now, 'now') - instant(at, 'lastRaiseAt') < GAP_MS;
}

/** A campaign this step may change. */
interface Part {
  id: string;
  campaign: DayCampaign;
  before: number;
  /** The least it is asked to run at; above `before` only when the platform's smallest budget rose. */
  low: number;
  high: number;
  after: number;
}

/** The least a campaign can run at: a budget below the platform's smallest is kept, never asked for. */
const floorOf = ({ before, campaign }: Part): number => Math.min(before, campaign.smallestMinor);

/** Is the step from `before` to `after` at least 5 %? */
const isLarge = ({ before, after }: Part): boolean => Math.abs(after - before) * 20 >= before;

interface Strength {
  /** 0: for leads, without one. 1: for visits. 2: for leads, with some. */
  group: 0 | 1 | 2;
  /** Leads, or clicks for visits, per unit spent. */
  value: number;
}

function figuresOf(input: DayInput, campaign: DayCampaign) {
  const from = addDays(input.settledThrough, 1 - FIGURE_DAYS);
  const { id, days } = seriesOf(campaign.id, campaign.days, input, from);
  return totals({ id, days: soundRows(days) }, from, input.settledThrough);
}

/** The order in which campaigns are paused, the weakest first; they start again in the reverse one. */
function strengthOf(input: DayInput, campaign: DayCampaign): Strength {
  const { spendMinor, clicks, leads } = figuresOf(input, campaign);
  const hits = campaign.countsLeads ? leads : clicks;
  const group = campaign.countsLeads ? (leads > 0 ? 2 : 0) : 1;
  return { group, value: spendMinor > 0 ? hits / spendMinor : 0 };
}

/** The campaigns by strength. In a tie the smaller id goes first, whichever the direction. */
function ranked(
  input: DayInput,
  campaigns: readonly DayCampaign[],
  first: 'weakest' | 'strongest',
): DayCampaign[] {
  const sign = first === 'weakest' ? 1 : -1;
  return campaigns
    .map((campaign) => ({ campaign, ...strengthOf(input, campaign) }))
    .sort(
      (a, b) =>
        sign * (a.group - b.group || a.value - b.value) || byText(a.campaign.id, b.campaign.id),
    )
    .map(({ campaign }) => campaign);
}

/**
 * What each campaign runs at. For ours the pace says it too: what is in flight counts at the higher
 * amount, and a campaign that safety holds counts, so that its return changes no sum.
 */
function runningOf(input: DayInput): { amounts: Map<string, number>; known: boolean } {
  const items = new Map(input.pace.items.map((item) => [item.id, item]));
  const amounts = new Map<string, number>();
  let known = true;
  for (const { id, ours, active, dailyMinor } of input.campaigns) {
    const item = ours ? items.get(id) : undefined;
    if (!active && !item?.active) continue;
    if (dailyMinor === null) known = false;
    amounts.set(id, Math.max(dailyMinor ?? 0, item?.active ? item.dailyMinor : 0));
  }
  return { amounts, known };
}

/** What may be spent on each day that is left of the month; null when the month is not known. */
function dailyToFinish(input: DayInput): number | null {
  const month = monthSoFar(input);
  if (!month) return null;
  const { signal } = paramsOf(input.rules.rules.keep_course.rule);
  return pacing(
    { limitMinor: input.account.limitMinor, ...month, currentDailyMinor: 0 },
    signal as unknown as NonNullable<Parameters<typeof pacing>[1]>,
  ).dailyToFinishMinor;
}

/** Line 1 without the pace: the total for all campaigns that run. */
function totalOf(input: DayInput, present: number, course: Finding | undefined): number {
  const left = course?.holds ? dailyToFinish(input) : null;
  let total = present;
  if (left !== null && course?.vars.state === 'under') total = Math.max(present, left);
  if (left !== null && course?.vars.state === 'over') total = Math.min(present, left);
  return Math.min(total, input.account.fullDailyMinor);
}

/**
 * For the `_day` row (TADPS08b): the total of line 1, and how many campaigns that run have a budget
 * nobody knows. While one has, the total cannot be known.
 */
export function dayTotal(
  input: DayInput,
  findings: readonly Finding[],
): { total: number | null; unknown: number } {
  const { amounts } = runningOf(input);
  const unknown = input.campaigns.filter((c) => amounts.has(c.id) && c.dailyMinor === null).length;
  if (unknown > 0) return { total: null, unknown };
  const course = findings.find((finding) => finding.policyKey === 'keep_course');
  const present = sumOf([...amounts.values()], (minor) => minor);
  return { total: totalOf(input, present, course), unknown };
}

/**
 * The starts of this day, and the room that is kept for them and for those that come within 48 hours.
 * A start that fits neither now nor then keeps none, so the others can rise.
 */
function startsOf(
  input: DayInput,
  room: number,
  mayStart: boolean,
): { starts: DayCampaign[]; held: number } {
  let pace: PaceInput = input.pace;
  const running = new Set(pace.items.filter((item) => item.active).map((item) => item.id));
  const paused = input.campaigns.filter((c) => c.ours && !c.active && !running.has(c.id));
  // A start that waits was sent already: it comes when the pace lets it, whatever is decided today.
  const waiting = paused.filter((c) => c.startWaits);
  const own = paused.filter((c) => mayStart && !c.startWaits && c.pausedByCourse && !c.openChange);
  const now = instant(pace.now, 'now');
  const later = iso(Math.max(now, ...input.sums.map(({ at }) => instant(at, 'at') + GAP_MS)));

  const starts: DayCampaign[] = [];
  let held = 0;
  const strongest = [waiting, own].flatMap((list) => ranked(input, list, 'strongest'));
  for (const campaign of strongest) {
    const { id, startWaits } = campaign;
    // Nobody can keep room for a budget that is not known, and one of 0 needs none.
    const dailyMinor = campaign.dailyMinor ?? 0;
    if (dailyMinor === 0 || (!startWaits && held + dailyMinor > room)) continue;
    const fits = mayRun(pace, { id, dailyMinor });
    if (!fits && !mayRun(paceAt(pace, input.sums, later), { id, dailyMinor })) continue;
    held += dailyMinor;
    if (fits && !startWaits) starts.push(campaign);
    const item = { id, active: true, dailyMinor, lastRaiseAt: null };
    pace = { ...pace, items: [...pace.items.filter((each) => each.id !== id), item] };
  }
  return { starts, held };
}

/**
 * Line 5: whom the total has no room for, even at the smallest budgets. The weakest go until the rest
 * fits. One of them that is so small that it still fits beside the rest stays, or the next day would
 * start it again. One campaign always stays.
 */
function pausesOf(input: DayInput, parts: readonly Part[], goal: number): Set<string> {
  const floors = new Map(parts.map((part) => [part.id, floorOf(part)]));
  const floor = (id: string) => floors.get(id) as number;
  let needed = sumOf(parts, floorOf);
  const out: string[] = [];
  const weakest = ranked(
    input,
    parts.map((part) => part.campaign),
    'weakest',
  );
  for (const { id } of weakest.slice(0, -1)) {
    if (needed <= goal) break;
    needed -= floor(id);
    out.push(id);
  }
  const paused = new Set(out);
  for (const id of out.reverse()) {
    if (needed + floor(id) > goal) continue;
    needed += floor(id);
    paused.delete(id);
  }
  return paused;
}

const itemOf = (part: Part, figures = { clicks: 0, leads: 0, spendMinor: 0 }): Item => ({
  id: part.id,
  dailyMinor: part.after,
  minMinor: part.low,
  maxMinor: part.high,
  locked: false,
  customers: 0,
  ...figures,
});

function divide(parts: readonly Part[], items: Item[], total: number, params: Split): void {
  const amounts = new Map(splitBudget(items, total, params).map((b) => [b.id, b.dailyMinor]));
  for (const part of parts) part.after = amounts.get(part.id) ?? part.after;
}

/**
 * Line 3: in proportion to what they have, each between its bounds, in whole units. `othersPay`: a
 * campaign may be cut so that another one reaches the platform's smallest budget.
 */
function scale(parts: readonly Part[], goal: number, othersPay: boolean): void {
  // A new rate can lift the platform's smallest budget above what a campaign has. It gets the smallest
  // when all can have theirs and the step is one that is made; else it stays where it is.
  const lifted = parts.filter(({ before, high, campaign: { smallestMinor } }) => {
    return smallestMinor > before && smallestMinor <= high && smallestMinor * 20 >= before * 21;
  });
  // Without `othersPay` the lift waits for its room as a raise does, and nobody is cut for it.
  const needed = sumOf(parts, (part) => (othersPay ? part.low : Math.max(part.low, part.before)));
  const more = sumOf(lifted, (part) => part.campaign.smallestMinor - part.before);
  if (needed + more <= goal) for (const part of lifted) part.low = part.campaign.smallestMinor;
  divide(
    parts,
    parts.map((part) => itemOf(part)),
    goal,
    IN_PROPORTION,
  );
}

/** Line 4: Monday's move, among the campaigns for leads and within what line 3 gave them together. */
function move(input: DayInput, parts: readonly Part[], params: Split): void {
  const forLeads = parts.filter((part) => part.campaign.countsLeads);
  const figures = forLeads.map((part) => figuresOf(input, part.campaign));
  // Four weeks of spending can be more than `splitBudget` takes; only its proportions count there.
  const unit = Math.ceil(Math.max(1, ...figures.map((f) => f.spendMinor)) / MOST_SPENDING);
  const items = forLeads.map((part, i) => {
    const { clicks, leads, spendMinor } = figures[i] as (typeof figures)[number];
    return itemOf(part, { clicks, leads, spendMinor: Math.ceil(spendMinor / unit) });
  });
  const total = sumOf(forLeads, (part) => part.after);
  divide(forLeads, items, total, params);
}

/** The part with the largest amount, the smaller id in a tie. */
const largest = (parts: readonly Part[], amount: (part: Part) => number): Part | undefined =>
  parts
    .filter((part) => amount(part) > 0)
    .sort((a, b) => amount(b) - amount(a) || byText(a.id, b.id))[0];

/**
 * Line 6: a change below 5 % is not made, but for a cut on a day that `mustCut`. Then the largest raise
 * is lowered until the sum is at most `goal` again. And the other way round: a cut that paid for a
 * raise that is not made is not made either, or a campaign would lose money that nobody gets.
 */
function settle(parts: readonly Part[], goal: number, mustCut: boolean): void {
  const planned = sumOf(parts, (part) => part.after);
  const raise = (part: Part) => part.after - part.before;
  const cut = (part: Part) => part.before - part.after;
  // Each round takes a change back in part or as a whole, so the rounds come to an end.
  for (;;) {
    for (const part of parts) {
      const isMade = cut(part) > 0 ? mustCut || isLarge(part) : isLarge(part);
      const isTooSmall = raise(part) > 0 && part.after < part.campaign.smallestMinor;
      if (!isMade || isTooSmall) part.after = part.before;
    }
    const sum = sumOf(parts, (part) => part.after);
    if (sum > goal) {
      const part = largest(parts, raise);
      if (!part) return;
      part.after -= Math.min(raise(part), sum - goal);
    } else {
      const part = largest(parts, cut);
      if (sum >= planned || !part) return;
      part.after += Math.min(cut(part), planned - sum);
    }
  }
}

/** Pauses and cuts first, then raises and starts, then what changes nothing; by rule, then id. */
function inOrder(rows: readonly DayDecision[]): DayDecision[] {
  const rank = (row: DayDecision) => (row.proposal ? (isLowering(row) ? 0 : 1) : 2);
  return [...rows].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      // `keep_course` stands before `move_budget`, in the rules and in the alphabet.
      byText(a.policyKey, b.policyKey) ||
      byText(a.subjectId, b.subjectId),
  );
}

function isLowering({ proposal }: DayDecision): boolean {
  if (proposal?.do === 'set_budget') return proposal.toMinor < proposal.fromMinor;
  return proposal?.do === 'pause';
}

/**
 * The parameters of Monday's move, or null when they are none. No finding tells: the signal of
 * `move_budget` is asked here for the first time.
 */
function splitParams(input: DayInput): Split | null {
  const params = paramsOf(input.rules.rules.move_budget.rule).signal as unknown as Split;
  try {
    splitBudget([], 0, params);
    return params;
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

/**
 * Lines 1 to 6 of Q41.1316 for one account day, without the bound of a day (`fitChanges`). `findings`
 * are those of `keep_course` and `move_budget`; it is asked on every day, also without one.
 */
export function planBudgets(input: DayInput, findings: readonly Finding[]): DayDecision[] {
  const { on, rules } = input.rules;
  if (!on) return [];
  const found = (key: PolicyKey) =>
    rules[key].enabled ? findings.find((finding) => finding.policyKey === key) : undefined;
  const follows = rules.keep_course.enabled;
  const course = found('keep_course');
  const isOver = course?.vars.state === 'over';
  const { amounts, known } = runningOf(input);
  const moves = isMonday(input.day) && found('move_budget')?.holds === true && !isOver;
  const params = moves ? splitParams(input) : null;
  /** The rule the budgets of the day go by; null: none of the two decides anything today. */
  const basis = params && known ? 'move_budget' : follows ? 'keep_course' : null;

  const present = sumOf([...amounts.values()], (minor) => minor);
  const total = totalOf(input, present, course);
  const rows: DayDecision[] = [];
  const add = (
    row: Pick<DayDecision, 'policyKey' | 'subjectId' | 'outcome' | 'proposal'>,
    before: number,
    after: number,
    alarm: DayDecision['alarm'] = null,
  ) => {
    const state = String(course?.vars.state ?? 'unknown');
    const ratio = Number(course?.vars.ratio ?? Number.NaN);
    const figures = { state, ratio: Number.isNaN(ratio) ? 'unknown' : ratio, total, before, after };
    rows.push({ ...row, refresh: null, alarm, figures });
  };
  if (moves && !params) {
    const row = { policyKey: 'move_budget', subjectId: input.accountId } as const;
    add({ ...row, outcome: 'bad_input', proposal: null }, present, present);
  }
  if (!basis) return rows;

  // Line 2: what may be changed; the rest is locked and comes off the total first.
  const minAgeDays = paramsOf(rules.move_budget.rule).own.minAgeDays as number;
  const parts = judgeable(input, 'campaign', minAgeDays).flatMap(({ campaign }): Part[] => {
    const { id, dailyMinor: before } = campaign;
    if (before === null) return [];
    const most = known && !isOver ? mostDaily(input.pace, id) : before;
    // One that cannot reach the platform's smallest budget keeps what it has; the others share the rest.
    const high = most < campaign.smallestMinor ? before : most;
    const part = { id, campaign, before, low: before, high, after: before };
    return [{ ...part, low: floorOf(part) }];
  });
  const mine = new Set(parts.map((part) => part.id));
  const have = sumOf(parts, (part) => part.before);
  const oursLocked = sumOf(input.pace.items, (item) =>
    item.active && !mine.has(item.id) ? item.dailyMinor : 0,
  );
  const mayGrowTo = Math.max(have, mostAccount(input.pace) - oursLocked);
  const most = Math.min(total - (present - have), known ? mayGrowTo : have);
  // An unknown budget lets nothing rise or start, so no room is kept.
  const { starts, held } = known
    ? startsOf(input, total - present, follows)
    : { starts: [], held: 0 };
  // Room for a start is taken from the raises and never asks for a cut.
  const goal = most > have ? Math.max(have, most - held) : most;

  // Line 5. A rule that is off pauses nothing: nobody would start the campaign again.
  const paused = follows ? pausesOf(input, parts, goal) : new Set<string>();
  const kept = parts.filter((part) => !paused.has(part.id));
  const least = sumOf(kept, floorOf);
  if (least > goal) for (const part of kept) part.after = floorOf(part);
  else {
    // The others pay for a lift only while the sum stands still. In state `under` it is on its way up:
    // the next room would give the cut back. And a raise of the last 48 hours is not taken back for it.
    const isUnder = course?.vars.state === 'under';
    scale(kept, goal, !isUnder && !kept.some((part) => raisedLately(input.pace, part.id)));
    if (basis === 'move_budget' && params) move(input, kept, params);
  }
  settle(kept, Math.max(goal, least), isOver || goal < have);

  for (const part of parts) {
    const { id, before, after } = part;
    if (paused.has(id)) {
      const proposal = { do: 'pause', level: 'campaign', objectId: id } as const;
      add({ policyKey: 'keep_course', subjectId: id, outcome: 'change', proposal }, before, 0);
    } else if (after !== before) {
      const amount = { fromMinor: before, toMinor: after };
      const proposal = { do: 'set_budget', campaignId: id, ...amount } as const;
      add({ policyKey: basis, subjectId: id, outcome: 'change', proposal }, before, after);
    }
  }
  for (const { id, dailyMinor } of starts) {
    const proposal = { do: 'start', campaignId: id } as const;
    const row = { policyKey: 'keep_course', subjectId: id, outcome: 'change', proposal } as const;
    add(row, 0, dailyMinor ?? 0);
  }
  // Too much would run all the same: the last campaign, or what this step may not change.
  const runs = present - have + sumOf(kept, (part) => part.after) + sumOf(starts, startAmount);
  const oursRun = input.campaigns.some((campaign) => campaign.ours && amounts.has(campaign.id));
  if (runs > total && oursRun) {
    const row = { policyKey: follows ? 'keep_course' : basis, subjectId: input.accountId } as const;
    add({ ...row, outcome: 'noted', proposal: null }, present, runs, 'rule_note');
  }
  return inOrder(rows);
}

const startAmount = ({ dailyMinor }: DayCampaign): number => dailyMinor ?? 0;

/**
 * At most `room` of the changes (Q41.1322): pauses and cuts first. A raise or a start is only taken
 * when every cut is, so it never spends what a cut that waits for tomorrow would have paid.
 */
export function fitChanges(
  _input: DayInput,
  decisions: readonly DayDecision[],
  room: number,
): DayDecision[] {
  const changes = decisions.filter((row) => row.proposal);
  const cuts = changes.filter(isLowering);
  const others = changes.filter((row) => !isLowering(row));
  const places = Math.max(0, room);
  const taken = new Set([
    ...cuts.slice(0, places),
    ...others.slice(0, Math.max(0, places - cuts.length)),
  ]);
  const step = ({ figures }: DayDecision) => Number(figures.after) - Number(figures.before);
  const left = sumOf(
    changes.filter((row) => !taken.has(row)),
    step,
  );
  return decisions.flatMap((row) => {
    if (row.proposal) return taken.has(row) ? [row] : [];
    if (row.outcome !== 'noted' || left === 0) return [row];
    // What will run is said without the changes that are left out.
    return [{ ...row, figures: { ...row.figures, after: Number(row.figures.after) - left } }];
  });
}
