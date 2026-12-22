#!/usr/bin/env node
// The gate checks of track TIMPU1 (autobuild/plan.json calls them; autobuild/PLAN_REVIEW.md, C5).
//
//   node autobuild/steps/timpu1-checks.mjs guard <step>   what no step of the track may do
//   node autobuild/steps/timpu1-checks.mjs tests <step>   runs the package's tests; files, time, KPI lines
//   node autobuild/steps/timpu1-checks.mjs docs <step>    the made-up documents
//   node autobuild/steps/timpu1-checks.mjs report <step>  report lines, docs/DECISIONS.md, the full verify run
//   node autobuild/steps/timpu1-checks.mjs final          the documents of TIMPU1S13
//
// Exit 1 names every fault. The file is protected in every step: a wrong check is reported, not changed.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
process.chdir(root);
const P = 'packages/intake-docs';
const TIME_S = 100;
const [cmd, id = 'TIMPU1S13'] = process.argv.slice(2);
const bad = [];
let ok = 'ok';
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 2 ** 28 });
const walk = (d) =>
  !existsSync(d)
    ? []
    : readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.name === 'node_modules' ? [] : e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`],
      );

// In the order of the plan. `files`: test files that exist from this step on. `lines`: a printed line from this
// step on. `report`: lines the report needs. `dec`: lines of the step in docs/DECISIONS.md. `full`: a full
// `pnpm verify` is part of the step (else only when it changed something outside the package and docs/).
const STEPS = {
  TIMPU1S01: { files: ['packages', 'imports', 'shapes'], report: ['Existing code:', 'Rule 14:'], dec: 6, full: true },
  TIMPU1S02a: { files: ['documents'], report: ['Rule 14:'] },
  TIMPU1S02B: { report: ['Rule 14:'] },
  TIMPU1S03: { files: ['score'], report: ['Rule 14:'] },
  TIMPU1S01B: { files: ['parent', 'process'], lines: ['start'], report: ['Rule 14:', 'Design gaps:', 'under-load:'], dec: 4, full: true },
  TIMPU1S04: { files: ['kind', 'text'], report: ['Rule 14:', 'Design gaps:'], dec: 2, full: true },
  TIMPU1S04B: { files: ['html'], report: ['Rule 14:', 'Design gaps:'], dec: 1, full: true },
  TIMPU1S05: { files: ['email'], report: ['Rule 14:'], full: true },
  TIMPU1S06: { files: ['word'], report: ['Rule 14:'], full: true },
  TIMPU1S07: { files: ['pdf-runs'], report: ['Rule 14:'], full: true },
  TIMPU1S07B: { files: ['pdf-lines'], lines: ['lines'], report: ['Rule 14:'], dec: 2, full: true },
  TIMPU1S08: { files: ['pdf-tables'], report: ['Rule 14:', 'Design gaps:'], dec: 1, full: true },
  TIMPU1S09: { files: ['pictures'], lines: ['drawing'], report: ['Rule 14:', 'Design gaps:'], dec: 3, full: true },
  TIMPU1S10: { files: ['exact', 'places'], lines: ['kimp31'], report: ['KIMP31:', 'Repairs:', 'under-load:'] },
  TIMPU1S11: { files: ['hostile', 'limits'], lines: ['attacks'], report: ['KIMP32 attacks:', 'Repairs:', 'Rule 14:'], full: true },
  TIMPU1S11B: { files: ['damaged'], lines: ['damaged'], report: ['KIMP32 damaged:', 'Repairs:', 'Read again alone:', 'under-load:'] },
  TIMPU1S12: { report: ['Attacks listed before any report:', 'Open: 0 high, 0 medium', 'Design gaps:', 'KIMP31:', 'KIMP32 attacks:', 'KIMP32 damaged:'] },
  TIMPU1S13: { report: ['KIMP31:', 'KIMP32 attacks:', 'KIMP32 damaged:', 'Speed:', 'Test time:', 'Deploy: nothing', 'Deleted files:', 'Waiting for the owner:', 'For the chain session:'], dec: 1, full: true },
};
const order = Object.keys(STEPS);
const step = STEPS[id];
if (!step) {
  console.error(`timpu1-checks: unknown step ${id}`);
  process.exit(2);
}
const upTo = order.slice(0, order.indexOf(id) + 1).map((k) => STEPS[k]);
const has = (k) => order.indexOf(id) >= order.indexOf(k);

const KIMP32 = (k, what) =>
  new RegExp(`^\\s*(KIMP32 ${k}: (\\d+) of (\\d+) ${what} end as expected; (\\d+) exceptions; slowest page read (\\d+) ms; peak (\\d+) MB; host held at most (\\d+) ms)\\s*$`, 'm');
const within = ([, , a, b, e, ms, mb, held], least) => a === b && +b >= least && +e === 0 && +ms <= 5000 && +mb <= 512 && +held <= 1000;
const LINES = {
  start: { rx: /^\s*(Speed start: [\d.,]+ ms)/m, want: 'Speed start: <ms> ms' },
  lines: { rx: /^\s*(Speed lines: [\d.,]+ ms a page)/m, want: 'Speed lines: <ms> ms a page' },
  drawing: { rx: /^\s*(Speed drawing: [\d.,]+ ms a page)/m, want: 'Speed drawing: <ms> ms a page' },
  kimp31: {
    rx: /^\s*(KIMP31: (\d+) wrong cells in (\d+) found tables; (\d+) of (\d+) clean tables whole \(([\d.]+) %\); (\d+) of (\d+) places lead to the value)\s*$/m,
    want: 'KIMP31: 0 wrong cells in <m> found tables; <a> of <b> clean tables whole (<p> %); <x> of <x> places lead to the value',
    judge: ([, , wrong, found, whole, clean, , right, places]) =>
      +wrong === 0 && +found >= 10 && +clean >= 11 && +whole / +clean >= 0.9 && +places >= 500 && right === places,
  },
  attacks: {
    rx: KIMP32('attacks', 'built attacks'),
    want: 'KIMP32 attacks: <m> of <m> built attacks end as expected; 0 exceptions; slowest page read <ms> ms; peak <mb> MB; host held at most <ms> ms',
    judge: (m) => within(m, 25),
  },
  damaged: {
    rx: KIMP32('damaged', 'damaged files'),
    want: 'KIMP32 damaged: 1000 of 1000 damaged files end as expected; 0 exceptions; slowest page read <ms> ms; peak <mb> MB; host held at most <ms> ms',
    judge: (m) => within(m, 1000),
  },
};
const LOG = '.tmp/timpu1-tests.log';

/** Files changed since the last commit (the gate commits after it passed), new ones included. */
const changed = () =>
  git('-c', 'core.quotePath=false', 'status', '--porcelain', '-uall', '--no-renames').stdout.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
const outside = () =>
  changed().filter((f) => !f.startsWith(`${P}/`) && !f.startsWith('docs/') && !f.startsWith('autobuild/') && f !== 'THIRD_PARTY.md');
const removed = (files, allow) => {
  for (const f of files) {
    const lines = git('diff', '-U0', 'HEAD', '--', f).stdout.split('\n').filter((l) => /^-(?!-- )/.test(l));
    const n = lines.filter((l) => !(allow && allow.test(l))).length;
    if (n) bad.push(`${f}: ${n} lines removed or changed; this step only adds lines`);
  }
};
const section = (f, h) => {
  const t = read(f).split('\n');
  const at = t.indexOf(h);
  if (at < 0) return null;
  const end = t.findIndex((l, i) => i > at && l.startsWith('## '));
  return t.slice(at + 1, end < 0 ? undefined : end).join('\n');
};
const load = (f) => import(pathToFileURL(resolve(f)).href);

if (cmd === 'guard') {
  for (const f of changed())
    if (/^(packages\/intake\/|packages\/intake-files\/|packages\/server\/src\/intake\/)/.test(f)) bad.push(`${f} belongs to another track`);
  for (const f of walk(`${P}/src`)) {
    const t = read(f);
    for (const w of ['child_process', 'worker_threads', 'node:cluster', 'getBuiltinModule'])
      if (t.includes(w)) bad.push(`${f} names ${w}: the package ships nothing that starts a process or a thread (decision of the chain session)`);
  }
  if (id !== 'TIMPU1S01' && git('diff', '--quiet', 'HEAD', '--', 'tools/checks', 'autobuild/steps/timpu1-checks.mjs').status !== 0)
    bad.push('tools/checks or autobuild/steps/timpu1-checks.mjs changed');
  if (id === 'TIMPU1S01') {
    removed(['tools/checks/layout.mjs', 'tools/checks/pins.mjs', '.dependency-cruiser.cjs', 'pnpm-workspace.yaml']);
    for (const f of changed()) if (f.startsWith('tools/checks/') && !/\/(layout|pins)\.mjs$/.test(f)) bad.push(`${f}: only layout.mjs and pins.mjs get a line`);
    if (readdirSync('node_modules/.pnpm').some((n) => n.startsWith('tesseract.js'))) bad.push('tesseract.js is installed');
    if (/^ +tesseract\.js(-core)?@/m.test(read('pnpm-lock.yaml'))) bad.push('tesseract.js is in pnpm-lock.yaml');
    const { DOC_LIMITS: l } = await load(`${P}/src/limits.ts`);
    const want = { maxBytes: 26_214_400, maxUnpackedBytes: 104_857_600, maxEntries: 2000, maxPages: 500, pagesPerCall: 25, maxPixels: 50_000_000, maxChars: 5_000_000, maxElements: 300_000, maxMemory: 512 * 2 ** 20, maxPageMs: 5000, maxMs: 12_000 };
    if (!Object.isFrozen(l)) bad.push('DOC_LIMITS is not frozen');
    for (const [k, v] of Object.entries(want)) if (l?.[k] !== v) bad.push(`DOC_LIMITS.${k} is ${l?.[k]}, ${v} expected`);
  }
  if (has('TIMPU1S04')) {
    const m = await load(`${P}/src/index.ts`);
    if (typeof m.readDocument !== 'function') bad.push('src/index.ts does not export readDocument');
    if ('readHere' in m) bad.push('src/index.ts exports readHere: nothing may read a document outside the reading process');
  }
  ok = 'nothing out of bounds';
} else if (cmd === 'tests') {
  mkdirSync('.tmp', { recursive: true });
  const json = '.tmp/timpu1-tests.json';
  for (const f of [LOG, json]) rmSync(f, { force: true });
  const r = spawnSync('sh', ['-c', `pnpm test ${P} --reporter=default --reporter=json --outputFile.json=${json} > ${LOG} 2>&1`], { stdio: 'inherit' });
  const log = read(LOG);
  if (r.status !== 0) bad.push(`pnpm test ${P} exits ${r.status}:\n${log.split('\n').slice(-60).join('\n')}`);
  const j = JSON.parse(read(json) || '{"testResults":[]}');
  if (j.numPendingTests || j.numTodoTests) bad.push('skipped or todo tests');
  for (const f of upTo.flatMap((s) => s.files ?? []))
    if (!j.testResults.some((t) => t.name.endsWith(`/${P}/test/${f}.test.ts`) && t.status === 'passed' && t.assertionResults.length))
      bad.push(`no passing test file ${P}/test/${f}.test.ts`);
  // The default reporter's time of a file counts its hooks; the JSON report's does not.
  const times = [...log.matchAll(/^\s*\S\s.*?packages\/intake-docs\/test\/\S+ \(.*?\)\s+([\d.]+)\s*(ms|s)\b/gm)];
  const s = times.reduce((a, t) => a + (t[2] === 's' ? +t[1] * 1000 : +t[1]), 0) / 1000;
  if (times.length < j.testResults.length) bad.push(`the times of ${j.testResults.length - times.length} test files are not in ${LOG}`);
  if (s > TIME_S) bad.push(`the test files take ${s.toFixed(1)} s together, hooks included; ${TIME_S} at most`);
  for (const k of upTo.flatMap((x) => x.lines ?? [])) {
    const m = LINES[k].rx.exec(log);
    if (!m) bad.push(`the tests do not print "${LINES[k].want}"`);
    else if (LINES[k].judge && !LINES[k].judge(m)) bad.push(`a target is missed: ${m[1]}`);
    else console.log(m[1]);
  }
  ok = `Test time: ${s.toFixed(1)} s of ${TIME_S} s for ${times.length} files`;
} else if (cmd === 'docs') {
  const all = walk(`${P}/documents/expected`).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(read(f)));
  const want = { clean: 10, ...(id !== 'TIMPU1S02a' && { text: 24 }), ...(has('TIMPU1S03') && { scan: 14, photo: 8, hand: 4 }) };
  for (const g of ['clean', 'text', 'scan', 'photo', 'hand']) {
    const n = all.filter((d) => d.group === g).length;
    if (n !== (want[g] ?? 0)) bad.push(`${n} documents of group ${g}, ${want[g] ?? 0} expected`);
  }
  const borders = walk(`${P}/documents/borders`);
  for (const ext of ['.pdf', '.json']) if (borders.filter((f) => f.endsWith(ext)).length !== 2) bad.push(`documents/borders does not hold two ${ext} files`);
  const bytes = (fs) => fs.reduce((a, f) => a + statSync(f).size, 0);
  const files = walk(`${P}/documents/files`);
  const light = bytes(files.filter((f) => /\/(clean|text)-/.test(f)));
  if (light > 3_000_000) bad.push(`the files of clean and text take ${light} bytes, 3,000,000 at most`);
  if (bytes(files) + bytes(borders) > 12_000_000) bad.push(`the files take ${bytes(files) + bytes(borders)} bytes, 12,000,000 at most`);
  const frozen = { TIMPU1S02B: /documents\/(borders\/|(files|expected)\/clean-)/, TIMPU1S03: /documents\/(borders\/|(files|expected)\/(clean|text)-)/ }[id];
  if (frozen) for (const f of changed()) if (frozen.test(f)) bad.push(`${f} belongs to an earlier step`);
  const r = spawnSync('node', [`${P}/tools/make-documents.mjs`, '--check'], { encoding: 'utf8' });
  if (r.status !== 0) bad.push(`make-documents.mjs --check exits ${r.status}: ${(r.stderr + r.stdout).slice(-1500)}`);
  ok = `${all.length} documents`;
} else if (cmd === 'report') {
  const phase = JSON.parse(read('autobuild/state.json') || '{}').current?.phase ?? 'build';
  const file = `autobuild/reports/${id}.md`;
  const t = read(file);
  for (const l of step.report) if (!t.split('\n').some((x) => x.replace(/^[-*\s]+/, '').startsWith(l))) bad.push(`${file} has no line starting "${l}"`);
  removed(['docs/DECISIONS.md']);
  removed(['THIRD_PARTY.md'], id === 'TIMPU1S12' ? /packages\/intake-docs/ : null);
  if (step.dec) {
    const n = (section('docs/DECISIONS.md', '## Final build, track TIMPU1') ?? '').split('\n').filter((l) => l.startsWith(`- ${id}: `)).length;
    if (n < step.dec) bad.push(`docs/DECISIONS.md has ${n} lines "- ${id}: ..." in the track's section, ${step.dec} at least`);
  }
  if (has('TIMPU1S01B') && phase === 'build' && !/^Expected changed: /m.test(t))
    if (changed().some((f) => /^packages\/intake-docs\/(documents|tools|src\/testing)\//.test(f)))
      bad.push('made-up documents, their script or src/testing changed without a line "Expected changed: <id>, <what>, <why>"');
  const VERIFY = /^Verify: exit 0 in [\d.,]+ s/m;
  const out = outside();
  if (phase === 'review') {
    // The reviewer runs the step's checks only, unless it changed something the rest of the repository uses.
    if (out.length && !VERIFY.test(read(`autobuild/reports/${id}.review.md`))) bad.push(`the review changed ${out.join(', ')}: its report needs the Verify: line of a full pnpm verify`);
  } else if (step.full || out.length) {
    if (!VERIFY.test(t)) bad.push(`${file} has no line "Verify: exit 0 in <s> s"${step.full ? '' : `; it is needed because ${out.join(', ')} changed`}`);
    const jf = `.tmp/timpu1-verify-${id}.json`;
    if (!existsSync(jf)) bad.push(`${jf} is missing (gate note)`);
    else {
      const j = JSON.parse(read(jf));
      const files = j.testResults ?? [];
      const failed = files.filter((r) => r.status !== 'passed').map((r) => String(r.name));
      if (j.success !== true || failed.length || j.numFailedTests) bad.push(`${jf}: the run failed: ${failed.join(', ')}`);
      if (files.length < 500) bad.push(`${jf} has ${files.length} test files: not a full run`);
      if (!files.some((r) => String(r.name).includes(`/${P}/test/`))) bad.push(`${jf} holds no test of ${P}`);
      for (const f of changed())
        if (!/^(docs|autobuild)\//.test(f) && existsSync(f) && statSync(f).mtimeMs > j.startTime) bad.push(`${f} changed after the full run began: run it again`);
    }
  }
  ok = `${file} is complete`;
} else if (cmd === 'final') {
  const log = read(LOG);
  const rep = read('autobuild/reports/TIMPU1S13.md').replace(/^[-*]\s+/gm, '');
  const rows = read('docs/KPI_LOG.md').split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').map((c) => c.trim()));
  const row = (k) => {
    const r = rows.filter((c) => c[2] === 'TIMPU1S13' && c[3] === k);
    if (r.length !== 1) bad.push(`docs/KPI_LOG.md has ${r.length} rows of TIMPU1S13 for ${k}, one expected`);
    return r[0]?.join(' ') ?? '';
  };
  const k31 = LINES.kimp31.rx.exec(log)?.[1];
  const r31 = row('KIMP31');
  if (!k31 || !rep.includes(k31)) bad.push(`the report's KIMP31 is not the printed one: ${k31}`);
  else if (!r31.includes(k31.slice('KIMP31: '.length))) bad.push(`the KIMP31 row is not the printed reading: ${k31}`);
  const r32 = row('KIMP32');
  // Times and memory differ from run to run: the counts are compared, and the row must hold the report's reading.
  for (const k of ['attacks', 'damaged']) {
    const now = LINES[k].rx.exec(log)?.[1];
    const said = LINES[k].rx.exec(rep);
    const counts = now?.split('; ').slice(0, 2).join('; ');
    if (!said || !counts || !LINES[k].judge(said) || !said[1].startsWith(counts)) bad.push(`the report's line "KIMP32 ${k}:" does not agree with the printed one: ${now}`);
    else if (!r32.includes(said[1].slice(`KIMP32 ${k}: `.length))) bad.push(`the KIMP32 row lacks the report's reading of ${k}`);
  }
  const need = (f, h, words) => {
    const s = section(f, h);
    if (s === null) bad.push(`${f} has no section "${h}"`);
    else for (const w of words) if (!s.includes(w)) bad.push(`${f}, "${h}": lacks "${w}"`);
  };
  need('docs/ARCHITECTURE.md', '## Reading documents (track TIMPU1)', ['ReaderRunner', 'resume', 'drawPage', 'scoreExtraction', 'DOC_LIMITS', 'hidden', '@napi-rs/canvas', 'pdfjs-dist']);
  if (!/^intake-docs +-> \(none\)/m.test(read('docs/ARCHITECTURE.md'))) bad.push('docs/ARCHITECTURE.md, section 2: no line "intake-docs -> (none)"');
  need('docs/HOWTO.md', '## Add a kind of document', ['make-documents.mjs', 'hidden', 'core.ts']);
  need('docs/BUILD_REPORT.md', '## Final build, track TIMPU1', ['KIMP31', 'KIMP32', 'TIMPU1S01', 'TIMPU1S12', 'TIMPU1S14', 'Not verified', 'pnpm verify']);
  need('docs/DECISIONS.md', '## Final build, track TIMPU1', ['difference 5', 'difference 8', 'HEIC', 'officeparser', 'ReaderRunner']);
  need('docs/HUMAN_TODO.md', '## Reading documents: allow the reading process (track TIMPU1)', ['tools/checks/script-sandbox.mjs', 'tools/checks/egress-allow.json', 'packages/intake-docs/src/process/host.ts', 'TIMPU1S14', 'production']);
  removed(['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/BUILD_REPORT.md', 'docs/KPI_LOG.md', 'docs/HUMAN_TODO.md']);
  const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive');
  if (gone.status !== 0) bad.push('no merge base with origin/main');
  if (gone.stdout.trim()) bad.push(`the branch deletes files: ${gone.stdout.trim()}`);
  if (git('rev-parse', '--is-shallow-repository').stdout.trim() !== 'false') bad.push('the clone is shallow: the track session runs git fetch --unshallow origin');
  ok = 'documents and readings agree';
} else {
  console.error('timpu1-checks: unknown subcommand; see the head of the file');
  process.exit(2);
}

if (bad.length) {
  for (const b of bad.slice(0, 40)) console.error(`timpu1 ${cmd}: ${b}`);
  process.exit(1);
}
console.log(`timpu1 ${cmd}: ${ok}`);
