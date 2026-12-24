// KSI 2, days: does a burst of failures (design part 44, section 5.4) send a version back by chance,
// and how fast does it find a breakdown? The minute is the smallest unit, 10 minutes slide over it,
// and the tenant with the most failing units is left out of every 10 minutes, unless there is one
// tenant. Asked of the package: `burstLeast` once a day and `shouldReturn`.
import { below, mulberry32, pickBy, poisson, poissonAt, seedOf } from './random.mjs';

export const WINDOW = 10;
const DAY = 1440;
/** Days before the version came into use: without them there is no `burstLeast`. */
const DAYS_BEFORE = 7;
const DAYS_IN_USE = 14;
/** Failures that are more for good begin after the days before; two weeks later is "the third week". */
const DAYS_TO_THIRD_WEEK = DAYS_BEFORE + 14;
const LATE_WEEKS = 2;
/** 2 % failing become 50 %. */
const BREAKDOWN = 25;
const ODD_UNITS = 60;
const WEEKEND = 1 / 5;

/** `usual`: the part of a day's mean that an hour without a peak has. The mean of a pattern is that of
 * its hours with traffic, so an hour of four times the mean leaves 20 / 23 of it for the others. */
export const PATTERNS = {
  working: { from: 8 * 60, to: 18 * 60, peak: null, usual: 1, breakdownAt: 10 * 60 },
  peak: { from: 0, to: DAY, peak: 11 * 60, usual: 20 / 23, breakdownAt: 14 * 60 },
};
const PEAK = 4;
/** The busiest hour, in which the odd tenant fails. */
const BUSY_HOUR = 11 * 60;

export const inPeak = (pattern, minute) =>
  pattern.peak !== null && minute >= pattern.peak && minute < pattern.peak + 60;
/** The part of the mean that a minute has. */
export const partOf = (pattern, minute) => {
  if (minute < pattern.from || minute >= pattern.to) return 0;
  return inPeak(pattern, minute) ? PEAK : pattern.usual;
};
/** Days that differ by a third, up or down; `weekday` 0 is Monday. */
export const dayFactor = (next, weekday) =>
  (1 + (2 * next() - 1) / 3) * (weekday >= 5 ? WEEKEND : 1);

const tenantsMade = new Map();
/** Tenants of very different size: one over the
 * 1.5th power of its place. The second has 35 % of what the first has, and of 200 the largest has 40 %. */
export function tenantsOf(count) {
  let made = tenantsMade.get(count);
  if (!made) {
    const sizes = Array.from({ length: count }, (_, i) => (i + 1) ** -1.5);
    const all = sizes.reduce((sum, size) => sum + size, 0);
    made = {
      count,
      largest: 1 / all,
      pick: pickBy(sizes),
      pickOther: count > 1 ? pickBy(sizes.slice(1)) : null,
      seen: new Int32Array(count),
    };
    tenantsMade.set(count, made);
  }
  return made;
}

const minutesOf = new Uint16Array(1 << 16);
const tenantsAt = new Uint16Array(1 << 16);

/** The worst 10 minutes of a day with `units` failing units, each drawn by itself. */
export function highestOfUnits(next, units, pattern, tenants) {
  return highestOf(placeUnits(next, units, pattern, tenants), tenants);
}

/** Puts `units` failing units into the minutes of a day; the answer is their number. */
export function placeUnits(next, units, pattern, tenants) {
  if (units > minutesOf.length) throw new RangeError(`${units} units are too many for one day`);
  const minutes = pattern.to - pattern.from;
  const more = pattern.peak === null ? 0 : (60 * (PEAK - pattern.usual)) / pattern.usual;
  for (let i = 0; i < units; i++) {
    // The hour of the peak is as wide as it is busy.
    let at = next() * (minutes + more);
    if (pattern.peak !== null && at >= pattern.peak) {
      const inside = at - pattern.peak;
      at = inside < 60 + more ? pattern.peak + (inside * 60) / (60 + more) : at - more;
    }
    minutesOf[i] = pattern.from + Math.min(minutes - 1, Math.floor(at));
  }
  if (units > 1) minutesOf.subarray(0, units).sort();
  for (let i = 0; i < units; i++) tenantsAt[i] = tenants.count === 1 ? 0 : tenants.pick(next);
  return units;
}

/** Of the units last placed, only those `keep` says; the answer is their number. */
export function keepUnits(units, keep) {
  let kept = 0;
  for (let i = 0; i < units; i++) {
    if (!keep()) continue;
    minutesOf[kept] = minutesOf[i];
    tenantsAt[kept++] = tenantsAt[i];
  }
  return kept;
}

/** The worst 10 minutes of the units last placed. */
export function highestOf(units, tenants) {
  const { seen, count } = tenants;
  let best = 0;
  let first = 0;
  for (let i = 0; i < units; i++) {
    seen[tenantsAt[i]]++;
    while (minutesOf[first] <= minutesOf[i] - WINDOW) seen[tenantsAt[first++]]--;
    const all = i - first + 1;
    if (count === 1) {
      if (all > best) best = all;
    } else if (all - 1 > best) {
      // At least one unit is of the tenant that is left out.
      let most = 0;
      for (let j = first; j <= i; j++) most = Math.max(most, seen[tenantsAt[j]]);
      if (all - most > best) best = all - most;
    }
  }
  for (; first < units; first++) seen[tenantsAt[first]]--;
  return best;
}

const others = new Uint16Array(DAY);
const others10 = new Int32Array(DAY);

/** Failing units by the minute: `others` holds those of all tenants but the largest (of all, when there
 * is one tenant), `others10` their sums over 10 minutes. Who they are, and how many the largest tenant
 * has, is drawn only for the minutes in which it matters, and once: the answer is the same as if every
 * unit had been drawn from the start. */
function minuteCounts(next, tenants, from) {
  const { seen, count } = tenants;
  const largest = new Map();
  const apart = new Map();
  return {
    /** Sums up the minute; the minutes before it are done. */
    slide(minute) {
      others10[minute] =
        others[minute] +
        (minute > from ? others10[minute - 1] : 0) -
        (minute - WINDOW >= from ? others[minute - WINDOW] : 0);
    },
    /** The units of the 10 minutes up to `minute` without the tenant with the most. `drawLargest`:
     * how many the largest tenant has in a minute. */
    units(minute, drawLargest) {
      const b = others10[minute];
      if (count === 1) return b;
      const start = Math.max(from, minute - WINDOW + 1);
      let a = 0;
      for (let at = start; at <= minute; at++) {
        let units = largest.get(at);
        if (units === undefined) {
          units = drawLargest(at);
          largest.set(at, units);
        }
        a += units;
      }
      if (count === 2 || a >= b) return Math.min(a, b);
      let most = a;
      for (let at = start; at <= minute; at++) {
        let list = apart.get(at);
        if (!list) {
          list = Array.from({ length: others[at] }, () => tenants.pickOther(next));
          apart.set(at, list);
        }
        for (const tenant of list) most = Math.max(most, ++seen[tenant]);
      }
      for (let at = start; at <= minute; at++) for (const t of apart.get(at)) seen[t]--;
      return a + b - most;
    },
  };
}

/** The Poisson counts of a minute: of the others, and of the largest tenant (none, when it is alone). */
const drawsAt = (perMinute, { count, largest }) => ({
  others: poissonAt(count === 1 ? perMinute : perMinute * (1 - largest)),
  largest: count === 1 ? null : poissonAt(perMinute * largest),
});

/** The worst 10 minutes of a day with Poisson counts by the minute; `perMinute` is the mean. */
export function highestOfMinutes(next, perMinute, pattern, tenants) {
  const { from, to, peak } = pattern;
  const usual = drawsAt(perMinute * pattern.usual, tenants);
  const busy = peak === null ? usual : drawsAt(perMinute * PEAK, tenants);
  const counts = minuteCounts(next, tenants, from);
  for (let minute = from; minute < to; minute++) others[minute] = usual.others(next);
  if (peak !== null) {
    for (let minute = peak; minute < peak + 60; minute++) others[minute] = busy.others(next);
  }
  let busiest = from;
  for (let minute = from; minute < to; minute++) {
    counts.slide(minute);
    if (others10[minute] > others10[busiest]) busiest = minute;
  }
  // Without the tenant with the most there are never more units than without the largest one, so only
  // minutes in which the others have more than the best so far are looked at.
  const drawLargest = (minute) => (inPeak(pattern, minute) ? busy : usual).largest(next);
  let best = counts.units(busiest, drawLargest);
  if (tenants.count === 1) return best;
  for (let minute = from; minute < to; minute++) {
    if (others10[minute] > best) best = Math.max(best, counts.units(minute, drawLargest));
  }
  return best;
}

/** From so many failing units a day on, counts by the minute are quicker than single units. */
const MANY = 300;

/** One ordinary day: its worst 10 minutes, and its mean 10 minutes with traffic. */
function ordinaryDay(next, mean, pattern, tenants) {
  const slots = (pattern.to - pattern.from) / WINDOW;
  const highest =
    mean * slots > MANY
      ? highestOfMinutes(next, mean / WINDOW, pattern, tenants)
      : highestOfUnits(next, poisson(next, mean * slots), pattern, tenants);
  return { highest, mean };
}

/** `burstLeast` day after day (design 5.4): over the 7 latest days without a burst of the last 15; over
 * the last 7 whatever they were, when at least 4 of them had one ("a new normal is learned"). */
export function leastByDay(kernel) {
  const days = [];
  let yesterday = null;
  return {
    /** The least of the day that begins. */
    next() {
      const last = days.slice(-7);
      const counted =
        last.filter((day) => day.burst).length >= 4
          ? last
          : days
              .slice(-15)
              .filter((day) => !day.burst)
              .slice(-7);
      yesterday = kernel.burstLeast(kernel.highestOfDays(counted), days.length, yesterday);
      return yesterday;
    },
    /** The day is over. */
    add(day) {
      days.push(day);
    },
  };
}

const NOW = '2026-06-01T12:00:00.000Z';
const NONE = { new: 0, old: 0 };
/** Whether the version in use goes back by this burst. */
export function sentBackByBurst(kernel, stage, units, least) {
  const answer = kernel.shouldReturn({
    stage,
    now: NOW,
    isBase: false,
    touches: null,
    share: stage === null ? null : 0.9,
    failures: NONE,
    most: NONE,
    quietEnds: [],
    figures: [],
    tenantFigures: [],
    burst: { units, least },
    burstPutInUse: null,
    switched: null,
  });
  return answer !== null && 'cause' in answer && answer.cause === 'burst';
}

/** Minutes until a breakdown for all tenants is sent back on this day; null: not on this day. */
function breakdown(kernel, next, mean, pattern, tenants, least) {
  const { breakdownAt, to } = pattern;
  const from = breakdownAt - WINDOW;
  const counts = minuteCounts(next, tenants, from);
  const perMinute = (mean / WINDOW) * pattern.usual;
  const usual = drawsAt(perMinute, tenants);
  const broken = drawsAt(perMinute * BREAKDOWN, tenants);
  const drawLargest = (minute) => (minute < breakdownAt ? usual : broken).largest(next);
  for (let minute = from; minute < to; minute++) {
    others[minute] = (minute < breakdownAt ? usual : broken).others(next);
    counts.slide(minute);
    if (minute < breakdownAt || others10[minute] < least) continue;
    const units = counts.units(minute, drawLargest);
    if (units >= least && sentBackByBurst(kernel, null, units, least)) {
      return minute - breakdownAt + 1;
    }
  }
  return null;
}

/** Whether 60 failing units of one tenant, any of them, in 10 minutes of the busiest hour send back. */
function oddTenant(kernel, next, mean, pattern, tenants, least) {
  const start = BUSY_HOUR + below(next, 60 - WINDOW + 1);
  const from = start - WINDOW + 1;
  const to = start + 2 * WINDOW - 1;
  const odd = below(next, tenants.count);
  const units = Array.from({ length: to - from }, (_, i) => {
    const ordinary = poisson(next, (mean / WINDOW) * partOf(pattern, from + i));
    return Array.from({ length: ordinary }, () => tenants.pick(next));
  });
  for (let i = 0; i < ODD_UNITS; i++) units[start - from + below(next, WINDOW)].push(odd);
  let highest = 0;
  for (let end = WINDOW; end <= units.length; end++) {
    const seen = new Map();
    let all = 0;
    for (const minute of units.slice(end - WINDOW, end)) {
      all += minute.length;
      for (const tenant of minute) seen.set(tenant, (seen.get(tenant) ?? 0) + 1);
    }
    const leftOut = tenants.count === 1 ? 0 : Math.max(0, ...seen.values());
    highest = Math.max(highest, all - leftOut);
  }
  return sentBackByBurst(kernel, null, highest, least);
}

/** Whether the version goes back on this day; keeps the day for the days after it. */
function liveDay(kernel, next, chain, mean, pattern, tenants) {
  const least = chain.next();
  const day = ordinaryDay(next, mean, pattern, tenants);
  const burst = least !== null && sentBackByBurst(kernel, null, day.highest, least);
  chain.add({ ...day, burst });
  return { burst, least };
}

/** The histories `from` to `to` of one cell: a mean, a pattern, a number of tenants, and how many times
 * as many failures there are for good (1: an ordinary time, with the breakdown and the odd tenant). */
export function runDays(kernel, job) {
  const { mean, tenants: count, pattern: name, times } = job;
  const pattern = PATTERNS[name];
  const tenants = tenantsOf(count);
  const sum = { n: 0, burst: 0, odd: 0, weeks: 0, lateBursts: 0, minutes: [] };
  for (let index = job.from; index < job.to; index++) {
    const next = mulberry32(seedOf(job.seed, 2, job.cell, index));
    const chain = leastByDay(kernel);
    const length = times === 1 ? DAYS_BEFORE + DAYS_IN_USE : DAYS_TO_THIRD_WEEK + 7 * LATE_WEEKS;
    // The last day is a working day: the breakdown and the odd tenant branch off on it.
    const lastWeekday = below(next, 5);
    const factorOf = (day) => dayFactor(next, (lastWeekday + 7 * length - (length - 1 - day)) % 7);
    let sentBack = false;
    const weeks = new Array(LATE_WEEKS).fill(false);
    for (let day = 0; day < length; day++) {
      const more = day >= DAYS_BEFORE ? times : 1;
      const today = mean * more * factorOf(day);
      const { burst, least } = liveDay(kernel, next, chain, today, pattern, tenants);
      sentBack ||= burst;
      if (times !== 1 && day >= DAYS_TO_THIRD_WEEK) {
        weeks[Math.floor((day - DAYS_TO_THIRD_WEEK) / 7)] ||= burst;
      }
      if (times === 1 && day === length - 1) {
        sum.minutes.push(breakdown(kernel, next, today, pattern, tenants, least));
        if (oddTenant(kernel, next, today, pattern, tenants, least)) sum.odd++;
      }
    }
    sum.n++;
    if (sentBack) sum.burst++;
    sum.weeks += LATE_WEEKS;
    sum.lateBursts += weeks.filter(Boolean).length;
  }
  return sum;
}
