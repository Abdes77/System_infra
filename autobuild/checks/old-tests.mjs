// The tests that were there before the track are still there, word for word (TAS12): `node
// autobuild/checks/old-tests.mjs`. Compared with the commit of main the branch stands on, so a reviewer may
// correct a test this track added. In every test file of that commit each line is still there, in its
// order, but for its import statements: lines may only be added. A fixture (a file of a test folder
// that is no source) is the same, byte for byte, and no file is gone.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args) =>
  execFileSync('git', args, { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });
const before = process.argv[2] ?? git('merge-base', 'HEAD', 'origin/main').toString().trim();

// The baseline of the count is written anew by the acceptance; the gate of that step compares it.
const isTest = (file) =>
  /(^|\/)(tests?|fixtures|e2e|testing)\/|\.(test|spec)\.[cm]?[jt]sx?$/.test(file) &&
  !/^(autobuild|docs)\//.test(file) &&
  file !== 'tools/test/count-baseline.json';
const isSource = (file) => /\.[cm]?[jt]sx?$/.test(file);
const withoutImports = (text) =>
  text
    .replace(/^import\s(?:[^;'"]|'[^']*'|"[^"]*")*;$/gm, '')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean);

/** The first line of `old` that is not in `now` after the ones before it. */
function lostLine(old, now) {
  let at = 0;
  for (const line of old) {
    while (at < now.length && now[at] !== line) at++;
    if (at++ >= now.length) return line;
  }
  return undefined;
}

const problems = [];
for (const entry of git('diff', '--name-status', '--no-renames', '-z', '--diff-filter=MDT', before)
  .toString()
  .split('\0')
  .reduce((all, part, i) => (i % 2 ? all.at(-1).push(part) : part && all.push([part]), all), [])) {
  const [status, file] = entry;
  if (!isTest(file)) continue;
  if (status === 'D') problems.push(`${file} is gone`);
  else if (!isSource(file)) problems.push(`${file} changed`);
  else {
    const lost = lostLine(
      withoutImports(git('show', `${before}:${file}`).toString()),
      withoutImports(readFileSync(file, 'utf8')),
    );
    if (lost !== undefined) problems.push(`${file} lost or changed the line: ${lost.trim()}`);
  }
}
if (problems.length) {
  console.log(`tests that were there before the track (${before.slice(0, 9)}) changed:\n${problems.join('\n')}`);
  process.exit(1);
}
