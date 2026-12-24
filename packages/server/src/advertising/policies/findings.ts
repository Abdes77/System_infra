// What holds on an account day (Q41.1315): for one rule, the subjects it may judge, the figures its
// signal gives for each, and whether its condition is true. Pure. What follows from a finding is
// decided elsewhere. A broken figure or condition stops its subject and never the day.
import { anomaly, fatigue, type Metric, pacing, totals, waste } from '@erp/ads-signals';
import { ExprError, evaluate } from '@erp/records/expr';
import type { DayDecision, DayInput, Finding } from './day.ts';
import { paramsOf } from './format.ts';
import {
  addDays,
  ageDays,
  isMonday,
  judgeable,
  monthSeries,
  monthSoFar,
  resultsCount,
  seriesOf,
  targetOf,
  usdToMinor,
} from './series.ts';
import type { PolicyKey, PolicyRule } from './types.ts';

/** The fatigue rule has no age of its own; `judgeable` takes 7 days at least (design A10). */
const NO_OWN_AGE = 0;
const ANOMALY_METRICS = ['spend', 'clicks', 'leads', 'costPerClick'] as const;
/** A change of fewer leads than this against the median is no finding. */
const LEADS_APART = 3;

/**
 * What each signal takes as its parameters. The set of `paramsOf` goes to it whole: a name it does not know
 * makes it throw, and is never dropped here, or a rule that was not checked would be judged without it.
 */
interface SignalParams {
  waste: NonNullable<Parameters<typeof waste>[1]>;
  pacing: NonNullable<Parameters<typeof pacing>[1]>;
  fatigue: NonNullable<Parameters<typeof fatigue>[2]>;
  anomaly: NonNullable<Parameters<typeof anomaly>[3]>;
}

interface Subject {
  subjectId: string;
  campaignId: string | null;
  groupId: string | null;
}
interface Answer {
  findings: Finding[];
  refused: DayDecision[];
}
/** The parameters and the rule that holds under `key`, and where the answers go. */
interface Run {
  input: DayInput;
  key: PolicyKey;
  rule: PolicyRule;
  signal: Record<string, number>;
  own: Record<string, number>;
  out: Answer;
}

function refuse(
  { key, out }: Run,
  subjectId: string,
  outcome: 'bad_input' | 'results_not_measured',
  alarm: DayDecision['alarm'] = null,
): void {
  out.refused.push({
    policyKey: key,
    subjectId,
    outcome,
    proposal: null,
    refresh: null,
    alarm,
    figures: {},
  });
}

/**
 * Asks the signal and then the condition for one subject. `figures` returns null when there is no
 * finding. A `TypeError` of a signal and an `ExprError` of the condition are `bad_input` for this
 * subject alone; any other error is a defect.
 */
function ask(run: Run, subject: Subject, figures: () => Finding['vars'] | null): void {
  try {
    const vars = figures();
    if (!vars) return;
    const scope = { user: { id: null }, now: run.input.pace.now, vars };
    const holds = evaluate(run.rule.when, null, scope);
    run.out.findings.push({ policyKey: run.key, ...subject, holds, vars });
  } catch (error) {
    if (!(error instanceof TypeError || error instanceof ExprError)) throw error;
    refuse(run, subject.subjectId, 'bad_input');
  }
}

/** One row for the account, counted each day; its note is raised on Mondays only (Q41.1315). */
function notMeasured(run: Run): void {
  const alarm = isMonday(run.input.day) ? 'rule_note' : null;
  refuse(run, run.input.accountId, 'results_not_measured', alarm);
}

function wasteRule(run: Run, level: 'ad_group' | 'keyword'): void {
  const { input, rule, signal, own } = run;
  const window = own.windowDays as number;
  const from = addDays(input.settledThrough, 1 - window);
  const units = judgeable(input, level, own.minAgeDays as number);
  const counted = units.length > 0 && resultsCount(input, window);
  const judged = units.filter((unit) => counted && unit.campaign.countsLeads);
  if (judged.length < units.length) notMeasured(run);
  if (judged.length === 0) return;
  const minSpendMinor = usdToMinor(signal.minSpendMinor as number, input.minorPerUsdCent);
  const params = { ...signal, minSpendMinor } as SignalParams['waste'];
  for (const { object, campaign, group } of judged) {
    const subject = { subjectId: object.id, campaignId: campaign.id, groupId: group?.id ?? null };
    ask(run, subject, () => {
      const series = seriesOf(object.id, object.days, input, from);
      const { spendMinor, leads, clicks } = totals(series, from, input.settledThrough);
      const targetCostMinor = targetOf(input, campaign, rule);
      return {
        ...waste({ spendMinor, leads, targetCostMinor }, params),
        spendMinor,
        leads,
        clicks,
        ageDays: ageDays(object.since, input.day),
      };
    });
  }
}

function pacingRule(run: Run): void {
  const { input, signal, own } = run;
  const last = input.settledThrough;
  const dayOfMonth = Number(last.slice(8, 10));
  if (last.slice(0, 7) !== input.day.slice(0, 7) || dayOfMonth < (own.minDay as number)) return;
  const subject = { subjectId: input.accountId, campaignId: null, groupId: null };
  const month = monthSoFar(input);
  ask(run, subject, () => {
    if (!month) {
      // A day that was not read is no finding; a broken figure is said: `totals` throws for it.
      const { series, from } = monthSeries(input);
      if (from <= last) totals(series, from, last);
      return null;
    }
    const currentDailyMinor = input.campaigns.reduce(
      (sum, campaign) => sum + (campaign.active ? (campaign.dailyMinor ?? 0) : 0),
      0,
    );
    const { state, ratio } = pacing(
      { limitMinor: input.account.limitMinor, ...month, currentDailyMinor },
      signal as unknown as SignalParams['pacing'],
    );
    return { state, ratio, dayOfMonth: month.dayOfMonth };
  });
}

/** Only campaigns whose leads count are compared; an account of campaigns for visits has none. */
function splitRule(run: Run): void {
  const { input, own } = run;
  const free = judgeable(input, 'campaign', own.minAgeDays as number);
  if (input.campaigns.length > 0 && input.campaigns.every((campaign) => !campaign.countsLeads)) {
    if (free.length > 0) notMeasured(run);
    return;
  }
  const subject = { subjectId: input.accountId, campaignId: null, groupId: null };
  ask(run, subject, () => ({
    campaigns: free.filter((unit) => unit.campaign.countsLeads).length,
  }));
}

function fatigueRule(run: Run): void {
  const { input, signal } = run;
  const params = signal as unknown as SignalParams['fatigue'];
  // The signal leaves `today` out, so the day after the settled one makes that one the latest.
  const today = addDays(input.settledThrough, 1);
  for (const { object, campaign, group } of judgeable(input, 'ad', NO_OWN_AGE)) {
    if (!object.plan) continue;
    const subject = { subjectId: object.id, campaignId: campaign.id, groupId: group?.id ?? null };
    ask(run, subject, () => {
      // `|| 0`: a window that is no number is for the signal to refuse, not for the day arithmetic.
      const from = addDays(today, -(params.recent + params.before) || 0);
      return {
        ...fatigue(seriesOf(object.id, object.days, input, from), today, params),
        ageDays: ageDays(object.since, input.day),
      };
    });
  }
}

function valueOn(metric: (typeof ANOMALY_METRICS)[number], input: DayInput): number | null {
  const last = input.settledThrough;
  const series = seriesOf(input.accountId, input.account.days, input, last);
  const sum = totals(series, last, last);
  if (sum.days === 0) return null;
  if (metric === 'spend') return sum.spendMinor;
  if (metric === 'clicks') return sum.clicks;
  if (metric === 'leads') return sum.leads;
  return sum.clicks === 0 ? null : Math.round((sum.spendMinor / sum.clicks) * 1e6) / 1e6;
}

function anomalyRule(run: Run): void {
  const { input, signal } = run;
  const params = signal as unknown as SignalParams['anomaly'];
  const last = input.settledThrough;
  for (const metric of ANOMALY_METRICS) {
    const subject = { subjectId: metric, campaignId: null, groupId: null };
    ask(run, subject, () => {
      const from = addDays(last, -params.window || 0);
      const series = seriesOf(input.accountId, input.account.days, input, from);
      const result = anomaly(series, metric satisfies Metric, last, params);
      const value = valueOn(metric, input);
      const near =
        metric === 'leads' &&
        value !== null &&
        result.median !== null &&
        // Leads have parts, and 4.1 - 1.1 is a little less than 3: compared at the 6 decimals they have.
        Math.round(Math.abs(value - result.median) * 1e6) < LEADS_APART * 1e6;
      return near ? null : { ...result, metric, value };
    });
  }
}

/**
 * The findings of one rule on one account day, and the subjects it could not judge. A rule that is off
 * gives nothing. Search words (TADPS11a) and the move between platforms (TADPS11c) are not asked here.
 */
export function findingsOf(input: DayInput, key: PolicyKey): Answer {
  const out: Answer = { findings: [], refused: [] };
  const { enabled, rule } = input.rules.rules[key];
  if (!input.rules.on || !enabled) return out;
  const run: Run = { input, key, rule, ...paramsOf(rule), out };
  if (key === 'stop_waste') wasteRule(run, 'ad_group');
  else if (key === 'stop_wasteful_keywords') wasteRule(run, 'keyword');
  else if (key === 'keep_course') pacingRule(run);
  else if (key === 'move_budget') splitRule(run);
  else if (key === 'refresh_tired_ad') fatigueRule(run);
  else if (key === 'notify_anomaly') anomalyRule(run);
  return out;
}
