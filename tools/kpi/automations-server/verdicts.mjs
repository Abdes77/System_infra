// What each part of KSI 3, KSI 5 and KSI 11 has to measure, and the verdict on what was measured.
// Pure: the tests hand in made-up readings.
//
// A reading is `{ value, pass, target, detail, missed, short }`. `missed`: the number is off its
// target. `short` says where less was measured than the part promises; such a reading never passes,
// whatever its number, and is never recorded.
import { percentile } from '../limits.mjs';

export const PICK = {
  tenants: 5000,
  automations: 10,
  versions: 20,
  switches: 500,
  picks: 5000,
  warmUp: 200,
  atOnce: 8,
  cold: 1000,
  puts: 500,
  /** The day of a tenant whose totals are put: so many units. */
  putTenants: 20,
  putUnits: 100,
  p95Ms: 10,
};

export const SWITCH = {
  rounds: 1000,
  /** The runner had run under the old state at most this long before: a memory of a second shows. */
  seenWithinMs: 1000,
  /** Of each kind of change at least so many. */
  ofEach: 40,
};
/** What is changed; `tenant_key`: one automation of one tenant. */
export const CHANGES = [
  'put_back',
  ...['freeze', 'base'].flatMap((what) =>
    ['all', 'automation', 'tenant', 'tenant_key'].map((scope) => `${what} ${scope}`),
  ),
];

export const UNITS = { kills: 500, processes: 60, tenants: 20, old: 50 };
/**
 * Where a run is killed. `picked`: it has its version and did nothing. `committed`: its act and its
 * unit are stored. `totals`: the platform answered the totals, the run has not gone on. `done`: the
 * run is over and nobody was told.
 */
export const POINTS = ['picked', 'committed', 'totals', 'done'];
/** The figures of the test automation and the hours after which each is finished. */
export const FIGURES = { opened: 24, kept: 336 };

export const IDS = { pick: 'KSI5-pick', switches: 'KSI11', units: 'KSI3-units' };
export const TARGETS = {
  [IDS.pick]: `p95 <= ${PICK.p95Ms} ms over ${PICK.picks} picks, ${PICK.tenants} tenants, ${PICK.automations} automations`,
  [IDS.switches]: `0 of ${SWITCH.rounds} runs begun after a change differ from it`,
  [IDS.units]: `units and totals equal the committed acts in ${UNITS.kills} of ${UNITS.kills}`,
};

const round = (n) => (n === null ? null : Math.round(n * 100) / 100);
const three = (values) =>
  [0.5, 0.95, 0.99].map((p) => `p${p * 100} ${round(percentile(values, p))}`).join(', ');
const lessThan = (list) =>
  list
    .filter(([, got, least]) => !(got >= least))
    .map(([what, got, least]) => `${what}: ${got} of ${least}`);

function reading(id, { value, met, detail, short }) {
  const pass = met && short.length === 0;
  return { value, target: TARGETS[id], pass, detail, missed: !met, short };
}

/** The reading of a part that broke before it had one. */
export function brokenReading(id, error) {
  const why = error instanceof Error ? error.message : String(error);
  return {
    value: null,
    target: TARGETS[id],
    pass: false,
    detail: '',
    missed: false,
    short: [`broke: ${why}`],
  };
}

/** What stands against exit 0 with `--gate`. */
export function gateProblems(readings) {
  return Object.entries(readings).flatMap(([id, one]) => [
    ...one.short.map((what) => `${id} measured less than it says: ${what}`),
    ...(one.missed ? [`${id} misses its target (${one.target}): ${one.value}`] : []),
  ]);
}

// ---------- KSI 5, part pick ----------

/**
 * `rows`: what the platform tables hold. `picks`, `cold`, `puts`: milliseconds. `wrong`: picks that
 * did not get the version the rows say. `putRight`: totals on the platform that hold all units.
 */
export function pickReading({ rows, picks, cold, puts, based, wrong, putRight }) {
  const short = lessThan([
    ['tenants', rows.tenants, PICK.tenants],
    ['automations', rows.automations, PICK.automations],
    ['versions of each', rows.versions, PICK.versions],
    ['tenant switches', rows.switches, PICK.switches],
    ['picks', picks.length, PICK.picks],
    ['cold picks', cold.length, PICK.cold],
    ['puts of totals', puts.length, PICK.puts],
    ['totals on the platform', putRight, PICK.putTenants],
  ]);
  if (wrong > 0) short.push(`${wrong} picks did not get the version the rows say`);
  const p95 = round(percentile(picks, 0.95));
  return reading(IDS.pick, {
    value: p95,
    met: p95 !== null && p95 <= PICK.p95Ms,
    short,
    detail:
      `ms until the run begins: ${three(picks)} of ${picks.length} picks, ${PICK.atOnce} at once ` +
      `(${based} got the text of the code by a switch); cold contents: ${three(cold)} of ` +
      `${cold.length}; putTotals of a day of ${PICK.putUnits} units: ${three(puts)} of ${puts.length}`,
  });
}

// ---------- KSI 11 ----------

const same = (a, b) => a.number === b.number && a.freeze === b.freeze;

/**
 * One round: `before` and `after` are runs, each with what it got and what held (`{ number, freeze,
 * text }`); `committedAt` and `begunAt` are of the database's clock, `seenMs` lies between the two
 * runs. Not counted: `early` (not begun after the commit), `unseen` (the change changes nothing for
 * this run, or the process has not seen the old state just before: such a round passes by luck).
 */
export function judgeRound({ before, after, committedAt, begunAt, seenMs }) {
  if (!(begunAt > committedAt)) return 'early';
  if (same(before.holds, after.holds) || !(seenMs <= SWITCH.seenWithinMs)) return 'unseen';
  const right = ({ got, holds }) => same(got, holds) && got.text === holds.text;
  return right(before) && right(after) ? 'follows' : 'differs';
}

export function switchReading(rounds) {
  const judged = rounds.map((one) => ({ ...one, verdict: judgeRound(one) }));
  const counted = judged.filter(({ verdict }) => verdict === 'follows' || verdict === 'differs');
  const differ = counted.filter(({ verdict }) => verdict === 'differs');
  const byKind = CHANGES.map((kind) => [kind, counted.filter((one) => one.kind === kind).length]);
  const short = lessThan([
    ['rounds', counted.length, SWITCH.rounds],
    ...byKind.map(([kind, n]) => [`rounds of ${kind}`, n, SWITCH.ofEach]),
  ]);
  const gaps = counted.map((one) => (one.begunAt - one.committedAt) / 1000);
  const seen = counted.map((one) => one.seenMs);
  const wrong = CHANGES.map((kind) => [kind, differ.filter((one) => one.kind === kind).length])
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${n} after ${kind}`);
  return reading(IDS.switches, {
    value: differ.length,
    met: differ.length === 0,
    short,
    detail:
      `${differ.length} of ${counted.length} runs differ${wrong.length ? ` (${wrong.join(', ')})` : ''}; ` +
      `${byKind.map(([kind, n]) => `${kind} ${n}`).join(', ')}; begun after the commit by ` +
      `${round(percentile(gaps, 0.5))} ms (median; least ${round(percentile(gaps, 0))}, most ${round(percentile(gaps, 1))}), ` +
      `last run under the old state at most ${round(percentile(seen, 1))} ms before; ` +
      `${judged.length - counted.length} rounds not counted`,
  });
}

// ---------- KSI 3, part units ----------

const HOUR = 3_600_000;
const unitName = (row) => `${row.tenant} ${row.unit} ${row.number}`;
const dayName = (row) => `${row.tenant} ${row.number} ${row.day}`;
const groupBy = (rows, nameOf) => {
  const groups = new Map();
  for (const row of rows) {
    const name = nameOf(row);
    const group = groups.get(name);
    if (group) group.push(row);
    else groups.set(name, [row]);
  }
  return groups;
};
const count = (rows, pick) => rows.filter(pick).length;
const sum = (rows, pick) => rows.reduce((total, row) => total + pick(row), 0);

/** The rows of units that the committed acts call for, by `unitName`; `now` in milliseconds. */
function unitsOfActs(acts, now) {
  const rows = new Map();
  for (const [name, own] of groupBy(acts, unitName)) {
    const first = own.reduce((a, b) => (b.at < a.at ? b : a));
    rows.set(name, {
      tenant: first.tenant,
      number: first.number,
      day: first.day,
      runs: own.length,
      failures: count(own, (act) => act.failed),
      touches: count(own, (act) => act.touched),
      mosts: 0,
      tokens: sum(own, (act) => act.tokens),
      figures: Object.keys(FIGURES)
        .filter((key) => now - first.at >= FIGURES[key] * HOUR)
        .sort()
        .join(),
    });
  }
  return rows;
}

/** The totals those units call for, by `dayName`. */
function totalsOfUnits(units) {
  const rows = new Map();
  for (const [name, own] of groupBy(units.values(), dayName)) {
    const finished = (key) => count(own, (unit) => unit.figures.split(',').includes(key));
    const runs = sum(own, (unit) => unit.runs);
    const kept = finished('kept');
    const opened = finished('opened');
    rows.set(name, {
      units: own.length,
      runs,
      failures: count(own, (unit) => unit.failures > 0),
      touches: count(own, (unit) => unit.touches > 0),
      mosts: 0,
      seq: runs + kept + opened,
      kept,
      opened,
    });
  }
  return rows;
}

/** The members in which `row` is not `wanted`, as a text; '' when it is the same. */
function unlike(row, wanted) {
  if (!row) return 'missing';
  return Object.keys(wanted)
    .filter((key) => row[key] !== wanted[key])
    .map((key) => `${key} ${row[key]}, not ${wanted[key]}`)
    .join('; ');
}

/**
 * Compares the rows of units and totals with a count of the committed acts, made here and by none
 * of the product's statements. Answers what is wrong by `unitName` and by `dayName`; a row no act
 * explains is wrong as well.
 */
export function compare({ acts, units, totals, now }) {
  const wanted = unitsOfActs(acts, now);
  const wantedTotals = totalsOfUnits(wanted);
  const wrongOf = (rows, wantedRows, nameOf) => {
    const wrong = new Map();
    const there = new Map(rows.map((row) => [nameOf(row), row]));
    for (const [name, row] of wantedRows) {
      const why = unlike(there.get(name), row);
      if (why) wrong.set(name, why);
    }
    for (const name of there.keys())
      if (!wantedRows.has(name)) wrong.set(name, 'no act explains it');
    return wrong;
  };
  return {
    units: wrongOf(units, wanted, unitName),
    totals: wrongOf(totals, wantedTotals, dayName),
    dayOfUnit: new Map([...wanted].map(([name, row]) => [name, dayName(row)])),
  };
}

/**
 * Whether a kill hit its run at its point: the process died of the signal, the run had said that it
 * is there and had not gone on, and its act is stored exactly when the point lies behind the commit.
 */
export function isAtPoint(kill, actsOfRun) {
  return (
    kill.signal === 'SIGKILL' &&
    kill.reached === true &&
    kill.passed === false &&
    actsOfRun === (kill.point === 'picked' ? 0 : 1)
  );
}

/**
 * `planned`: the units, `{ tenant, unit, number, old }`. `kills`: one per killed run, `{ tenant,
 * unit, run, point, pid, signal, reached, passed }`. `whole`: the ids of the runs that ran to their
 * end. `stale`: totals that were wrong before the job ran. `jobs`: how often it ran, and tenants.
 */
export function unitsReading({ planned, kills, whole, acts, units, totals, now, stale, jobs }) {
  const wrong = compare({ acts, units, totals, now });
  const actsOf = groupBy(acts, (act) => act.run);
  const actsOfRun = (run) => actsOf.get(run)?.length ?? 0;
  const counted = kills.filter((kill) => isAtPoint(kill, actsOfRun(kill.run)));
  const nameOf = (one) => `${one.tenant} ${one.unit}`;
  const killed = new Set(counted.map(nameOf));
  const ran = new Set(whole.filter((one) => actsOfRun(one.run) === 1).map(nameOf));
  const twice = planned.filter((one) => killed.has(nameOf(one)) && ran.has(nameOf(one)));
  const right = twice.filter((one) => {
    const name = unitName(one);
    return !wrong.units.has(name) && !wrong.totals.has(wrong.dayOfUnit.get(name));
  });
  const byPoint = POINTS.map((point) => [point, count(counted, (kill) => kill.point === point)]);
  const processes = new Set(counted.map((kill) => kill.pid)).size;
  const old = count(twice, (one) => one.old);
  const short = lessThan([
    ['kills of runs', counted.length, UNITS.kills],
    ...byPoint.map(([point, n]) => [`kills at ${point}`, n, UNITS.kills / POINTS.length]),
    ['killed processes', processes, UNITS.processes],
    ['units killed once and run to the end once', twice.length, UNITS.kills],
    ['tenants', new Set(twice.map((one) => one.tenant)).size, UNITS.tenants],
    ['units that began 20 to 170 days ago', old, UNITS.old],
    ['tenants with a run of automations.results', jobs.ran, jobs.tenants],
    ['totals the job had to repair', stale, 1],
  ]);
  const examples = [...wrong.units, ...wrong.totals]
    .slice(0, 5)
    .map(([name, why]) => `${name}: ${why}`);
  const wrongRows = wrong.units.size + wrong.totals.size;
  return reading(IDS.units, {
    value: right.length,
    met: right.length === twice.length && wrongRows === 0,
    short,
    detail:
      `${right.length} of ${twice.length} units right, with their totals; ${counted.length} runs killed in ` +
      `${processes} processes (${byPoint.map(([point, n]) => `${point} ${n}`).join(', ')}), ` +
      `${kills.length - counted.length} kills not counted; ${acts.length} acts, ${old} units of old days, ` +
      `${totals.length} totals, ${stale} of them wrong before the job` +
      `${wrongRows ? `; ${wrong.units.size} units and ${wrong.totals.size} totals wrong, such as ${examples.join(' | ')}` : ''}`,
  });
}
