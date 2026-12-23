// Checks of the plan of track TUI05, used by the gates in autobuild/plan.json. No builder edits it.
//   node autobuild/steps/tui05-checks.mjs verified <step id>
//       autobuild/reports/<step>.md has a line "Verify: exit 0 in <n> s" and .tmp/<step>-verify.log, the
//       output of that full `pnpm verify`, ends with the line "exit 0 in <n> s".
//   node autobuild/steps/tui05-checks.mjs keys [--present]
//       every key of tui05-keys.json is in en.json with exactly its text (--present: is there at all)
//       and in ar-XB.json.
//   node autobuild/steps/tui05-checks.mjs lines <step id> <line start>...
//       the report has a line that starts with each text.
//   node autobuild/steps/tui05-checks.mjs seconds <suite id> <max seconds>
//       docs/acceptance/suites.json: the suite passed and took at most that long.
//   node autobuild/steps/tui05-checks.mjs shell
//       autobuild/kpi.json, K6: target met, shell at most 4 kB and navigation at most 30 ms over the baseline.
//   node autobuild/steps/tui05-checks.mjs pictures
//       every picture of the lists below exists in autobuild/reports/pictures/, small enough.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...args] = process.argv.slice(2);
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const stop = (m) => {
  console.error(`tui05-checks ${cmd ?? ''}: ${m}`);
  process.exit(1);
};

/** K6 on main 507155d4f, before this track. */
const BASE = { shellKb: 321.27, navP95Ms: 69.5 };

/** `<name>-desktop.png` (1280 wide) and `<name>-phone.png` (390 wide), light. */
const PICTURES = [
  'form-computed', 'form-rule', 'form-show-when', 'list-computed', 'list-being-calculated',
  'detail-computed', 'board-computed', 'field-form', 'field-form-store-dialog', 'formula-suggestions',
  'formula-error', 'rules-editor', 'field-being-calculated', 'condition-formula-tab',
  'block-setting-view', 'block-view-unavailable', 'views-empty', 'view-editor', 'view-json-error',
  'view-preview', 'assist-drawer', 'assist-error', 'proposal', 'proposal-blocked', 'proposal-stale',
  'template-proposal',
];
/** `<name>-rtl.png`: 1280 wide, in the test language `ar-XB`. */
const RTL = ['formula-suggestions', 'field-form', 'rules-editor', 'condition-formula-tab', 'view-editor', 'proposal'];
const MAX_BYTES = 250_000;

const reportOf = (id) => {
  if (!/^TUI05S\d\d[a-z]?$/.test(id ?? '')) stop('a step id is needed');
  const file = `autobuild/reports/${id}.md`;
  if (!existsSync(join(root, file))) stop(`${file} is missing`);
  return { file, lines: read(file).split('\n') };
};

const commands = {
  verified() {
    const { file, lines } = reportOf(args[0]);
    if (!lines.some((l) => /^Verify: exit 0 in [0-9.,]+ s/.test(l)))
      stop(`${file} lacks the line "Verify: exit 0 in <n> s" of a full pnpm verify`);
    const log = `.tmp/${args[0]}-verify.log`;
    if (!existsSync(join(root, log))) stop(`${log} is missing: run the full pnpm verify as the gate note says`);
    const last = read(log).trimEnd().split('\n').pop();
    if (!/^exit 0 in \d+ s$/.test(last)) stop(`${log} ends with "${last}", not "exit 0 in <n> s"`);
    return last;
  },
  keys() {
    const wanted = JSON.parse(read('autobuild/steps/tui05-keys.json'));
    const at = (tree, key) => key.split('.').reduce((n, part) => n?.[part], tree);
    const en = JSON.parse(read('packages/i18n/locales/en.json'));
    const xb = JSON.parse(read('packages/i18n/locales/ar-XB.json'));
    const bad = [];
    for (const [key, text] of Object.entries(wanted)) {
      const found = at(en, key);
      if (typeof found !== 'string') bad.push(`en.json lacks ${key}`);
      else if (!args.includes('--present') && found !== text) bad.push(`en.json ${key}: "${found}", want "${text}"`);
      if (typeof at(xb, key) !== 'string') bad.push(`ar-XB.json lacks ${key}`);
    }
    if (bad.length) stop(bad.join('\n'));
    return `${Object.keys(wanted).length} keys`;
  },
  lines() {
    const [id, ...starts] = args;
    const { file, lines } = reportOf(id);
    if (!starts.length) stop('name at least one line');
    const missing = starts.filter((s) => !lines.some((l) => l.replace(/^[-*#\s]+/, '').startsWith(s)));
    if (missing.length) stop(`${file} lacks: ${missing.join(' | ')}`);
    return starts.join(' ');
  },
  seconds() {
    const [id, max] = args;
    const suite = JSON.parse(read('docs/acceptance/suites.json')).find((s) => s.id === id);
    if (suite?.result !== 'pass') stop(`${id} has no passing reading`);
    if (!(suite.seconds <= Number(max))) stop(`${id} took ${suite.seconds} s, at most ${max}`);
    return `${id} ${suite.seconds} s`;
  },
  shell() {
    const k6 = JSON.parse(read('autobuild/kpi.json')).K6;
    if (k6?.pass !== true) stop('K6 has no reading that meets its target');
    const { shellKb, navP95Ms } = k6.value;
    if (!(shellKb <= BASE.shellKb + 4)) stop(`shell ${shellKb} kB, at most ${BASE.shellKb + 4}`);
    if (!(navP95Ms <= BASE.navP95Ms + 30)) stop(`navigation p95 ${navP95Ms} ms, at most ${BASE.navP95Ms + 30}`);
    return `shell ${shellKb} kB, navigation p95 ${navP95Ms} ms`;
  },
  pictures() {
    const names = [...PICTURES.flatMap((n) => [`${n}-desktop`, `${n}-phone`]), ...RTL.map((n) => `${n}-rtl`)];
    const bad = [];
    for (const n of names) {
      const file = join(root, 'autobuild/reports/pictures', `${n}.png`);
      if (!existsSync(file)) bad.push(`${n}.png is missing`);
      else if (statSync(file).size > MAX_BYTES) bad.push(`${n}.png is over ${MAX_BYTES} bytes`);
    }
    if (bad.length) stop(bad.join('\n'));
    return `${names.length} pictures`;
  },
};

if (!commands[cmd]) stop(`use one of ${Object.keys(commands).join(', ')}`);
console.log(`tui05-checks ${cmd}: ${commands[cmd]()}`);
