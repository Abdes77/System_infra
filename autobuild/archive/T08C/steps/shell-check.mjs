// Plan tooling of track T08C (not product code; archived with the briefs when the track closes).
//
//   node autobuild/steps/shell-check.mjs
//
// Builds the client app (`node tools/bundle/report.mjs`, a production build with Vite's manifest)
// and fails when the client shell (the entry and everything it imports statically, gzip) is
// larger than at the start of the track, or when a file of the shell holds the formula parser.
// `@erp/config` is imported by the runtime, so whatever `@erp/config` imports statically can
// reach the shell; the parser of `@erp/formula/parse` (Chevrotain) must never reach it
// (docs/design/part-07.md 2.12; K6). Measured at the start of the track (commit c1911c4, this
// machine, Vite 8): 278.16 kB, no parser. The two marker strings are class names of Chevrotain's
// recognition errors, which survive minification.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const START_SHELL_KB = 278.16;
const PARSER_MARKERS = [/MismatchedTokenException/, /NoViableAltException/];

const built = spawnSync('node', ['tools/bundle/report.mjs'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 1 << 26,
});
if (built.status !== 0) {
  console.error(`shell-check: the client build failed\n${built.stdout.slice(-3000)}\n${built.stderr.slice(-3000)}`);
  process.exit(1);
}
const dist = join(root, 'apps', 'client', 'dist');
const report = JSON.parse(readFileSync(join(dist, 'bundle-report.json'), 'utf8'));
const errors = [];
if (!(typeof report.shellKb === 'number' && report.shellKb <= START_SHELL_KB)) {
  errors.push(
    `the client shell is ${report.shellKb} kB gzip, more than the ${START_SHELL_KB} kB at the start of track T08C`,
  );
}
for (const { file } of report.shell ?? []) {
  const text = readFileSync(join(dist, file), 'utf8');
  if (PARSER_MARKERS.some((m) => m.test(text))) errors.push(`${file} is in the shell and holds the formula parser`);
}
if (errors.length > 0) {
  console.error(`shell-check:\n${errors.join('\n')}`);
  process.exit(1);
}
console.log(`shell-check: shell ${report.shellKb} kB gzip (start ${START_SHELL_KB} kB), no formula parser in it`);
