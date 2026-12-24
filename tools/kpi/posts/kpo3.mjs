// KPO3 (docs/design/part-58.md, section 11): 5,000 documents, hostile ones too, through `checkPost`, and
// what it lets through the whole way to a pretended network that judges with code of its own. 0 may be
// refused there, for whatever reason, and neither side may throw. That the 0 is not reached by refusing
// everything is shown by the accepted pairs of document and channel and by an accepted document exactly at
// each number of each rule file; that the network does not take everything, by the planted faults.
import { inspect } from 'node:util';
import { logRow } from '../k3.mjs';
import { record, repoRoot } from '../lib.mjs';
import { documentAt, GROUPS } from './kpo3-documents.mjs';
import { ALL_NUMBERS, reachedBy } from './kpo3-limits.mjs';
import { formsOf, NETWORKS, rulesOf } from './kpo3-parts.mjs';
import { findPlant, plantsOf } from './kpo3-plants.mjs';
import { judgeCase } from './kpo3-send.mjs';

export const SEED = 5803;
export const DOCUMENTS = 5_000;
export const LEAST = {
  documents: DOCUMENTS,
  seconds: 60,
  accepted: 1_500,
  perNetwork: 150,
  perForm: 20,
  goodShare: 0.95,
};
const PLANTS_SECONDS = 120;
const TARGET = `0 of >= ${DOCUMENTS} documents accepted and refused, 0 exceptions, under ${LEAST.seconds} s`;

const whole = (n) => n.toLocaleString('en-US');
const secondsSince = (start) => (performance.now() - start) / 1000;

/** Anything as one line of ASCII: a hostile text must not act on whoever reads it. */
export function escaped(value, most = 1_500) {
  const options = { depth: 8, maxStringLength: 400, maxArrayLength: 12, breakLength: Infinity };
  const text = inspect(value, { ...options, compact: true, customInspect: false });
  const ascii = text.replace(
    /[^\x20-\x7e]/g,
    (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return ascii.length > most ? `${ascii.slice(0, most)} ...` : ascii;
}

/** Judges `documents` documents of `seed`. The same two give the same numbers, but for `seconds`. */
export function measure({ seed = SEED, documents = DOCUMENTS } = {}) {
  const start = performance.now();
  const groups = Object.fromEntries(GROUPS.map((group) => [group, { of: 0, some: 0, whole: 0 }]));
  const cells = {};
  const reached = new Set();
  const disagreements = [];
  const exceptions = [];
  for (let index = 0; index < documents; index += 1) {
    const kase = documentAt(seed, index);
    const { pairs, isWhole, exceptions: thrown } = judgeCase(kase, seed);
    const about = { index, group: kase.group, how: kase.how ?? kase.at ?? null };
    for (const what of thrown) exceptions.push({ ...about, what, doc: escaped(kase.doc) });
    const group = groups[kase.group];
    group.of += 1;
    if (pairs.some((one) => one.codes.length === 0)) group.some += 1;
    if (isWhole && pairs.length > 0) group.whole += 1;
    for (const { id, network, form, codes, sent } of pairs) {
      const key = `${network} ${form}`;
      cells[key] ??= { accepted: {}, refused: 0, codes: {} };
      if (codes.length > 0) {
        cells[key].refused += 1;
        for (const code of codes) cells[key].codes[code] = (cells[key].codes[code] ?? 0) + 1;
        continue;
      }
      const isStanding = sent !== null && sent.refused === null;
      if (isStanding) {
        cells[key].accepted[kase.group] = (cells[key].accepted[kase.group] ?? 0) + 1;
        for (const path of reachedBy(sent, network)) reached.add(`${network}:${path}`);
      } else if (sent !== null) {
        const channel = kase.doc.channels[id];
        const { media, link } = sent.plan ?? {};
        const said = { channel: escaped(channel), files: escaped(media), link: escaped(link) };
        disagreements.push({ ...about, network, form, code: sent.refused, ...said });
      }
    }
  }
  return {
    seed,
    documents,
    groups,
    cells,
    reached: [...reached].sort(),
    disagreements,
    exceptions,
    seconds: secondsSince(start),
  };
}

const sum = (numbers) => numbers.reduce((all, n) => all + n, 0);
const acceptedOf = (cell) => sum(Object.values(cell?.accepted ?? {}));

/** What stands against the gate, a line each; none: it is passed. */
export function gateProblems({
  documents,
  groups,
  cells,
  reached,
  disagreements,
  exceptions,
  seconds,
}) {
  const problems = [];
  const atLeast = (what, n, least) => {
    if (n < least) problems.push(`${what}: ${whole(n)}, at least ${whole(least)} expected`);
  };
  if (disagreements.length > 0) problems.push(`accepted and refused: ${disagreements.length}`);
  if (exceptions.length > 0) problems.push(`exceptions: ${exceptions.length}`);
  atLeast('documents', documents, LEAST.documents);
  if (!(seconds < LEAST.seconds))
    problems.push(`${seconds.toFixed(1)} s, under ${LEAST.seconds} s expected`);
  atLeast(
    'documents accepted on some channel',
    sum(Object.values(groups).map((g) => g.some)),
    LEAST.accepted,
  );
  for (const network of NETWORKS) {
    const forms = formsOf(rulesOf(network)).map((form) => [
      form,
      acceptedOf(cells[`${network} ${form}`]),
    ]);
    atLeast(`accepted pairs of ${network}`, sum(forms.map(([, n]) => n)), LEAST.perNetwork);
    for (const [form, n] of forms)
      atLeast(`accepted pairs of ${network} ${form}`, n, LEAST.perForm);
  }
  const { of, whole: right } = groups.good;
  if (!(right >= LEAST.goodShare * of && of > 0)) {
    problems.push(
      `good documents accepted: ${right} of ${of}, at least ${100 * LEAST.goodShare} % expected`,
    );
  }
  for (const { network, path } of ALL_NUMBERS) {
    if (!reached.includes(`${network}:${path}`)) {
      problems.push(`no accepted document stands exactly at ${network}:${path}`);
    }
  }
  return problems;
}

export function print(result, say) {
  const { seed, documents, groups, cells, reached, disagreements, exceptions, seconds } = result;
  say(`KPO3: seed ${seed}, ${whole(documents)} documents`);
  say('group: documents | accepted on some channel | accepted whole');
  for (const [group, one] of Object.entries(groups)) {
    say(`  ${group}: ${one.of} | ${one.some} | ${one.whole}`);
  }
  say(
    `network and form: accepted pairs (${GROUPS.join(', ')}) | refused by the check, most frequent codes`,
  );
  for (const [key, cell] of Object.entries(cells).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const codes = Object.entries(cell.codes)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const by = GROUPS.map((group) => cell.accepted[group] ?? 0).join(', ');
    const why = codes.map(([code, n]) => `${code} ${n}`).join(', ');
    say(`  ${key}: ${acceptedOf(cell)} (${by}) | ${cell.refused}${why === '' ? '' : `: ${why}`}`);
  }
  say(
    `numbers of the rule files with an accepted document at them: ${reached.length} of ${ALL_NUMBERS.length}`,
  );
  for (const one of exceptions.slice(0, 10)) say(`EXCEPTION ${escaped(one, 3_000)}`);
  const seen = {};
  for (const one of disagreements) {
    const kind = `${one.network} ${one.code}`;
    seen[kind] = (seen[kind] ?? 0) + 1;
    // The first three of each kind: the hundredth of one kind says nothing new.
    if (seen[kind] > 3) continue;
    const { index, group, network, form, code, how } = one;
    say(`DISAGREEMENT ${network} ${form}: ${code}; document ${index}, ${group}, ${escaped(how)}`);
    say(`  channel ${one.channel}`);
    say(`  files ${one.files}; link ${one.link}`);
  }
  for (const [kind, n] of Object.entries(seen)) say(`  ${kind}: ${n}`);
  say(
    `KPO3: accepted and refused ${disagreements.length}, exceptions ${exceptions.length}, ${seconds.toFixed(1)} s`,
  );
}

/** The reading of autobuild/kpi.json. */
export function readingOf(result) {
  const { documents, groups, cells, reached, disagreements, exceptions, seconds, seed } = result;
  const problems = gateProblems(result);
  const pairs = sum(Object.values(cells).map(acceptedOf));
  return {
    value: disagreements.length,
    target: TARGET,
    pass: problems.length === 0,
    detail: [
      ...problems,
      `${whole(documents)} documents, seed ${seed}`,
      `${exceptions.length} exceptions`,
      `${whole(sum(Object.values(groups).map((g) => g.some)))} accepted, ${whole(pairs)} pairs`,
      `at ${reached.length} of ${ALL_NUMBERS.length} numbers`,
      `${seconds.toFixed(1)} s`,
    ].join('; '),
  };
}

/** Writes the reading and its row of the log. */
export function writeRecord(result, step = null, root = repoRoot) {
  const { entry } = record('KPO3', readingOf(result), [], root);
  const date = new Date().toISOString().slice(0, 10);
  const note = `${entry.pass ? 'target met' : 'target missed'}; ${entry.detail}`;
  logRow(
    root,
    `| ${date} | ${step ?? ''} | KPO3 | ${entry.value} accepted and refused | ${note} |`,
  );
  return entry;
}

export const plantNames = () => plantsOf().map(({ name }) => name);

/** What stands against the gate of the planted faults. */
export function plantProblems(results, seconds, isAll = true) {
  const missed = results.filter((one) => !one.found);
  return [
    ...missed.map(({ name }) => `not found: ${name}`),
    ...(isAll && results.length < ALL_NUMBERS.length
      ? [`${results.length} planted faults for ${ALL_NUMBERS.length} numbers of the rule files`]
      : []),
    ...(seconds < PLANTS_SECONDS
      ? []
      : [`${seconds.toFixed(1)} s, under ${PLANTS_SECONDS} s expected`]),
  ];
}

function runPlants({ plant, seed }, say) {
  const start = performance.now();
  const plants = plantsOf().filter(({ name }) => plant === 'all' || plant === name);
  const results = plants.map((one) => {
    const result = findPlant(one, seed);
    const how = result.found ? `document ${result.documents}, ${result.code}` : 'NOT FOUND';
    say(`  ${one.name}: ${how}`);
    return result;
  });
  const seconds = secondsSince(start);
  say(`planted faults of KPO3: seed ${seed}, ${seconds.toFixed(1)} s`);
  const problems = plantProblems(results, seconds, plant === 'all');
  for (const problem of problems) say(problem);
  say(`plants: ${results.filter((one) => one.found).length} of ${results.length} found`);
  return problems;
}

/** Runs what the arguments of `posts.mjs` ask for; the problems it answers with fail a gate. */
export function run(args, say = console.log, root = repoRoot) {
  if (args.plant !== null) return runPlants({ plant: args.plant, seed: args.seed ?? SEED }, say);
  const result = measure({ seed: args.seed ?? SEED, documents: args.documents ?? DOCUMENTS });
  print(result, say);
  const problems = gateProblems(result);
  for (const problem of problems) say(`GATE: ${problem}`);
  if (args.isRecord) {
    writeRecord(result, args.step, root);
    say('KPO3: recorded in autobuild/kpi.json and docs/KPI_LOG.md');
  }
  return problems;
}
