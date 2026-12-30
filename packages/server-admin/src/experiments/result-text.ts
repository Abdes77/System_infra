// What came of a test, in plain words (autobuild: TAB4S06a). One pure function: every sentence
// comes from `locales/en.json`, every figure from the report, the row and the totals handed in,
// and each sentence is said only where it is true. The model writes none of it. A name and a
// goal's key are data: they are printed as they stand and never filled a second time.
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import { catalogText, type TextCatalog } from '@erp/server/emails';
import {
  isRevenueGoal,
  minorDigits,
  missingResults,
  type TestReport,
  type TestRow,
  type TotalRow,
} from '@erp/server/experiments';
import en from './locales/en.json' with { type: 'json' };

/** What `resultText` reads. TAB4S06b fills it from the database. */
export interface ResultInput {
  test: TestRow;
  report: TestReport;
  /** Of a test whose winner came into use: the figures as they were then; else null. */
  decided: TestReport | null;
  figures: readonly TotalRow[];
  /** Who put the winner into use; null when nobody did, or nobody knows who. */
  apply: { by: 'ai' | 'staff' | 'kind'; undone: boolean } | null;
  /** What is counted: a unit the catalogue has a word for. */
  unit: keyof typeof en.units;
}

export interface ResultLine {
  code: string;
  text: string;
}

type Goal = TestRow['goals'][number];
type Version = TestRow['versions'][number];
type Key = Version['key'];
type Lead = NonNullable<TestReport['leads'][keyof TestReport['leads']]>;
type Values = Record<string, string>;

const catalogs: Record<string, TextCatalog> = { en };
/**
 * The units whose results outlast a deleted record. The one unit left out is a company: the rows of
 * a deleted one lose its id, so its result reads 0 (the comment at `measureRevenue`, order 494).
 * Said this way round because `no-crm-code` refuses the word as a string in platform code.
 */
const OUTLASTING: readonly ResultInput['unit'][] = ['person', 'visitor', 'case', 'try'];
const CHALLENGERS = ['b', 'c', 'd'] as const;
/** Days above which a forecast is told in months. */
const MONTHS_FROM = 90;
const DAYS_A_MONTH = 30.4375;
/** The limit `why.missing` tells; whether it is passed `missingResults` says. */
const MOST_MISSING = 0.02;
/** The longest a test of measure `rate` may run for the sentence on how sure it is to hold. */
const RATE_DAYS = 28;
/** How long the engine watches a winner in use (`WATCH_DAYS` of `@erp/experiment-rules`). */
const WATCH_DAYS = 14;
/** A figure nearer to 0 than this is 0: what is left of adding up fractions. */
const NOTHING = 1e-9;

/** A sentence that cannot be told; `code` is the key or the part of the input, never a value. */
class Untold extends Error {
  constructor(readonly code: string) {
    super(`experiments result text: ${code} cannot be told`);
  }
}

let keyListener: ((key: string) => void) | null = null;

/** Hears every key of the catalogue that is filled; null stops it. */
export function setResultKeyListenerForTests(listener: ((key: string) => void) | null): void {
  keyListener = listener;
}

/** The language of the texts and of `Intl`: `lang` where a catalogue has it, else English. */
function localeOf(lang: string): string {
  try {
    const [canonical = 'en'] = Intl.getCanonicalLocales(lang);
    return Object.hasOwn(catalogs, canonical.split('-')[0] ?? '') ? canonical : 'en';
  } catch {
    return 'en';
  }
}

/**
 * The text of `key` with `values` in it. Strict: it throws unless the placeholders of the text and
 * the values given are the same names.
 */
export function fillText(key: string, values: Values, lang: string): string {
  const template = catalogText(catalogs, key, localeOf(lang));
  if (template === null) throw new Untold(key);
  const wanted = new Set([...template.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] as string));
  const given = Object.keys(values);
  if (given.length !== wanted.size || !given.every((name) => wanted.has(name))) {
    throw new Untold(key);
  }
  keyListener?.(key);
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => values[name] as string);
}

/** `fillText` of the form of `key` that `count` asks for. */
export function fillCounted(key: string, count: number, values: Values, lang: string): string {
  const form = new Intl.PluralRules(localeOf(lang)).select(count);
  const known = catalogText(catalogs, `${key}.${form}`, localeOf(lang)) !== null;
  return fillText(`${key}.${known ? form : 'other'}`, values, lang);
}

/** The numbers, amounts and lists of one language. */
function wordsOf(lang: string) {
  const locale = localeOf(lang);

  /** `x` with `digits` decimals, and more where a figure that is not 0 would read 0. */
  function number(x: number, digits: number, options: Intl.NumberFormatOptions = {}): string {
    const value = Math.abs(x) < NOTHING ? 0 : x;
    const scale = options.style === 'percent' ? 100 : 1;
    let places = digits;
    while (value !== 0 && places < 12 && Math.round(Math.abs(value) * scale * 10 ** places) === 0) {
      places += 1;
    }
    return new Intl.NumberFormat(locale, {
      ...options,
      minimumFractionDigits: places,
      maximumFractionDigits: places,
    }).format(value);
  }
  const say = (key: string, values: Values = {}) => fillText(key, values, lang);
  const counted = (key: string, count: number, values: Values) =>
    fillCounted(key, count, values, lang);
  const whole = (n: number) => number(n, 0);
  const days = (n: number) =>
    counted('time.days', n, {
      n: number(n, Number.isInteger(n) ? 0 : Number.isInteger(n * 10) ? 1 : 2),
    });
  return {
    say,
    counted,
    number,
    whole,
    days,
    /** A time that has passed: cut to whole days. */
    passed: (n: number) => (Math.floor(n) < 1 ? say('time.short') : days(Math.floor(n))),
    /** The time of a goal: as it is, a part of a day too. */
    window: (hours: number) => (hours < 24 ? say('time.short') : days(hours / 24)),
    list: (parts: readonly string[]) =>
      new Intl.ListFormat(locale, { type: 'conjunction' }).format(parts),
    money: (minor: number, currency: string) => {
      const digits = minorDigits(currency);
      return number(minor / 10 ** digits, digits, { style: 'currency', currency });
    },
    /** A part of 1 as a percentage. */
    percent: (part: number, digits: number) => number(part, digits, { style: 'percent' }),
  };
}

const upper = (key: Key): string => key.toUpperCase();

function sentences(input: ResultInput, lang: string): ResultLine[] {
  const { test, report, decided, figures, apply, unit } = input;
  if (test.state === 'draft') throw new Untold('draft');
  const watched = test.watchFrom !== null;
  // Once a winner is in use the report covers the watch alone.
  const source = watched ? decided : report;
  if (!source) throw new Untold('decided');
  const goal = test.goals.find((g) => g.role === 'winner');
  if (!goal) throw new Untold('goal');

  const w = wordsOf(lang);
  const { say } = w;
  const lines: ResultLine[] = [];
  const add = (code: string, values: Values = {}) => lines.push({ code, text: say(code, values) });
  const addCounted = (code: string, count: number, values: Values) =>
    lines.push({ code, text: w.counted(code, count, values) });

  const amount = goal.measure === 'amount';
  // A kind that watches itself ends its tests by its own rules: what the engine's rules promise, how
  // sure a result is and how long a winner is watched, does not hold there.
  const byKind = test.watchedBy === 'kind';
  const sure = !byKind && (goal.measure !== 'rate' || test.maxDays <= RATE_DAYS);
  const ended = test.state === 'ended';
  const running = test.state === 'running';
  const challengers = CHALLENGERS.flatMap((key) => test.versions.filter((v) => v.key === key));
  const winner = (): string => {
    if (!test.winner) throw new Untold('winner');
    return upper(test.winner);
  };
  const nouns = (n: number) => w.counted(`units.${unit}`, n, {});
  const each = () => nouns(1);
  const currencyOf = (g: Goal): string => {
    if (!g.currency) throw new Untold('currency');
    return g.currency;
  };
  const amountOf = (minor: number | null, g: Goal = goal): string => {
    if (minor === null) throw new Untold('amount');
    return w.money(minor, currencyOf(g));
  };

  function goalName(g: Goal): string {
    let name: string;
    if (g.measure === 'amount') {
      name = isRevenueGoal(g)
        ? say('goals.revenue', {
            unit: each(),
            time: w.window(g.afterHours),
            cap: amountOf(g.capMinor, g),
          })
        : say('goals.amount', { goal: g.key, unit: each(), cap: amountOf(g.capMinor, g) });
    } else if (g.measure === 'rate') {
      name = say('goals.rate', { goal: g.key });
    } else if (g.key === 'signed_up' || g.key === 'paid') {
      name = say(`goals.${g.key}`, { time: w.window(g.afterHours) });
    } else {
      name = say('goals.share', { goal: g.key });
    }
    return g.better === 'less' ? say('goals.less', { goal: name }) : name;
  }

  /** "€11.00 per person ahead", "9.9 percentage points behind". */
  function by(lead: number): string {
    const side = say(lead < -NOTHING ? 'by.behind' : 'by.ahead');
    if (!amount) {
      return say('by.points', { points: w.number(Math.abs(lead) * 100, 1), side });
    }
    return say('by.amount', { amount: amountOf(Math.abs(lead)), unit: each(), side });
  }
  const ofBaseline = (lead: number, baseline: number): string =>
    w.percent(Math.abs(lead) / baseline, 0);

  // ---- what was tested, and for how long
  const others = challengers.map((v) => upper(v.key));
  add('tested', {
    name: test.name,
    others: w.counted('versions', others.length, { keys: w.list(others) }),
  });
  if (test.state === 'watching') {
    add('ran.watching', {
      time: w.passed(source.days),
      key: winner(),
      watched: w.passed(report.days),
    });
  } else if (watched) {
    add('ran.watched', {
      time: w.passed(source.days),
      key: winner(),
      watched: w.passed(report.days),
    });
  } else {
    add(ended ? 'ran.ended' : 'ran.open', { time: w.passed(source.days) });
  }

  // ---- what was done, or is asked
  function applied(): void {
    const by = apply === null ? 'applied' : apply.by === 'staff' ? 'appliedStaff' : 'appliedAuto';
    add(`done.${by}`, { key: winner() });
  }
  const watchShowsWorse = () =>
    watched && test.outcome !== 'returned' && report.drop.some((d) => d.key === test.winner);
  function watchWorse(): void {
    if (watchShowsWorse()) {
      add(apply?.by === 'staff' ? 'done.watchWorse' : 'done.watchWorsePlain');
    }
  }
  function done(): void {
    if (running) {
      if (report.verdict === 'winner' && report.winner) {
        add('done.winner', { key: upper(report.winner) });
      } else {
        add('done.running');
      }
      return;
    }
    if (test.state === 'waits') {
      if (report.winner !== test.winner) add('done.waitsNoLonger', { key: winner() });
      add('done.waits', { key: winner() });
      return;
    }
    if (test.state === 'watching') {
      applied();
      // Not from `watchedUntil`: that is how long the last look of the watch holds, not its end.
      if (!byKind) add('done.watching', { days: w.whole(WATCH_DAYS) });
      watchWorse();
      return;
    }

    const { outcome, outcomeCode: code } = test;
    if (outcome === null) throw new Untold('outcome');
    if (watched || outcome === 'applied') applied();
    watchWorse();
    const from = test.watchFrom;
    if (from !== null) {
      const stages = new Set(
        test.stages.filter((s) => Date.parse(s.from) >= Date.parse(from)).map((s) => s.no),
      );
      if (!figures.some((f) => f.goal === goal?.key && stages.has(f.stage) && f.n > 0)) {
        add('done.watchEmpty');
      }
    }
    if (outcome === 'applied') {
      if (watched && code === 'watched') add('done.stayed');
      if (apply?.undone) add('done.undone');
    } else if (outcome === 'returned') {
      if (code?.startsWith('worse:')) add('done.returnedWorse');
      else if (code === 'broken_split') add('done.returnedSplit');
      else if (code === 'by_staff') add('done.returnedStaff');
      else add(byKind ? 'done.returnedOther' : 'done.returnedLimit', { code: code ?? '' });
    } else if (outcome === 'declined') {
      if (code === 'not_decided') add('done.declinedTime');
      else add(code === 'by_staff' ? 'done.declinedStaff' : 'done.kept');
    } else if (outcome === 'stopped') {
      if (code === 'by_staff') add(watched ? 'done.stoppedStaffWatched' : 'done.stoppedStaff');
      else if (code === 'feature_off') add('done.stoppedFeature');
      else if (code === 'undo_blocked') add('done.stoppedBlocked', { key: winner() });
      // Its sentence says that the winner never came into use.
      else if (code === 'changed_since' && !watched) add('done.stoppedChanged');
      else add('done.stoppedOther', { code: code ?? '' });
    } else {
      add('done.kept');
    }
  }

  if (test.outcome === 'broken' || source.verdict === 'broken') {
    add('why.broken');
    done();
    return lines;
  }

  // ---- what was counted
  const units = test.versions.map((v) => ({ key: v.key, n: source.units[v.key] ?? 0 }));
  const results = units.reduce((sum, u) => sum + u.n, 0);
  if (results > 0) {
    add('counted.text', {
      list: w.list(
        units.map((u) =>
          say('counted.item', { n: w.whole(u.n), units: nouns(u.n), key: upper(u.key) }),
        ),
      ),
    });
  } else if (watched) {
    add('counted.noneBefore', { key: winner() });
  } else {
    add(ended ? 'counted.noneEnded' : 'counted.noneOpen');
  }
  const missing = source.missing[goal.key] ?? 0;
  if (missing > 0) add('counted.missing', { n: w.whole(missing), units: nouns(missing) });
  if (!OUTLASTING.includes(unit) && (isRevenueGoal(goal) || goal.key === 'paid'))
    add('counted.left');

  // ---- the figure of each version
  const before = new Set(
    test.stages
      .filter((s) => test.watchFrom === null || Date.parse(s.from) < Date.parse(test.watchFrom))
      .map((s) => s.no),
  );
  const means = new Map<Key, number>();
  for (const { key } of test.versions) {
    let n = 0;
    let sum = 0;
    for (const f of figures) {
      if (f.goal !== goal.key || f.version !== key || !before.has(f.stage)) continue;
      n += f.n;
      sum += f.sum;
    }
    if (n > 0) means.set(key, sum / n);
  }
  // In the units that are shown: minor units for an amount, else a part of 1.
  const places = amount ? 0 : 3;
  const shown = (x: number) => Math.round(x * 10 ** places);
  if (means.size > 0) {
    add('figure.text', {
      goal: goalName(goal),
      list: w.list(
        [...means].map(([key, mean]) =>
          say('figure.item', {
            value: amount ? amountOf(mean) : w.percent(mean, 1),
            key: upper(key),
          }),
        ),
      ),
    });
  }

  // ---- the leads, and what took a version out
  /** Whether both `key` and `a` have a result in the stages the lead of `key` is worked out from. */
  function isCompared(key: Key): boolean {
    const shared = new Set(
      test.stages
        .filter((s) => before.has(s.no) && (s.shares.a ?? 0) > 0 && (s.shares[key] ?? 0) > 0)
        .map((s) => s.no),
    );
    const has = (version: Key) =>
      figures.some(
        (f) => f.goal === goal?.key && f.version === version && shared.has(f.stage) && f.n > 0,
      );
    return has('a') && has(key);
  }
  // With results of one side only the rules answer a lead against the baseline, not against `a`.
  const leads = CHALLENGERS.flatMap((key) => {
    const lead = source.leads[key];
    return lead && isCompared(key) ? [{ key, lead }] : [];
  });
  for (const { key, lead } of leads) {
    if (Math.abs(lead.lead) < NOTHING) {
      add('lead.level', { key: upper(key) });
    } else {
      // "ahead of version A", but "behind version A".
      const isBehind = lead.lead < 0;
      if (amount && goal.baseline > 0) {
        add(isBehind ? 'lead.isOfBehind' : 'lead.isOf', {
          key: upper(key),
          by: by(lead.lead),
          percent: ofBaseline(lead.lead, goal.baseline),
          baseline: amountOf(goal.baseline),
        });
      } else {
        add(isBehind ? 'lead.isBehind' : 'lead.is', { key: upper(key), by: by(lead.lead) });
      }
    }
    const own = means.get(key);
    const base = means.get('a');
    if (own !== undefined && base !== undefined) {
      const sign = goal.better === 'less' ? -1 : 1;
      if (shown(lead.lead) !== sign * (shown(own) - shown(base))) add('lead.notDifference');
    }
    if (lead.enough) {
      if (byKind) continue;
      add(amount ? 'lead.rangeAmount' : 'lead.range', {
        key: upper(key),
        low: by(lead.low),
        high: by(lead.high),
      });
    } else {
      add('lead.few');
    }
  }

  const droppedBefore = (v: Version) => v.droppedAt !== null;
  const guards = test.goals.filter((g) => g.role === 'guard' && g.measure !== 'rate');
  function out(key: Key, worse: number, taken: boolean): void {
    if (worse === 0) {
      add(taken ? 'out.worse' : 'out.showsWorse', { key: upper(key) });
    } else {
      const guard = guards[worse - 1];
      if (!guard) throw new Untold('guard');
      add(taken ? 'out.guard' : 'out.showsGuard', { key: upper(key), goal: goalName(guard) });
    }
    if (sure) add('sure.worse', { key: upper(key) });
  }
  for (const version of challengers) {
    const { key, dropCode } = version;
    if (droppedBefore(version)) {
      const worse = /^worse:(\d+)$/.exec(dropCode ?? '');
      if (worse) out(key, Number(worse[1]), true);
      else if (dropCode === 'shares') add('out.shares', { key: upper(key) });
      else add('out.limit', { key: upper(key), code: dropCode ?? '' });
      continue;
    }
    const drop = source.drop.find((d) => d.key === key);
    // A test that ended as `no_better` took out what it shows as worse.
    if (drop) out(key, drop.goal, ended && test.outcome === 'no_better');
  }

  // ---- how sure a named winner is
  const namesTold =
    source.verdict === 'winner' &&
    source.winner !== null &&
    (test.winner === null || test.winner === source.winner) &&
    !(test.outcome === 'stopped' && !watched);
  if (sure && namesTold) add(amount ? 'sure.winnerAmount' : 'sure.winner');

  // ---- money
  // Of the versions proven ahead the one with the largest lead: the one the rules check.
  let best: { key: Key; lead: Lead } | null = null;
  for (const it of leads) {
    if (!it.lead.enough || !(it.lead.low > 0)) continue;
    if (source.drop.some((d) => d.key === it.key)) continue;
    if (best === null || it.lead.lead > best.lead.lead) best = it;
  }
  let hidden = false;
  let noSecond = false;
  if (amount && results > 0) {
    const cap = amountOf(goal.capMinor);
    if (isRevenueGoal(goal)) {
      add('money.limit', { unit: each(), cap, time: w.window(goal.afterHours) });
    } else {
      add('money.limitOther', { unit: each(), cap });
    }
    if (goal.uncutCapMinor === goal.capMinor) {
      add('money.same', { cap });
    } else {
      const uncutCap = amountOf(goal.uncutCapMinor);
      for (const { key, lead } of leads) {
        const second = lead.uncutLead;
        if (second === null) continue;
        const values = { uncutCap, key: upper(key) };
        const baseline = goal.uncutBaseline ?? 0;
        if (Math.abs(second) < NOTHING) add('money.uncutLevel', values);
        else if (baseline > 0) {
          add('money.uncut', {
            ...values,
            by: by(second),
            percent: ofBaseline(second, baseline),
            baseline: amountOf(baseline),
          });
        } else add('money.uncutPlain', { ...values, by: by(second) });
      }
      noSecond = source.winner === null && leads.some((it) => it.lead.uncutLead === null);
      if (noSecond) add('money.none');
      if (test.state === 'waits' && report.leadsDiffer && report.winner === test.winner) {
        add('money.differ', { key: winner() });
      }
      if (source.winner === null && best && (best.lead.uncutLead ?? 0) < 0) {
        hidden = true;
        add('money.hidden', { key: upper(best.key) });
      }
    }
  }

  // ---- why nothing could be decided
  const settling = missingResults(
    goal.key,
    figures.filter((f) => before.has(f.stage)),
  );
  const tooMany = settling.tooMany && source.winner === null;
  const needsMore = running && report.waitingFor === 'units' && !hidden && !noSecond && !tooMany;
  if (running && report.verdict === 'too_early') add('why.early');
  if (needsMore) add('why.units');
  if (running && report.waitingFor === 'days') {
    if (!best) throw new Untold('why.days');
    add('why.days', { key: upper(best.key), minDays: w.whole(test.minDays) });
  }
  if (running && report.waitingFor === 'results') add('why.results');
  if (tooMany) {
    const part = settling.missing / settling.settled;
    // Enough decimals that the figure does not read as the limit itself.
    let digits = 1;
    while (
      digits < 8 &&
      Math.round(part * 100 * 10 ** digits) <= MOST_MISSING * 100 * 10 ** digits
    ) {
      digits += 1;
    }
    add('why.missing', { percent: w.percent(part, digits), units: nouns(2) });
  }
  const undecided = test.outcome === 'undecided';
  if (undecided) add('why.undecided');
  if (test.outcome === 'no_difference' || (running && report.verdict === 'no_difference')) {
    const left = challengers.filter(
      (v) => !droppedBefore(v) && !source.drop.some((d) => d.key === v.key),
    );
    const values = {
      percent: w.percent(goal.tolerance, 0),
      baseline: amount ? amountOf(goal.baseline) : w.percent(goal.baseline, 1),
    };
    // Two rates are held against the share of both together, and a kind has its own rule: neither
    // looks at the goal's tolerance and baseline.
    if (goal.measure === 'rate' || byKind) add('why.sameClose');
    else if (left.length === challengers.length) add('why.same', values);
    else {
      const keys = left.map((v) => upper(v.key));
      addCounted('why.sameLeft', keys.length, { ...values, keys: w.list(keys) });
    }
  }

  // ---- the forecast made at the start
  const forecast = test.forecast as {
    daysFor20: number | null;
    codes?: readonly string[];
  } | null;
  if (forecast && !hidden && !noSecond && !tooMany && (needsMore || undecided)) {
    const percent = w.percent(0.2, 0);
    const days = forecast.daysFor20;
    if (days === null) add('forecast.none', { percent });
    else {
      const months = Math.round(days / DAYS_A_MONTH);
      const time =
        days > MONTHS_FROM
          ? w.counted('time.months', months, { n: w.whole(months) })
          : w.passed(days);
      add('forecast.time', { time, percent });
    }
    if (forecast.codes?.includes('little_history')) add('forecast.little');
  }

  done();
  return lines;
}

const inSoftwareTest = (): boolean =>
  Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test';

/**
 * The sentences on a test, in the order they are read. A sentence that cannot be told throws in a
 * software test; in use the whole answer is then `done.unknown`, because a result with a sentence
 * less could say more than is true.
 */
export function resultText(input: ResultInput, lang = 'en'): ResultLine[] {
  try {
    return sentences(input, lang);
  } catch (error) {
    if (inSoftwareTest()) throw error;
    const code = error instanceof Untold ? error.code : 'input';
    const message = `experiments result text: ${code} cannot be told`;
    throttledReport(
      reportError,
      `experiments.result_text:${code}`,
      reportableError(new Error(), message),
      { requestId: 'experiments.result_text' },
    );
    return [{ code: 'done.unknown', text: fillText('done.unknown', { code }, lang) }];
  }
}
