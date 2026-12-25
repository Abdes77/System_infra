// Takes the lines the unfinished TAS5S11r added to docs/DECISIONS.md out of it and keeps them in
// autobuild/failed/TAS5S11r.decisions.txt. It touches only lines that HEAD does not have and that
// start with "- TAS5S11r: " or are a "- CONTRACT " line naming TAS5S11r. Run it in the root of the repository.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = 'docs/DECISIONS.md';
const KEPT = 'autobuild/failed/TAS5S11r.decisions.txt';
const stop = (text) => {
  console.error(text);
  process.exit(1);
};
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const state = JSON.parse(readFileSync('autobuild/state.json', 'utf8'));
if (state.current?.id !== 'TAS5S11r' || state.current.phase !== 'rescue') {
  stop(`not now: the open step is ${state.current?.id ?? 'none'}, phase ${state.current?.phase ?? '-'}; wanted TAS5S11r in rescue. Nothing changed.`);
}
if (existsSync(KEPT)) stop(`${KEPT} is there already. Nothing changed.`);

const added = new Set(); // line numbers, from 1, that HEAD does not have
let at = 0;
for (const line of git('diff', '--no-ext-diff', '-U0', 'HEAD', '--', FILE).split('\n')) {
  const hunk = /^@@ -\S+ \+(\d+)/.exec(line);
  if (hunk) at = Number(hunk[1]);
  else if (at > 0 && line.startsWith('+')) added.add(at++);
}
const mine = (text) =>
  text.startsWith('- TAS5S11r: ') || (text.startsWith('- CONTRACT ') && text.includes('TAS5S11r'));
const lines = readFileSync(FILE, 'utf8').split('\n');
const taken = lines.filter((text, i) => added.has(i + 1) && mine(text));
if (taken.length === 0) stop('TAS5S11r added no line. Nothing changed.');
writeFileSync(KEPT, `${taken.join('\n')}\n`);
writeFileSync(FILE, lines.filter((text, i) => !(added.has(i + 1) && mine(text))).join('\n'));
console.log(`${taken.length} lines moved to ${KEPT}`);
const rest = git('diff', '--stat', 'HEAD', '--', FILE).trim();
console.log(rest === '' ? `${FILE} is as in HEAD` : `LOOK: ${FILE} still differs from HEAD:\n${rest}`);
