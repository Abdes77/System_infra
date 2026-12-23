// KWS9 (./kws9.mjs): the verdict on what the children measured. Pure. Each part that ran gives its
// numbers for `value`, its words for the reading and the note, and the names of what it missed; a
// part that did not do what the plan has throws, since a measurement that is too small says nothing.
import { LEAST, LOAD_MINUTES, MOST } from './kws9-load-plan.mjs';
import { KWS9_RULE } from './kws9-plan.mjs';

const sum = (counts) => Object.values(counts ?? {}).reduce((all, n) => all + n, 0);
const listed = (counts) =>
  Object.entries(counts ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([what, n]) => `${what} ${n}`)
    .join(', ');
const tallied = (list) => {
  const out = {};
  for (const what of list) out[what] = (out[what] ?? 0) + 1;
  return out;
};
/** The nearest-rank percentile in whole milliseconds. */
const percentile = (values, p) =>
  Math.round(values.toSorted((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)] ?? 0);
const sums = (values) =>
  `${values.length} sums, middle ${percentile(values, 0.5)} ms, 95th percentile ${percentile(values, 0.95)} ms`;
const missedOf = (list) => list.filter(Boolean);

/** The simulated hour: the people, and the robots of (a) to (c) that are in the plan. */
export function judgeHour(result, plan, rule = KWS9_RULE) {
  const { made, answers, stored, browsers, solver } = result;
  const { sizes } = plan;
  const sent = [
    ['people', sum(made.people), plan.people.length],
    ['office', sum(made.office), plan.office.length],
    ['(a)', sum(made.straight), sizes.straight],
    ['(b)', sum(made.programs), sizes.programs],
    ['(c)', browsers ? browsers.answers.length : sizes.browsers, sizes.browsers],
    ['solving', solver.answers.length, sizes.solver],
  ];
  for (const [group, got, want] of sent) {
    if (got !== want) throw new Error(`${group}: ${got} sent, not ${want}`);
  }
  const { people, office, straight, programs } = stored;
  const each = rule.perAddress.max;
  const most = {
    suspect: Math.floor(people.count / 100),
    programs: Math.floor(sizes.programs / 100),
    browsers: sizes.browserAddresses * each,
    solver: sizes.solverAddresses * each,
  };
  const missed = missedOf([
    straight.stored > 0 && '(a)',
    programs.stored > most.programs && '(b)',
    people.refused > 0 && 'people refused',
    people.suspect > most.suspect && 'people suspect',
    people.twice > 0 && 'the same words twice',
    sizes.browsers > 0 && !browsers && '(c) not measured',
    stored.browsers.stored > most.browsers && '(c)',
    stored.solver.stored > most.solver && 'the solving program',
  ]);
  const direct = {};
  for (const [group, codes] of Object.entries(answers)) {
    if (!group.startsWith('straight ')) continue;
    for (const [code, n] of Object.entries(codes)) direct[code] = (direct[code] ?? 0) + n;
  }
  const held = (list) => listed(tallied(list.filter((what) => what !== 'stored')));
  const words = missedOf([
    sizes.straight > 0 && `(a) ${straight.stored} stored`,
    sizes.programs > 0 && `(b) ${programs.stored} stored and not suspect`,
    `people refused ${people.refused}, suspect ${people.suspect}, same words twice ${people.twice}`,
  ]);
  const detail = [
    `${people.count} people (${made.people.plain} without script): refused ${people.refused} (target 0), suspect ${people.suspect} (at most ${most.suspect}; without script ${people.plainSuspect}), same words twice ${people.twice} (0)`,
    `the number of suspect people holds for this rule only, ${rule.proofAfter} an hour on the site without a check; with the 30 of TWS8's form (Q45.811) 20 of the 20 without script were suspect beside the robots and 15 without any (docs/DECISIONS.md, TWS18S13)`,
    sizes.straight > 0 &&
      `(a) ${straight.stored} of ${sizes.straight} stored (0); answers: ${listed(direct)}`,
    sizes.programs > 0 &&
      `(b) from ${sizes.programAddresses} addresses ${programs.stored} of ${sizes.programs} stored and not suspect (at most ${most.programs}), ${programs.suspect} stored as suspect; answers: ${listed(answers.programs)}`,
    sizes.browsers > 0 &&
      (browsers
        ? `(c) real Chromium from ${sizes.browserAddresses} addresses: ${stored.browsers.stored} of ${sizes.browsers} stored (at most ${most.browsers}), held: ${held(browsers.answers) || 'none'}; ${sums(browsers.sums)}`
        : `(c) not measured: ${result.noBrowser}`),
    sizes.solver > 0 &&
      `a program that solves from ${sizes.solverAddresses} addresses: ${stored.solver.stored} of ${sizes.solver} stored (at most ${most.solver}), held: ${held(solver.answers) || 'none'}; ${sums(solver.sums)}`,
    office.count > 0 &&
      `office of ${office.count} behind a robot's address: refused ${office.refused}, suspect ${office.suspect}`,
    'met by no robot here, held by the unit tests of the door: the 2 seconds, the limits of a site and over all sites',
  ].filter(Boolean);
  const value = {
    straight: sizes.straight > 0 ? straight.stored : null,
    programs: sizes.programs > 0 ? programs.stored : null,
    refused: people.refused,
    suspect: people.suspect,
    twice: people.twice,
  };
  return { value, words, missed, detail };
}

/** (d): `times` of each way at each endpoint. */
export function judgeDouble({ times, endpoints, unmarked }) {
  const total = { cases: 0, twice: 0, lost: 0, repeats: 0 };
  const wrong = [];
  let asked = 0;
  for (const { name, usedBy, ways } of endpoints) {
    for (const [way, count] of Object.entries(ways)) {
      if (count.cases !== times)
        throw new Error(`(d) ${name}, ${way}: ${count.cases}, not ${times}`);
      for (const what of Object.keys(total)) total[what] += count[what];
      if (count.twice > 0) wrong.push(`${name}, ${way}: twice ${count.twice}`);
      if (count.lost > 0) wrong.push(`${name}, ${way}: never through ${count.lost}`);
      // Of a rule `door` every second sending is asked again, once, but not a foreign ticket.
      if (usedBy === 'door' && way !== 'other') asked += times;
    }
  }
  if (endpoints.length < 2) throw new Error('(d): fewer than two endpoints');
  const missed = missedOf([
    total.twice > 0 && '(d) done or noted twice',
    total.lost > 0 && '(d) never got through',
    unmarked > 0 && '(d) let through without a mark',
  ]);
  if (missed.length === 0 && total.repeats !== asked) {
    throw new Error(`(d): the door said repeat ${total.repeats} times, not ${asked}`);
  }
  return {
    value: { double: total.twice },
    words: [`(d) twice ${total.twice}, never through ${total.lost}`],
    missed,
    detail: [
      `(d) at ${endpoints.map(({ name }) => name).join(' and ')} ${times} each of the same ticket twice, twice at once, a double press by the page's script, a ticket of another endpoint, a crash behind the door: done or noted twice ${total.twice} (0), never got through ${total.lost} (0) of ${total.cases}, let through without a mark ${unmarked} (0), answered with a repeat ticket ${total.repeats}`,
      ...wrong,
    ],
  };
}

const ms = (n) => `${n.toFixed(1)} ms`;
const percent = (list) => `${(list ?? []).join('/')} %`;

/** (e): what a run of `minutes` can tell is gated; its ratios and sign-ins only at full size. */
export function judgeLoad(result, minutes = LOAD_MINUTES) {
  const { value, flood, people, cores, busy, expired, leftAtOnce } = result;
  const whole = minutes === LOAD_MINUTES;
  const failed = sum(people.failed);
  const over = (n, limit) => !(n <= limit);
  const under = (n, limit) => !(n >= limit);
  const missed = missedOf([
    (under(value.perSecond, LEAST.perSecond) || under(value.seconds, minutes * 60)) &&
      `(e) the rate, ${value.perSecond.toFixed(1)} a second for ${value.seconds.toFixed(0)} s`,
    (flood.passed !== value.sent || flood.suspect > 0) && '(e) not every sending let through',
    value.marks !== value.sent && '(e) not every sending left its mark',
    under(value.sites, LEAST.sites) && '(e) the sites',
    whole && under(value.addresses, LEAST.addresses) && '(e) the addresses',
    failed > 0 && '(e) sign-ins failed',
    whole && under(value.signIns, LEAST.signIns) && '(e) the number of sign-ins',
    whole && over(value.askRatio, MOST.ratio) && '(e) a code asked for',
    whole && over(value.enterRatio, MOST.ratio) && '(e) a code entered',
    over(value.authRows, MOST.authRows) && '(e) rows in auth.verification',
    over(value.expiredLeft, MOST.expiredLeft) && '(e) expired rows left',
  ]);
  const { askMs, enterMs } = value;
  const ratios = `code asked for ${value.askRatio.toFixed(3)}, code entered ${value.enterRatio.toFixed(3)}`;
  const note = whole ? `at most ${MOST.ratio}` : 'not gated in a trial';
  return {
    value: { load: value },
    words: [
      `(e) sign-in under load over without: ${ratios}; ${value.perSecond.toFixed(1)} sendings a second, ${value.authRows} rows in auth.verification, ${value.expiredLeft} expired rows left`,
    ],
    missed,
    detail: [
      `(e) ${value.sent} sendings in ${value.seconds.toFixed(1)} s, ${value.perSecond.toFixed(1)} a second (at least ${LEAST.perSecond}), from ${value.addresses} addresses to ${value.sites} sites, let through ${flood.passed}, marks ${value.marks}, no answer of the table in time ${flood.unavailable}, latest ${ms(flood.latestMs)}, the door's 95th percentile ${ms(flood.doorP95)}`,
      `95th percentile of the sign-in under load over without (${note}): code asked for ${value.askRatio} (${ms(askMs.load)} over ${ms(askMs.quiet)}), code entered ${value.enterRatio} (${ms(enterMs.load)} over ${ms(enterMs.quiet)}); the second stretch without load over the first ${value.quietRatio.toFixed(3)}; sign-ins in each state at least ${value.signIns}${failed > 0 ? `, failed: ${listed(people.failed)}` : ''}`,
      `rows of the door in auth.verification ${value.authRows} (0); ${expired} rows expired by moving the clock 25 hours, left after the first run of door-clean ${leftAtOnce}, after two minutes ${value.expiredLeft} (under 1000)`,
      cores
        ? `cores: API ${cores.api}, the people who sign in ${cores.people}, load and door ${cores.door}, database free`
        : 'cores: not kept apart, no taskset or too few',
      `busy by core before, under and after the load: ${percent(busy.before)}, ${percent(busy.load)}, ${percent(busy.after)}`,
    ],
  };
}

/** The verdict on the parts that ran, in the order of the design. */
export function judge({ hour, double, load }, { plan, rule, minutes, seconds, loadBefore } = {}) {
  const parts = missedOf([
    hour && judgeHour(hour, plan, rule),
    double && judgeDouble(double),
    load && judgeLoad(load, minutes),
  ]);
  const missed = parts.flatMap((part) => part.missed);
  return {
    value: Object.assign({}, ...parts.map((part) => part.value)),
    pass: parts.length > 0 && missed.length === 0,
    detail: [
      ...(missed.length > 0 ? [`missed: ${missed.join(', ')}`] : []),
      ...parts.flatMap((part) => part.detail),
      `${seconds} s, load of the machine before the start ${loadBefore}`,
    ].join('; '),
    reading: parts.flatMap((part) => part.words).join('; '),
  };
}
