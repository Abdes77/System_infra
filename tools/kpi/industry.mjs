// The runner of the industry figures (part 48): `node tools/kpi/industry.mjs --only KIP<n> --gate`
// finds the figure's own file, judges it and writes it down. A track adds one file and touches no
// shared list.
//
// A KPI file is `tools/kpi/industry/KIP<n>.mjs` (`^KIP[1-9][0-9]{0,2}\.mjs$`), plain JavaScript for
// Node, with these exports and no work at import:
//
//   export const id = 'KIP10';             // equal to the file's name
//   export const track = 'TIP10';          // ^[A-Z][A-Z0-9]{1,9}$; the reading is 'TIP10-KIP10'
//   export const title = 'Codes read from pictures';
//   export const figures = [               // 1 to 8, the first is the reading's main value;
//     // keys unique, ^[a-z][A-Za-z0-9]{0,39}$
//     { key: 'read', says: 'pictures read', atLeast: 95, unit: '%' }, // exactly one of atMost,
//     { key: 'wrong', says: 'read wrongly', atMost: 0 },             // atLeast, exactly: a finite
//   ];                                                               // number; unit may be missing
//   export async function measure({ root, quick, log }) { // log(line) prints; quick: a small run
//     return { values: { read: 97.5, wrong: 0 }, detail: '60 pictures, seed 48' };
//     // or { notMeasured: 'why' }; or it throws
//   }
//
// Helpers of a figure stand in a folder of their own, `tools/kpi/industry/<name>/` (folders are not
// looked into). Whoever widens a figure adds an entry to `figures`; the file stays the one of its
// `id`, and `track` stays the track that made it: KIP4 is `TIP8-KIP4` also when TIP4 measures it,
// KIP13 is `TIP11-KIP13` also in TIP12. The column "Step" of the log says who measured.
//
// The runner judges, never the file. A figure is met when its value is a finite number inside its
// target. Everything else is a miss: a value that is missing, `null`, `NaN` or a text; a key in
// `values` that no figure declares; an answer that is no object; `notMeasured`; a throw or a
// rejected promise; a file that ends the process. A miss is written down too, never as a pass.
// `track` and `figures` count as they stand after the import: a change in `measure` moves no target.
//
// Options: `--only KIP1` or `--only KIP1,KIP2` (in that order, one after the other); `--gate`;
// `--no-write` (the full measurement, judged as ever, nothing written; allowed with `--gate`);
// `--quick` (a small run for repairing: prints, writes nothing, not with `--gate`); `--list` alone
// prints id, track, title and targets. Exit 1 with or without `--gate`: a fault of the options, of
// the folder or of a file's exports, `measure` that throws or answers something unreadable (no
// object, or neither `values` nor a text `notMeasured`), a process ended by the file. A plain miss
// exits 1 with `--gate`, else 0.
//
// The reading goes into autobuild/kpi.json under `<track>-<id>` (`value` the first figure's, null
// when not measured) with a row of docs/KPI_LOG.md. The step is `INDUSTRY_STEP`, else the step of
// the run, else `manual`.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logRow, stepTag } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const FOLDER = join(dirname(fileURLToPath(import.meta.url)), 'industry');
const SHOWN_FOLDER = 'tools/kpi/industry';
const FILE_NAME = /^KIP[1-9][0-9]{0,2}\.mjs$/;
const ID = /^KIP[1-9][0-9]{0,2}$/;
const TRACK = /^[A-Z][A-Z0-9]{1,9}$/;
const KEY = /^[a-z][A-Za-z0-9]{0,39}$/;
const KINDS = { atMost: 'at most', atLeast: 'at least', exactly: 'exactly' };
const USAGE = 'use --only KIP<n>[,KIP<n>] [--gate] [--no-write] [--quick], or --list alone';

/** The options; anything unknown or contradictory throws. */
export function parseArgs(argv) {
  const args = { only: null, isList: false, isGate: false, isNoWrite: false, isQuick: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--gate') args.isGate = true;
    else if (arg === '--no-write') args.isNoWrite = true;
    else if (arg === '--quick') args.isQuick = true;
    else if (arg === '--list') args.isList = true;
    else if (arg === '--only') {
      if (args.only !== null) throw new Error('--only stands twice');
      i += 1;
      const value = argv[i];
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new Error('--only needs a value');
      }
      args.only = value.split(',');
      const wrong = args.only.find((id) => !ID.test(id));
      if (wrong !== undefined) throw new Error(`"${wrong}" is no id of a figure (KIP1 to KIP999)`);
      const twice = args.only.find((id, at) => args.only.indexOf(id) !== at);
      if (twice !== undefined) throw new Error(`${twice} stands twice in --only`);
    } else throw new Error(`unknown option "${arg}"; ${USAGE}`);
  }
  if (args.isList && argv.some((arg) => arg !== '--list')) throw new Error('--list stands alone');
  if (!args.isList && args.only === null) throw new Error(`no figure named; ${USAGE}`);
  if (args.isQuick && args.isGate) throw new Error('--quick is not a reading: not with --gate');
  return args;
}

const numberOf = (id) => Number(id.slice(3));

/** The ids of the files directly in the folder, and every name that does not belong there. */
export function checkFolder(folder) {
  if (!existsSync(folder)) return { ids: [], faults: [] };
  const names = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const faults = [];
  const byLower = new Map();
  for (const name of names) {
    if (!FILE_NAME.test(name)) faults.push(`${name} is not named KIP<n>.mjs`);
    const other = byLower.get(name.toLowerCase());
    if (other !== undefined) faults.push(`${other} and ${name} differ only in case`);
    else byLower.set(name.toLowerCase(), name);
  }
  const ids = names.filter((name) => FILE_NAME.test(name)).map((name) => name.slice(0, -4));
  return { ids: ids.sort((a, b) => numberOf(a) - numberOf(b)), faults };
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.trim() !== '';

/** Every fault of the exports of the file of `name` (its name without `.mjs`). */
export function checkExports(exported, name) {
  const faults = [];
  const { id, track, title, figures, measure } = exported;
  if (id !== name) faults.push(`id must be '${name}', the file's name`);
  if (typeof track !== 'string' || !TRACK.test(track)) {
    faults.push('track must be a text like TIP10');
  }
  if (!isText(title)) faults.push('title must be a text');
  if (typeof measure !== 'function') faults.push('measure must be a function');
  if (!Array.isArray(figures) || figures.length < 1 || figures.length > 8) {
    faults.push('figures must be a list of 1 to 8');
    return faults;
  }
  const keys = new Set();
  for (const [at, figure] of figures.entries()) {
    const where = `figures[${at}]`;
    if (!isObject(figure)) {
      faults.push(`${where} must be an object`);
      continue;
    }
    if (typeof figure.key !== 'string' || !KEY.test(figure.key)) {
      faults.push(`${where}.key must match ${KEY.source}`);
    } else if (keys.has(figure.key)) faults.push(`${where}.key '${figure.key}' stands twice`);
    keys.add(figure.key);
    if (!isText(figure.says)) faults.push(`${where}.says must be a text`);
    if (figure.unit !== undefined && typeof figure.unit !== 'string') {
      faults.push(`${where}.unit must be a text or missing`);
    }
    const kinds = Object.keys(KINDS).filter((kind) => figure[kind] !== undefined);
    if (kinds.length !== 1 || !Number.isFinite(figure[kinds[0]])) {
      faults.push(`${where} needs exactly one of atMost, atLeast, exactly: a finite number`);
    }
  }
  return faults;
}

/** The checked exports as they are now: a file that changes them in `measure` moves no target. */
const copyOf = ({ id, track, title, figures, measure }) => ({
  id,
  track,
  title,
  figures: figures.map((figure) => ({ ...figure })),
  measure,
});

/** A text fit for one cell of the log. */
const plain = (text) => String(text).replace(/\s+/g, ' ').replaceAll('|', '/').trim();

const messageOf = (error) => {
  try {
    return plain(error instanceof Error ? error.message : String(error));
  } catch {
    return 'something without a text';
  }
};

const kindOf = (figure) => Object.keys(KINDS).find((kind) => figure[kind] !== undefined);
const withUnit = (figure, value) => (figure.unit ? `${value} ${figure.unit}` : `${value}`);
const boundOf = (figure) => `${KINDS[kindOf(figure)]} ${withUnit(figure, figure[kindOf(figure)])}`;

export const targetOf = (figures) =>
  plain(figures.map((figure) => `${figure.says} ${boundOf(figure)}`).join('; '));

function isMet(figure, value) {
  if (!Number.isFinite(value)) return false;
  if (figure.atMost !== undefined) return value <= figure.atMost;
  if (figure.atLeast !== undefined) return value >= figure.atLeast;
  return value === figure.exactly;
}

function said(figure, value) {
  if (Number.isFinite(value)) return `${figure.says} ${withUnit(figure, value)}`;
  if (value === undefined || value === null) return `${figure.says} not given`;
  return `${figure.says} not a number`;
}

/** A reading without any value: nothing was measured, `why` says why. */
function empty(figures, why, isUnreadable) {
  return {
    value: null,
    pass: false,
    isUnreadable,
    reading: 'not measured',
    note: plain(`target missed: ${figures.map((f) => f.says).join(', ')}; ${why}`),
    detail: plain(why),
  };
}

/** The runner's verdict on what `measure` answered. */
export function judge(figures, answer) {
  const unreadable = (why) => empty(figures, `unreadable answer: ${why}`, true);
  if (!isObject(answer)) return unreadable('no object');
  if (answer.notMeasured !== undefined) {
    if (!isText(answer.notMeasured)) return unreadable('notMeasured is no text');
    return empty(figures, `not measured: ${answer.notMeasured}`, false);
  }
  const { values } = answer;
  if (!isObject(values)) return unreadable('no values');
  const given = figures.map((figure) =>
    Object.hasOwn(values, figure.key) ? values[figure.key] : undefined,
  );
  const missed = figures.flatMap((figure, at) =>
    isMet(figure, given[at]) ? [] : [`${said(figure, given[at])} (${boundOf(figure)})`],
  );
  const keys = new Set(figures.map((figure) => figure.key));
  for (const key of Object.keys(values)) {
    if (!keys.has(key)) missed.push(`'${key}' that no figure declares`);
  }
  const reading = plain(figures.map((figure, at) => said(figure, given[at])).join('; '));
  const own = typeof answer.detail === 'string' ? plain(answer.detail) : '';
  const verdict = missed.length === 0 ? 'target met' : `target missed: ${missed.join(', ')}`;
  return {
    value: Number.isFinite(given[0]) ? given[0] : null,
    pass: missed.length === 0,
    isUnreadable: false,
    reading,
    note: plain([verdict, own].filter(Boolean).join('; ')),
    detail: [reading, own].filter(Boolean).join('; '),
  };
}

/** Writes one reading and its row of the log. */
function keep({ id, track, figures }, verdict, { root, step, day }) {
  const name = `${track}-${id}`;
  const { value, pass, detail, reading, note } = verdict;
  record(name, { value, target: targetOf(figures), pass, detail }, [], root);
  const cells = [day, step, name, reading, note].map(plain);
  logRow(root, `| ${cells.join(' | ')} |`);
}

async function load(folder, name) {
  // A name that passed the check of the folder, from that one folder.
  return import(pathToFileURL(join(folder, `${name}.mjs`)).href);
}

/**
 * Runs the command and answers its exit code. `proc` is the process whose end is watched (tests
 * that call `main` themselves pass their own).
 */
export async function main(
  argv,
  {
    root = repoRoot,
    folder = FOLDER,
    out = console.log,
    err = console.error,
    step,
    day = new Date().toISOString().slice(0, 10),
    proc = process,
  } = {},
) {
  // 1 until `main` has its answer.
  let result = 1;
  let importing = null;
  let measuring = null;
  let isWriting = true;
  const at = () => ({
    root,
    day,
    step: step ?? (process.env.INDUSTRY_STEP || stepTag(root, {})),
  });
  const answer = (code) => {
    result = code;
    return code;
  };
  const refuse = (sentence) => {
    err(`industry: ${sentence}`);
    return answer(1);
  };

  proc.on('exit', (code) => {
    proc.exitCode = result === 0 ? code : result;
    if (importing !== null) {
      err(`industry: ${importing} ended the process while it was imported; nothing is written`);
    }
    if (measuring === null) return;
    const { exported } = measuring;
    measuring = null;
    err(`industry: ${exported.id} ended without an answer`);
    if (!isWriting) return;
    try {
      keep(exported, empty(exported.figures, 'ended without an answer', true), at());
    } catch (error) {
      err(`industry: the reading of ${exported.id} is not written: ${messageOf(error)}`);
    }
  });

  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    return refuse(messageOf(error));
  }
  isWriting = !args.isNoWrite && !args.isQuick;

  const { ids, faults } = checkFolder(folder);
  if (faults.length > 0) return refuse(`${SHOWN_FOLDER}: ${faults.join('; ')}`);
  const wanted = args.isList ? ids : args.only;
  const absent = wanted.filter((id) => !ids.includes(id));
  if (absent.length > 0) {
    const files = absent.map((id) => `${SHOWN_FOLDER}/${id}.mjs`).join(', ');
    return refuse(`no file ${files}; there are: ${ids.join(', ') || 'none'}`);
  }

  const files = [];
  const wrong = [];
  for (const name of wanted) {
    importing = name;
    try {
      const exported = await load(folder, name);
      const found = checkExports(exported, name);
      if (found.length > 0) wrong.push(`${name}.mjs: ${found.join('; ')}`);
      else files.push(copyOf(exported));
    } catch (error) {
      wrong.push(`${name}.mjs cannot be imported: ${messageOf(error)}`);
    }
    importing = null;
  }
  if (wrong.length > 0) return refuse(wrong.join('. '));

  if (args.isList) {
    for (const { id, track, title, figures } of files) {
      out(`${id}  ${track}  ${plain(title)}: ${targetOf(figures)}`);
    }
    if (files.length === 0) out('no figure yet');
    return answer(0);
  }

  let code = 0;
  for (const exported of files) {
    const { id, track, figures } = exported;
    let verdict;
    measuring = { exported };
    try {
      const answered = await exported.measure({ root, quick: args.isQuick, log: out });
      verdict = judge(figures, answered);
    } catch (error) {
      verdict = empty(figures, `threw: ${messageOf(error)}`, true);
    }
    measuring = null;
    out(`${id} (${track}): ${verdict.note}`);
    if (args.isQuick) out(`${id}: a quick run is not a reading; nothing is written`);
    if (verdict.isUnreadable || (args.isGate && !verdict.pass)) code = 1;
    if (!isWriting) continue;
    try {
      keep(exported, verdict, at());
    } catch (error) {
      err(`industry: the reading of ${id} is not written: ${messageOf(error)}`);
      code = 1;
    }
  }
  return answer(code);
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
