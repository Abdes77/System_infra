// Track TVSP, planner's check of TVSPS06's documents (not a builder file; protected in every step).
import { readFileSync } from 'node:fs';

const rd = (f) => {
  try {
    return readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};
const bad = [];
const section = (file, heading) => {
  const ls = rd(file).split('\n');
  const i = ls.indexOf(heading);
  if (i < 0) {
    bad.push(`${file} has no heading ${heading}`);
    return '';
  }
  const rest = ls.slice(i + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
};
const need = (text, where, words) => {
  if (text) for (const w of words) if (!text.includes(w)) bad.push(`${where} lacks ${w}`);
};
need(section('docs/ARCHITECTURE.md', '## pnpm verify under its limit (track TVSP)'), 'the ARCHITECTURE TVSP section', [
  'tools/test/count.mjs',
  'tools/test/under-load.mjs',
  '.tmp/verify',
  'tools/verify.mjs',
  'tools/verify-run.mjs',
]);
need(section('docs/HOWTO.md', '## Keep pnpm verify under its limit'), 'the HOWTO section', [
  'count.mjs --compare',
  'count.mjs --slowest',
  'under-load.mjs',
  'verify.mjs --only',
  '1,000 s',
]);
const k = section('docs/KPI_LOG.md', '## Track TVSP');
for (const id of ['KVSP1', 'KVSP2', 'KVSP3']) if (k && !k.includes(`| ${id} |`)) bad.push(`the KPI_LOG TVSP section has no ${id} row`);
const b = section('docs/BUILD_REPORT.md', '## Final build, track TVSP');
if (b) {
  for (let n = 1; n <= 5; n++) if (!b.split('\n').some((l) => l.startsWith(`| QVSP.${n} |`))) bad.push(`no row QVSP.${n}`);
  const q4 = b.split('\n').find((l) => l.startsWith('| QVSP.4 |')) || '';
  if (q4 && !/partly/i.test(q4)) bad.push('the QVSP.4 row does not say "partly" (the GitHub half is read on the pull request)');
  for (const w of ['Not verified:', 'For the chain session:']) if (!b.includes(w)) bad.push(`the BUILD_REPORT TVSP section lacks ${w}`);
  // Owed reviews: every file named in a `Changed sensitive files:` line of TVSPS02 and TVSPS05.
  const owed = b.split('\n').find((l) => l.startsWith('Owed reviews:'));
  const files = [];
  for (const id of ['TVSPS02', 'TVSPS05']) {
    const l = rd(`autobuild/reports/${id}.md`).split('\n').find((x) => x.startsWith('Changed sensitive files:'));
    if (!l) continue;
    for (const m of l.slice('Changed sensitive files:'.length).matchAll(/[\w@./-]+\.[a-z]{2,4}\b/g)) files.push(m[0]);
  }
  if (!owed) bad.push('the BUILD_REPORT TVSP section has no "Owed reviews:" line');
  else if (files.length === 0 && owed.trim() !== 'Owed reviews: none') bad.push('no sensitive file changed, so the line must read "Owed reviews: none"');
  else for (const f of files) if (!owed.includes(f)) bad.push(`"Owed reviews:" does not name ${f}`);
}
if (!rd('docs/DECISIONS.md').split('\n').some((l) => l.startsWith('- TVSPS06:'))) bad.push('docs/DECISIONS.md has no - TVSPS06: line');
if (bad.length) {
  console.error(`documents TVSPS06: ${bad.join('; ')}`);
  process.exit(1);
}
console.log('documents TVSPS06 ok');
