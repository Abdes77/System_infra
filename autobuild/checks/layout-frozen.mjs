// Track TVSP2, planner's check from TVSP2S06c on (not a builder file; protected in every step).
// The layout TVSP2S06 chose stays as TVSP2S06 committed it (its last `TVSP2S06…: `
// commit, a rescue step's included; TVSP2S06c and TVSP2S06d are steps of their own that must keep the
// layout too, so their commits never count as it):
// - in vitest.config.ts the part from the first `export class SlowFirstSequencer` or
//   `export function workersFor` to the end of the file (the sequencer, the worker count, the
//   pool and the projects; the isolation lists and the detector above it may still change);
// - tools/verify.mjs, tools/verify-run.mjs, tools/db/global-setup.mjs, tools/db/lib.mjs whole.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const s06 = git(['log', '--no-merges', '--format=%H %s', '--grep=^TVSP2S06[a-z]*: '])
  .split('\n')
  .filter((l) => /^\S+ TVSP2S06[a-z]*: /.test(l) && !/^\S+ TVSP2S06[cd]: /.test(l))[0]
  ?.split(' ')[0];
if (!s06) {
  console.error('layout-frozen: no commit "TVSP2S06…: " yet; this check runs from TVSP2S06c on');
  process.exit(1);
}
const MARK = /^export (class SlowFirstSequencer|function workersFor)\b/m;
const tail = (text, where) => {
  const m = MARK.exec(text);
  if (!m) throw new Error(`${where}: no "export class SlowFirstSequencer" or "export function workersFor"`);
  return text.slice(m.index);
};
const bad = [];
try {
  if (tail(git(['show', `${s06}:vitest.config.ts`]), 'TVSP2S06') !== tail(readFileSync('vitest.config.ts', 'utf8'), 'now'))
    bad.push('vitest.config.ts: the sequencer, workers, pool or projects part differs from TVSP2S06');
} catch (e) {
  bad.push(e.message);
}
for (const f of ['tools/verify.mjs', 'tools/verify-run.mjs', 'tools/db/global-setup.mjs', 'tools/db/lib.mjs']) {
  let then = '';
  try {
    then = git(['show', `${s06}:${f}`]);
  } catch {
    then = null;
  }
  let now = null;
  try {
    now = readFileSync(f, 'utf8');
  } catch {
    now = null;
  }
  if (then !== now) bad.push(`${f} differs from TVSP2S06`);
}
if (bad.length) {
  console.error(`layout-frozen check failed against ${s06.slice(0, 12)}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`layout-frozen ok: the layout of TVSP2S06 (${s06.slice(0, 12)})`);
