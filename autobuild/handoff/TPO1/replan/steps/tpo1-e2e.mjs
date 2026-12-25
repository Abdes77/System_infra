// The gate of TPO1S20: `node autobuild/steps/tpo1-e2e.mjs` runs the whole browser suite once and counts.
// Direct, not through `accept:run`, which stops at the suite's 2,400 s: a longer run ends here and is
// reported as over that limit. Passed: exit 0, nothing failed, flaky, skipped or not run, at least the
// tests the suite had before this track plus those of the track's own files, each of which ran.
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';

// `playwright test --list` on 24 December 2026. After each merge of `main` read it there again, less this track's own files.
const BEFORE = 196;
const LIMIT_S = 2_400;
const OWN = ['posts-channels.spec.ts', 'admin/posts.spec.ts', 'a11y/posts.spec.ts'];
const LOG = '.tmp/e2e-TPO1S20.log';

mkdirSync('.tmp', { recursive: true });
const log = createWriteStream(LOG);
const start = Date.now();
let text = '';
const child = spawn('pnpm', ['test:e2e'], { stdio: ['ignore', 'pipe', 'pipe'] });
for (const stream of [child.stdout, child.stderr]) {
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    text += chunk;
    log.write(chunk);
    process.stdout.write(chunk);
  });
}
child.on('close', (code) => {
  log.end();
  // Colours, should the terminal have asked for them.
  text = text.replace(/\u001b\[[0-9;]*m/g, '');
  const seconds = Math.round((Date.now() - start) / 1000);
  const count = (word) =>
    Number(text.match(new RegExp(`^\\s*(\\d+) ${word}\\b`, 'm'))?.[1] ?? 0);
  const passedLines = text.split('\n').filter((line) => /^\s*(✓|ok)\s/.test(line));
  const own = OWN.map((file) => passedLines.filter((line) => line.includes(`e2e/${file}`) || line.includes(` ${file}`)).length);
  const least = BEFORE + own.reduce((sum, n) => sum + n, 0);
  const passed = count('passed');
  const problems = [];
  if (code !== 0) problems.push(`pnpm test:e2e ended with ${code}`);
  for (const word of ['failed', 'flaky', 'skipped', 'did not run', 'interrupted'])
    if (count(word) > 0) problems.push(`${count(word)} ${word}`);
  own.forEach((n, i) => {
    if (n === 0) problems.push(`no passed test of e2e/${OWN[i]}`);
  });
  if (passed < least) problems.push(`${passed} passed, at least ${least} expected`);
  console.log(`\nbrowser suite: ${passed} passed (${own.join(' + ')} of this track), ${seconds} s, log ${LOG}`);
  if (seconds > LIMIT_S) console.log(`OVER THE SUITE'S LIMIT of ${LIMIT_S} s: write it down as a finding`);
  for (const problem of problems) console.log(`- ${problem}`);
  process.exitCode = problems.length > 0 ? 1 : 0;
});
