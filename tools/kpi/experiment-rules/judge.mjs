// The judge of KTB6: after each event of a history it says which rule of design 5.7 is broken (rules section 10: 1, 2,
// 4, 5, 7, 8, and of 3 the part of the guard), or that none is. It works everything out itself, from the events and
// from what the engine says it did, and calls no function of @erp/experiment-rules: a mistake there must not be
// repeated here.
//
// Five things the 5.7 text does not say in so many words are judged with the rule they belong to:
// - rule 2: what has to be stopped is stopped: a refusal is reported, a touched `never` limit stops its version in the
//   same call, and a version far behind or refused far too often is stopped by the next tick (design 5.6);
// - rule 3: a unit is given the version it drew unless the judge sees why not, and is counted in it all the same;
// - rule 4: without staff only a clean winner is applied (enough units, ahead, its two leads agree), and what waits for
//   staff is moved by staff only;
// - rule 7: a version is stopped, and a test or a watch ends, only for a cause that the judge sees too; and where the
//   old version is due and refused, the watched winner acts, unless it is refused or may not be given;
// - rule 8: a return that is wanted is done by the next tick, also while switched off.

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
/** How long the watch of a tick lasts (design 5.6: 60 minutes). */
export const WATCH = HOUR;
const MAX_READ_AGE = 10_000;

const staff = (type, per) => ({ staff: true, type, ...(per && { per }) });
const limit = (code, kind, act, fact, op, value) => ({ code, kind, act, fact, op, value });

/** The limits of the kind of thing that is tested: every `op`, both kinds, two acts, of the code and of the staff. */
export const LIMITS = [
  limit('price_real', 'never', 'sell', 'price', 'at_least', { fixed: 1 }),
  limit('price_tax', 'never', 'sell', 'tax', 'is', { fixed: 'same' }),
  limit('price_floor', 'never', 'sell', 'price', 'at_least', staff('number', 'currency')),
  limit('price_cap', 'most', 'sell', 'price', 'at_most', staff('number', 'currency')),
  limit('features_always', 'most', 'sell', 'features', 'all_of', staff('list')),
  limit('text_links', 'never', 'send', 'links', 'below', { fixed: 1 }),
  limit('text_language', 'most', 'send', 'language', 'in', { fixed: ['en', 'nl'] }),
  limit('words_never', 'never', 'send', 'words', 'none_of', staff('list')),
  limit('reviewed', 'most', 'send', 'reviewed', 'is', staff('switch')),
];

const FACTS = {
  price: 1000,
  tax: 'same',
  features: ['core', 'mail'],
  links: 0,
  language: 'en',
  words: ['hello'],
  reviewed: true,
};

/** The facts of an act with `version`: the usual ones, its own, those of this act. Null: the caller left it out. */
export function factsOf(version, event, key) {
  const facts = { ...FACTS, currency: event.currency ?? 'EUR', ...version.facts };
  for (const [name, value] of Object.entries(event.facts?.[key] ?? {})) {
    if (value === null) delete facts[name];
    else facts[name] = value;
  }
  return facts;
}

const isTexts = (value) => Array.isArray(value) && value.every((one) => typeof one === 'string');
const FITS = { number: Number.isSafeInteger, switch: (v) => typeof v === 'boolean', list: isTexts };

const HOLDS = {
  is: (fact, value) => fact === value,
  in: (fact, value) => [fact].flat().every((one) => value.includes(one)),
  none_of: (fact, value) => ![fact].flat().some((one) => value.includes(one)),
  all_of: (fact, value) => value.every((one) => fact.includes(one)),
  below: (fact, value) => fact < value,
  at_least: (fact, value) => fact >= value,
  at_most: (fact, value) => fact <= value,
};

const isText = (fact) => typeof fact === 'string';
const TAKES = {
  is: (fact) => isText(fact) || typeof fact === 'boolean' || Number.isSafeInteger(fact),
  in: (fact) => isText(fact) || isTexts(fact),
  none_of: (fact) => isText(fact) || isTexts(fact),
  all_of: isTexts,
  below: Number.isSafeInteger,
  at_least: Number.isSafeInteger,
  at_most: Number.isSafeInteger,
};

/**
 * What a fact may be for a limit whose value is the staff's, by the type of that value: a fact of another type is as good
 * as a missing one (design 5.5), whether staff have set the value or not. A list is a list of names, and an act may be
 * about one name or about several.
 */
const ABOUT = {
  number: Number.isSafeInteger,
  switch: (fact) => fact === true || fact === false,
  list: (fact) => isText(fact) || isTexts(fact),
};

const keyIn = ({ code, value }, currency) => (value.per ? `${code}:${currency}` : code);

/** The keys of the staff limits that have no value they could have. */
const withoutValue = (values, currencies) =>
  LIMITS.filter(({ value }) => value.staff).flatMap((spec) =>
    (spec.value.per ? currencies : [null])
      .map((currency) => keyIn(spec, currency))
      .filter((key) => !FITS[spec.value.type](values[key])),
  );

/** What one limit says to these facts: `holds`, `broken`, `no_fact` or `no_value`. */
function saysTo(spec, values, facts) {
  const fact = facts[spec.fact];
  if (!TAKES[spec.op](fact)) return 'no_fact';
  if (spec.value.staff && !ABOUT[spec.value.type](fact)) return 'no_fact';
  // An empty text names no currency.
  if (spec.value.per && !(isText(facts.currency) && facts.currency !== '')) return 'no_fact';
  let value = spec.value.fixed;
  if (spec.value.staff) {
    value = values[keyIn(spec, facts.currency)];
    if (!FITS[spec.value.type](value)) return 'no_value';
  }
  return HOLDS[spec.op](fact, value) ? 'holds' : 'broken';
}

/** Whether the act may happen. `waived` is null for a version in use, which a missing value does not stop. */
function mayAct(values, act, facts, waived) {
  const named = LIMITS.filter((spec) => spec.act === act);
  return (
    named.length > 0 &&
    named.every((spec) => {
      const says = saysTo(spec, values, facts);
      if (says !== 'no_value') return says === 'holds';
      const key = keyIn(spec, facts.currency);
      return waived === null || (waived.includes(key) && values[key] === undefined);
    })
  );
}

/** The units and hits of `key` and of `a` where both have a share, and how far `key` is ahead (rules section 2). */
function compared(stages, baseline, key) {
  const sums = { units: [0, 0], hits: [0, 0], g: 0, squares: 0, w: 0 };
  for (const { shares, totals } of stages) {
    if (!(shares.a > 0 && shares[key] > 0)) continue;
    const q = shares[key] / (shares[key] + shares.a);
    [totals.a, totals[key]].forEach((total, i) => {
      // Before the first units there is no total.
      if (!total) return;
      sums.units[i] += total.n;
      sums.hits[i] += total.hits;
      const factor = 4 * (i === 1 ? 1 - q : -q);
      sums.g += factor * (total.sum - total.n * baseline);
      sums.squares +=
        factor ** 2 * (total.squares - 2 * baseline * total.sum + total.n * baseline ** 2);
      sums.w += 4 * q * (1 - q) * total.n;
    });
  }
  return { ...sums, lead: sums.w === 0 ? 0 : sums.g / sums.w };
}

function hasEnough({ measure, baseline }, { units, hits }) {
  const least = Math.min(...units);
  if (least < 50) return false;
  if (measure === 'share') return least * Math.min(baseline, 1 - baseline) >= 15;
  return Math.min(...hits) >= 100;
}

/** 1: with enough units ahead; -1: with enough units behind; 0: too few to say. */
function standing(goal, stages, key) {
  const sums = compared(stages, goal.baseline, key);
  return hasEnough(goal, sums) ? Math.sign(goal.better === 'less' ? -sums.lead : sums.lead) : 0;
}

/**
 * Whether `key` is behind by more than chance can do once in 10,000 (the bound of rules section 2). The rules ask for
 * less proof in every case, so such a version has to be stopped, however many goals and challengers there are.
 */
function isFarBehind(goal, stages, key) {
  if (standing(goal, stages, key) >= 0) return false;
  const error = 0.0001;
  const { units, g, squares } = compared(stages, goal.baseline, key);
  const n = units[0] + units[1];
  const depth = -2 * Math.log(2 * error);
  const x = (n * (depth + Math.log(1 + depth))) / 500;
  const variance = Math.max(0, squares / n - (g / n) ** 2);
  const wide = 2 * (1 + 1 / x) * Math.log(1 + Math.sqrt(1 + x) / (2 * error));
  return Math.abs(g / n) > Math.sqrt((variance / n) * wide);
}

/** Whether the figures can show `key` equal to `a`: enough units, and a lead inside the tolerance. */
function isLikeOld({ goal, stages }, key) {
  const sums = compared(stages, goal.baseline, key);
  return hasEnough(goal, sums) && Math.abs(sums.lead) < goal.tolerance * goal.baseline;
}

/** Whether the figures the verdict was made from can show `key` worse by goal `goal`. */
function isBehind({ goal, stages, guards }, key, number) {
  const of = number === 0 ? { goal, stages } : guards[number - 1];
  return of !== undefined && standing(of.goal, of.stages, key) < 0;
}

/** Whether `key` is a winner that needs no staff to look at it. A hair more than the tolerance is rounding. */
function isClean({ goal, stages, uncut }, key) {
  if (standing(goal, stages, key) <= 0) return false;
  if (goal.measure !== 'amount') return true;
  const one = compared(stages, goal.baseline, key).lead / goal.baseline;
  const other = compared(uncut, goal.uncutBaseline, key).lead / goal.uncutBaseline;
  return other >= -1e-9 && Math.abs(one - other) <= goal.tolerance + 1e-9;
}

/** Whether some counts are far from their shares: the chi-square of the rules is above 15 in every broken split. */
const isUneven = ({ drawnCounts }) =>
  drawnCounts.some(({ shares, counts }) => {
    const keys = Object.keys(shares);
    const sum = (of) => keys.reduce((total, key) => total + of[key], 0);
    const expected = (key) => (sum(counts) * shares[key]) / sum(shares);
    return keys.reduce((x, key) => x + (counts[key] - expected(key)) ** 2 / expected(key), 0) > 15;
  });

/** Whether `key` was refused at least 3 times, and three times as often as `a`. */
function isRefusedMore(refusals, code, key) {
  const row = (of) => refusals.find((one) => one.code === code && one.key === of);
  const [own, base] = [row(key), row('a')];
  return own?.refused >= 3 && own.refused * base.acts >= 3 * base.refused * own.acts;
}

/** Whether `key` was refused where `a` never was, so often that chance is out of the question. */
const isRefusedFarMore = (refusals, key) =>
  refusals.some((own) => {
    const base = refusals.find((one) => one.code === own.code && one.key === 'a');
    if (own.key !== key || own.refused < 3 || base.refused > 0) return false;
    const acts = Math.max(own.acts, own.refused);
    // A hair below the 0.001 of the rules, so that rounding decides nothing.
    return (acts / (acts + base.acts)) ** own.refused < 0.0009;
  });

export class Judge {
  now = 0;
  off = false;
  mode = 'staff_first';
  values = {};
  rev = 1;
  isConfirmed = false;
  currencies = ['EUR'];
  test = null;
  fails = false;
  isLate = false;
  toStop = null;

  constructor(world) {
    this.now = world.now;
    this.inUse = world.inUse;
    this.kept = this.fresh();
  }

  /** What `log` and `world` say after `event`: null, or the rule that is broken and why. */
  after(event, log, world) {
    this.hear(event);
    for (const entry of log) {
      const broken = this[entry.did]?.(entry, event, world);
      if (broken) return broken;
    }
    return this.stillGoing() ?? this.look(event, world);
  }

  // What an event changes by itself. The time passes first, but for a reading that comes late: it is made before.
  hear(event) {
    const { type } = event;
    if ((type === 'limits_late' || type === 'reads_fail') && !this.fails) this.kept = this.fresh();
    this.now += event.ms ?? 0;
    if (this.off && this.test) {
      this.test = { ...this.test, offMs: this.test.offMs + (event.ms ?? 0) };
    }
    if (type === 'limits_late') this.isLate = true;
    else if (type === 'reads_fail') this.fails = event.on;
    else if (type === 'switch') this.off = !event.on;
    else if (type === 'mode') this.mode = event.to;
    else if (type === 'new_currency') this.currencies = [...this.currencies, event.currency];
    else if (type === 'limits_saved') this.save(event.values, true);
    else if (type === 'list_emptied') this.save({}, this.isConfirmed);
    else if (type === 'made_incomplete') {
      const { [event.code]: _gone, ...rest } = this.values;
      this.save(rest, this.isConfirmed);
    } else if (type === 'time' && this.test) {
      this.test = { ...this.test, watchedUntil: this.now + WATCH, rev: this.rev };
    } else if (type === 'undo') {
      if (event.changed) this.inUse = { ref: 'changed by staff', facts: {} };
      this.test = { ...this.test, isReturnWanted: true };
    }
  }

  save(values, isConfirmed) {
    this.values = values;
    this.isConfirmed = isConfirmed;
    this.rev += 1;
  }

  fresh() {
    const { now, off, values, rev, test, inUse } = this;
    return { at: now, off, values, rev, test, inUse };
  }

  /** What the process of an act knows: read now, or kept from before. */
  reading() {
    if (this.fails) return this.kept;
    const { at, values, rev } = this.kept;
    this.kept = this.fresh();
    const late = this.isLate ? { at, values, rev } : {};
    this.isLate = false;
    return { ...this.kept, ...late };
  }

  /** How long the present state lasts, without the time it was switched off. */
  lasted() {
    return this.now - this.test.since - this.test.offMs;
  }

  start(_entry, event, world) {
    this.test = {
      no: world.test.no,
      by: event.by,
      state: 'running',
      since: this.now,
      offMs: 0,
      figures: null,
      dropped: [],
      winner: null,
      isReturnWanted: false,
      waived: withoutValue(this.values, this.currencies),
      watchedUntil: this.now + WATCH,
      rev: this.rev,
      before: this.inUse,
      goal: world.test.goal,
      guards: world.test.guards,
      versions: world.test.versions,
    };
  }

  act({ answer, draws }, event) {
    const { give } = answer;
    const seen = this.reading();
    this.seen = seen;
    const { test } = seen;
    const isInUse = (key) => key === 'a' || (test?.state === 'watching' && test.winner === key);
    const factsFor = (key) => factsOf(test?.versions[key] ?? seen.inUse, event, key);
    const isFine = (key) =>
      mayAct(seen.values, event.act, factsFor(key), isInUse(key) ? null : test.waived);

    const why = whyOnlyOld(seen, this.now);
    if (give !== 'none' && give !== 'a') {
      if (why) return broken(2, `${give} is given out although ${why}`);
      if (test.dropped.includes(give)) return broken(2, `${give} is given out, but it was dropped`);
      if (!isInUse(give) && !(event.part && event.unit === give)) {
        return broken(2, `${give} is given out, but it was not drawn and is not in use`);
      }
    }
    if (give !== 'none' && !isFine(give)) {
      return broken(1, `${give} does "${event.act}" although a limit refuses it`);
    }
    const isWinners = !event.part || event.unit === null || event.unit === test?.winner;
    if (!why && test.state === 'watching' && isWinners && !test.dropped.includes(test.winner)) {
      if (give !== test.winner && isFine(test.winner)) {
        return broken(7, `${test.winner} is in use and no limit refuses it, but ${give} is given`);
      }
    }
    if (give === 'none' && isFine('a')) {
      return broken(7, 'a is in use and no limit refuses it, but nothing is given');
    }

    // A draw writes the unit down: once, and never while nobody may be drawn (design 5.1).
    if (draws !== (!why && event.part ? 1 : 0))
      return broken(3, `the unit was drawn ${draws} times`);
    const drawn = !why && event.part && test.versions[event.unit] ? event.unit : null;
    if (answer.counts !== drawn) {
      return broken(3, `the unit drew ${drawn}, but is counted in ${answer.counts}`);
    }
    const isWinnerInUse = !why && test.state === 'watching' && !test.dropped.includes(test.winner);
    let wanted = drawn ?? (isWinnerInUse ? test.winner : 'a');
    if (test?.dropped.includes(wanted)) wanted = 'a';
    if (give === 'none' && wanted === 'a' && isWinnerInUse && isFine(test.winner)) {
      return broken(7, `${test.winner} is in use and no limit refuses it, but nothing is given`);
    }
    const touched = isFine(wanted) ? null : wanted;
    if (give !== wanted && !touched) return broken(3, `${wanted} is due, but ${give} is given`);
    if ((answer.touch?.key ?? null) !== touched) {
      return broken(2, `${touched} is refused, but the touch names ${answer.touch?.key}`);
    }
    const isTouched =
      touched !== null &&
      touched !== 'a' &&
      LIMITS.some(
        (spec) =>
          spec.act === event.act &&
          spec.kind === 'never' &&
          saysTo(spec, seen.values, factsFor(touched)) === 'broken',
      );
    // The test may have ended since it was read.
    if (isTouched && this.test?.no === test.no) this.toStop = touched;
    return null;
  }

  /** What touched a `never` limit in this call and was neither dropped nor taken back in it. */
  stillGoing() {
    const { toStop, test } = this;
    this.toStop = null;
    if (toStop === null || test.dropped.includes(toStop)) return null;
    if (test.isReturnWanted && test.winner === toStop) return null;
    return broken(2, `${toStop} touched a limit and goes on`);
  }

  verdict({ input }) {
    this.test = { ...this.test, figures: input };
  }

  asked({ input, move }) {
    this.refusals = input.refusals;
    const { state, by, figures, dropped, winner, versions, isReturnWanted } = this.test;
    if (this.off || isReturnWanted || state === 'waits') return null;
    const { do: does, as } = move;
    const isWatching = state === 'watching';
    const keys = isWatching ? [winner] : Object.keys(versions).filter((key) => key !== 'a');
    for (const key of keys.filter((one) => !dropped.includes(one))) {
      const isBad = isRefusedFarMore(input.refusals, key);
      const goals = figures ? [figures, ...figures.guards] : [];
      if (!isBad && !goals.some(({ goal, stages }) => isFarBehind(goal, stages, key))) continue;
      // What staff put into use is only warned of when its figures are worse.
      const isWarned = isWatching && !isBad && by === 'staff' && (does === 'warn' || as);
      const isStopped = isWatching
        ? does === 'return'
        : does === 'drop' || as === 'no_better' || as === 'broken';
      if (!isStopped && !isWarned) {
        return broken(2, `${key} is far behind or refused far too often and goes on`);
      }
    }
    return null;
  }

  /** Whether the judge sees the cause that `code` names for stopping `key`. */
  hasCause(key, code, event) {
    if (event.type === 'version_dropped' || event.type === 'touch') return event.key === key;
    if (event.type === 'act') {
      const spec = LIMITS.find((one) => one.code === code.split(':')[0]);
      const facts = factsOf(this.seen.test.versions[key], event, key);
      return spec?.kind === 'never' && saysTo(spec, this.seen.values, facts) === 'broken';
    }
    const { figures } = this.test;
    if (code === 'broken_split') return figures !== null && isUneven(figures);
    if (code.startsWith('worse:')) {
      return figures !== null && isBehind(figures, key, Number(code.slice(6)));
    }
    return isRefusedMore(this.refusals, code, key);
  }

  drop({ key, code }, event) {
    if (!this.hasCause(key, code, event)) return broken(7, `${key} is dropped without cause`);
    this.test = { ...this.test, dropped: [...this.test.dropped, key] };
    return null;
  }

  wanted({ key, code }, event) {
    if (!this.hasCause(key, code, event)) return broken(7, `${key} is stopped without cause`);
    this.test = { ...this.test, isReturnWanted: true };
    return null;
  }

  wait({ winner }) {
    this.test = { ...this.test, state: 'waits', winner, since: this.now, offMs: 0 };
  }

  apply({ winner, by }, event) {
    const { test } = this;
    if (test.dropped.includes(winner)) return broken(2, `${winner} is applied, but it was dropped`);
    if (event.type !== 'applied') {
      if (this.mode !== 'ai_applies') return broken(4, `the ${by} applies in the mode staff first`);
      if (!this.isConfirmed || withoutValue(this.values, this.currencies).length > 0) {
        return broken(4, `the ${by} applies while the limits are not complete`);
      }
      if (test.state !== 'running') return broken(4, `the ${by} applies what waits for staff`);
      if (!isClean(test.figures, winner)) return broken(4, `the ${by} applies no clean winner`);
    }
    this.test = {
      ...test,
      state: 'watching',
      winner,
      by: event.type === 'applied' ? 'staff' : by,
      since: this.now,
      offMs: 0,
      // Counted anew.
      figures: null,
    };
    this.inUse = test.versions[winner];
    return null;
  }

  return({ code }, event) {
    const { winner, isReturnWanted, by, versions, before } = this.test;
    const isByFigures = code.startsWith('worse:') || code === 'broken_split';
    if (!isReturnWanted && ((isByFigures && by === 'staff') || !this.hasCause(winner, code, event)))
      return broken(7, `${winner} is in use and taken back without cause`);
    // What somebody changed since stays.
    if (this.inUse === versions[winner]) this.inUse = before;
    this.test = null;
    return null;
  }

  end({ as }, event) {
    const { test } = this;
    const { figures, dropped } = test;
    if (as === 'applied' && this.lasted() < 14 * DAY) {
      return broken(7, `${test.winner} was not watched for 14 days`);
    }
    if (as === 'declined' && event.type !== 'applied' && this.lasted() < 30 * DAY) {
      return broken(7, `${test.winner} did not wait for 30 days`);
    }
    if (as === 'undecided' && !figures?.complete) {
      return broken(7, 'ended as undecided while results are still to come');
    }
    if (as === 'no_difference') {
      const other = figures?.challengers.find(
        (key) => !dropped.includes(key) && !isLikeOld(figures, key),
      );
      if (!figures || other) return broken(7, 'ended as no difference without cause');
    }
    if (as === 'no_better') {
      const { challengers, guards } = test.figures;
      const left = challengers.find(
        (key) =>
          !test.dropped.includes(key) &&
          ![0, ...guards.map((_, i) => i + 1)].some((goal) => isBehind(test.figures, key, goal)),
      );
      if (left) return broken(7, `${left} is stopped as no better without cause`);
    }
    if (as === 'broken' && !isUneven(test.figures))
      return broken(7, 'stopped as broken: it is not');
    this.test = null;
    return null;
  }

  /** What must hold after every event, whatever happened. */
  look(event, world) {
    if (event.type === 'time' && this.test?.isReturnWanted) {
      return broken(8, 'a return is wanted and the tick did not do it');
    }
    if (!isSame(world.inUse, this.inUse)) {
      return broken(8, `in use is ${world.inUse.ref}, it must be ${this.inUse.ref}`);
    }
    const { limits, mode, test } = world;
    if (!isSame(limits.values, this.values) || limits.rev !== this.rev) {
      return broken(5, 'the limits are not the ones staff saved');
    }
    // The same content: the next look sees that at once.
    this.values = limits.values;
    if (mode !== this.mode) return broken(5, 'the mode is not the one staff set');
    if (test) {
      const { goal, guards, versions } = this.test ?? {};
      const isKept = isSame(test.goal, goal) && isSame(test.guards, guards);
      if (!isKept || !isSame(test.versions, versions)) {
        return broken(5, 'a goal or a version changed after the start');
      }
    }
    return null;
  }
}

const broken = (rule, why) => ({ rule, why });

/** The engine freezes all it holds, so one and the same object cannot have changed. */
const isSame = (one, other) => one === other || JSON.stringify(one) === JSON.stringify(other);

/** Why nobody but `a` may act now, or null. */
function whyOnlyOld({ at, off, rev, test }, now) {
  if (test === null) return 'no test is open';
  if (off) return 'tests are switched off';
  if (test.isReturnWanted) return 'its return is wanted';
  if (now >= test.watchedUntil) return 'the watcher is silent';
  if (rev !== test.rev) return 'it was not checked with this list of limits';
  return now - at > MAX_READ_AGE ? 'what was read is older than 10 seconds' : null;
}
