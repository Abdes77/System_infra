// The whole decision of one account day (Q41.1315, Q41.1321, Q41.1322, Q41.1326): the parts put
// together in one order, with the bound of a day and the `_day` row that says what happened. Pure: no
// clock and no chance, and the input is sorted first, so equal inputs give equal bytes. The mode of the
// account is not asked here: the journal makes a proposal where it asks for one (Q41.1323).
import type { DayPoint } from '@erp/ads-signals';
import { dayTotal, fitChanges, planBudgets } from './budget.ts';
import type { DayDecision, DayInput, Finding, Outcome } from './day.ts';
import { findingsOf } from './findings.ts';
import { paramsOf } from './format.ts';
import { planPauses } from './pause.ts';
import { figuresMissing } from './series.ts';
import { planTerms } from './terms.ts';
import { POLICY_KEYS, type PolicyKey } from './types.ts';

/** The most changes of one account on one day (Q41.1322). */
export const MAX_CHANGES = 20;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sortedBy = <T>(list: readonly T[], text: (one: T) => string): T[] =>
  [...list].sort((a, b) => byText(text(a), text(b)));
const byId = <T extends { id: string }>(list: readonly T[]): T[] => sortedBy(list, (one) => one.id);

/** The same input in one order, whatever order it was read in; what was given is not touched. */
function inOneOrder(input: DayInput): DayInput {
  const rows = (days: readonly DayPoint[]) =>
    sortedBy(days, (row) =>
      String([
        row.day,
        row.spendMinor,
        row.impressions,
        row.clicks,
        row.leads,
        row.customers,
        row.valueMinor,
      ]),
    );
  const read = <O extends { id: string; days: readonly DayPoint[] }>(list: readonly O[]): O[] =>
    byId(list).map((object) => ({ ...object, days: rows(object.days) }));
  const { account, pace, terms } = input;
  return {
    ...input,
    readDays: [...input.readDays].sort(),
    account: { ...account, days: rows(account.days) },
    campaigns: read(input.campaigns).map((campaign) => ({
      ...campaign,
      groups: read(campaign.groups).map((group) => ({
        ...group,
        ads: read(group.ads),
        keywords: read(group.keywords),
      })),
    })),
    pace: { ...pace, items: byId(pace.items) },
    sums: [...input.sums].sort((a, b) => byText(a.at, b.at) || a.minor - b.minor),
    terms: terms && {
      ...terms,
      brands: [...terms.brands].sort(),
      rows: sortedBy(terms.rows, (row) =>
        String([row.campaignId, row.text, row.spendMinor, row.clicks, row.leads]),
      ),
    },
  };
}

function rowOf(
  policyKey: DayDecision['policyKey'],
  subjectId: string,
  outcome: Outcome,
  more: Partial<DayDecision> = {},
): DayDecision {
  const none = { proposal: null, refresh: null, alarm: null, figures: {} };
  return { policyKey, subjectId, outcome, ...none, ...more };
}

/** The named values of a finding; one that is not known is left out. */
function figuresOf(vars: Finding['vars'], names: readonly string[]): DayDecision['figures'] {
  const figures: DayDecision['figures'] = {};
  for (const name of names) {
    const value = vars[name];
    if (typeof value === 'number') figures[name] = Math.round(value * 1e6) / 1e6;
    else if (typeof value === 'string') figures[name] = value;
  }
  return figures;
}

/**
 * The budgets. The pace throws for a campaign of ours it has no item for, and the split for a budget
 * above what it takes: the budgets of such a day are `bad_input`, and its other rules stand.
 */
function budgetsOf(input: DayInput, findings: readonly Finding[]): DayDecision[] {
  try {
    return planBudgets(input, findings);
  } catch (error) {
    const known =
      error instanceof TypeError ||
      (error instanceof RangeError && error.message.startsWith('pace:'));
    if (!known) throw error;
    const key = input.rules.rules.keep_course.enabled ? 'keep_course' : 'move_budget';
    return [rowOf(key, input.accountId, 'bad_input')];
  }
}

/** How much of its click rate an ad has lost; 0 when the rates do not tell. */
function drop({ vars }: Finding): number {
  const { recentRate, beforeRate } = vars;
  if (typeof recentRate !== 'number' || typeof beforeRate !== 'number' || beforeRate <= 0) return 0;
  return (beforeRate - recentRate) / beforeRate;
}

/**
 * The tired ads a fresh text is asked for, the most tired first (Q41.1319). An ad below what is paused
 * today shows nothing any more and is left out. `no_writer` until the job has called the refresher.
 */
function refreshOf(
  input: DayInput,
  findings: readonly Finding[],
  paused: ReadonlySet<string>,
): DayDecision[] {
  const plans = new Map(
    input.campaigns.flatMap((campaign) =>
      campaign.groups.flatMap((group) => group.ads.map((ad) => [ad.id, ad.plan] as const)),
    ),
  );
  const tired = findings
    .filter(
      (f) => f.holds && !paused.has(f.campaignId as string) && !paused.has(f.groupId as string),
    )
    .sort((a, b) => drop(b) - drop(a) || byText(a.subjectId, b.subjectId));
  const most = paramsOf(input.rules.rules.refresh_tired_ad.rule).own.maxPerDay as number;
  return tired.slice(0, most).map((f) =>
    rowOf('refresh_tired_ad', f.subjectId, 'no_writer', {
      refresh: plans.get(f.subjectId) ?? null,
      figures: figuresOf(f.vars, ['recentRate', 'beforeRate', 'ageDays']),
    }),
  );
}

function noticesOf(findings: readonly Finding[]): DayDecision[] {
  return findings
    .filter((f) => f.holds)
    .map((f) =>
      rowOf('notify_anomaly', f.subjectId, 'noted', {
        alarm: 'rule_note',
        figures: figuresOf(f.vars, ['metric', 'value', 'median', 'score', 'state']),
      }),
    );
}

const ruleOrder = ({ policyKey }: DayDecision): number =>
  POLICY_KEYS.indexOf(policyKey as PolicyKey);

/** Pauses and cuts, raises and starts, blocked words, then what changes nothing. */
function rankOf({ proposal }: DayDecision): number {
  if (!proposal) return 3;
  if (proposal.do === 'block_term') return 2;
  if (proposal.do === 'set_budget') return proposal.toMinor < proposal.fromMinor ? 0 : 1;
  return proposal.do === 'pause' ? 0 : 1;
}

const inOrder = (a: DayDecision, b: DayDecision): number =>
  rankOf(a) - rankOf(b) || ruleOrder(a) - ruleOrder(b) || byText(a.subjectId, b.subjectId);

/** The changes of `rows` that are among the `places` most certain ones, and every row without one. */
function mostCertain(rows: readonly DayDecision[], places: number): DayDecision[] {
  const taken = new Set(
    rows
      .filter((row) => row.proposal)
      .sort(
        (a, b) =>
          ruleOrder(a) - ruleOrder(b) ||
          Number(a.figures.probability) - Number(b.figures.probability) ||
          byText(a.subjectId, b.subjectId),
      )
      .slice(0, Math.max(0, places)),
  );
  return rows.filter((row) => !row.proposal || taken.has(row));
}

const changesIn = (rows: readonly DayDecision[]): number =>
  rows.filter((row) => row.proposal).length;

/**
 * One row per subject that could not be judged. Results that are not measured are one row for the
 * account, whatever the number of rules that say so (Q41.1315).
 */
function once(rows: readonly DayDecision[]): DayDecision[] {
  const seen = new Set<string>();
  return [...rows].sort(inOrder).filter((row) => {
    const rule = row.outcome === 'results_not_measured' ? '' : row.policyKey;
    const key = `${rule}\n${row.subjectId}\n${row.outcome}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Whether a finding has a row; the two rules of the budgets share theirs. */
function ledTo(finding: Finding, rows: readonly DayDecision[]): boolean {
  const budgets = (key: string) => key === 'keep_course' || key === 'move_budget';
  return rows.some((row) =>
    budgets(finding.policyKey)
      ? budgets(row.policyKey)
      : row.policyKey === finding.policyKey && row.subjectId === finding.subjectId,
  );
}

const tooLittle = ({ policyKey, vars }: Finding): boolean =>
  (policyKey === 'notify_anomaly' && vars.state === 'insufficient_data') ||
  (policyKey === 'refresh_tired_ad' && (vars.recentRate === null || vars.beforeRate === null));

/** What the day was and how often each outcome occurred in it. */
function dayRow(
  input: DayInput,
  findings: readonly Finding[],
  outcomes: readonly string[],
  leftOut: number,
): DayDecision {
  const figures: DayDecision['figures'] = {
    through: input.figures.through as string,
    now: input.pace.now,
  };
  const course = findings.find((finding) => finding.policyKey === 'keep_course');
  if (course) Object.assign(figures, figuresOf(course.vars, ['state', 'ratio']));
  const { total, unknown } = dayTotal(input, findings);
  if (total !== null) figures.total = total;
  if (unknown > 0) figures.budget_unknown = unknown;
  if (leftOut > 0) figures.left_out = leftOut;
  for (const outcome of outcomes) figures[outcome] = Number(figures[outcome] ?? 0) + 1;
  return rowOf('_day', input.accountId, 'day', { figures });
}

/**
 * Every decision of one account day: the `_day` row, then at most `MAX_CHANGES` changes and what staff
 * should know. What the bound leaves out is counted and is decided again the next day. Figures that
 * are missing or old give one row `figures_missing` and nothing else.
 */
export function decideDay(given: DayInput): DayDecision[] {
  if (figuresMissing(given)) return [rowOf('_day', given.accountId, 'figures_missing')];
  const input = inOneOrder(given);
  const asked = POLICY_KEYS.map((key) => ({ key, ...findingsOf(input, key) }));
  const findings = asked.flatMap((answer) => answer.findings);
  const of = (...keys: PolicyKey[]) => findings.filter((f) => keys.includes(f.policyKey));

  const planned = planPauses(input, of('stop_waste', 'stop_wasteful_keywords'));
  const pauses = mostCertain(planned, MAX_CHANGES);
  const budgets = budgetsOf(input, of('keep_course', 'move_budget'));
  const fitted = fitChanges(input, budgets, MAX_CHANGES - changesIn(pauses));
  const words = planTerms(input);
  const terms = mostCertain(words, MAX_CHANGES - changesIn(pauses) - changesIn(fitted));
  const paused = new Set(
    [...pauses, ...fitted].flatMap(({ proposal }) =>
      proposal?.do === 'pause' ? [proposal.objectId] : [],
    ),
  );

  const told = [
    ...refreshOf(input, of('refresh_tired_ad'), paused),
    ...noticesOf(of('notify_anomaly')),
  ];
  const refused = asked.flatMap((answer) => answer.refused);
  const rows = once([...pauses, ...fitted, ...terms, ...told, ...refused]);
  // Without `refused`: what one rule could not judge is no answer to a finding of another.
  const answers = [...planned, ...budgets, ...told];
  const nothing = findings
    .filter((finding) => !ledTo(finding, answers))
    .map((finding) => (tooLittle(finding) ? 'too_little_data' : 'no_action'));
  const leftOut = changesIn(planned) + changesIn(budgets) + changesIn(words) - changesIn(rows);
  const outcomes = [...rows.map((row) => row.outcome), ...nothing];
  // Results that are not measured are counted each day and get their row on Mondays, with the note.
  const stored = rows.filter((row) => row.outcome !== 'results_not_measured' || row.alarm);
  return [dayRow(input, findings, outcomes, leftOut), ...stored];
}
