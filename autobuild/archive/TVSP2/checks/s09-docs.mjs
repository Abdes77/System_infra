// Track TVSP2, planner's check of TVSP2S09's documents (not a builder file; protected in every
// step). Copied from autobuild/archive/TVSP/checks/s06-docs.mjs and adapted.
// - KPI_LOG: the section `## Track TVSP2` has KVSP1, KVSP2 and KVSP3 rows.
// - When the test layout or the verify tooling changed against the last merged main (LAYOUT below):
//   ARCHITECTURE has the section `## pnpm verify under its limit, second pass (track TVSP2)` naming
//   every changed layout file, and HOWTO the section `## Keep pnpm verify under its limit: second
//   pass (track TVSP2)` with the words below. When nothing of it changed, DECISIONS has a
//   `- TVSP2S09:` line saying "layout unchanged" and neither section is required.
// - BUILD_REPORT: the section `## Final build, track TVSP2` with a row `| QVSP2.<n> |` per
//   requirement of autobuild/plan.json, the QVSP2.5 row saying "partly" (GitHub's run of the pull
//   request is read at the closing), the lines `Not verified:`, `For the chain session:` and
//   `Owed reviews:` naming every file of the `Changed sensitive files:` lines of the step reports
//   TVSP2S03 to TVSP2S07 (rescue steps included), or exactly `Owed reviews: none`; a row
//   `| views-resolve |` (the acceptance suite report.mjs asks for); and under `For the chain
//   session:` the closing instruction naming GitHub's verify job, KPI_LOG and DECISIONS.
// - DECISIONS has `- TVSP2S08:` and `- TVSP2S09:` lines.
import { readdirSync, readFileSync } from 'node:fs';
import { changedSince, planBase } from './base.mjs';

const rd = (f) => {
  try {
    return readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};
const bad = [];
const section = (file, heading, required = true) => {
  const ls = rd(file).split('\n');
  const i = ls.indexOf(heading);
  if (i < 0) {
    if (required) bad.push(`${file} has no heading ${heading}`);
    return '';
  }
  const rest = ls.slice(i + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
};
const need = (text, where, words) => {
  if (text) for (const w of words) if (!text.includes(w)) bad.push(`${where} lacks ${w}`);
};

const k = section('docs/KPI_LOG.md', '## Track TVSP2');
for (const id of ['KVSP1', 'KVSP2', 'KVSP3']) if (k && !k.includes(`| ${id} |`)) bad.push(`the KPI_LOG TVSP2 section has no ${id} row`);

const LAYOUT = [
  'vitest.config.ts',
  'tools/verify.mjs',
  'tools/verify-run.mjs',
  'tools/db/global-setup.mjs',
  'tools/db/lib.mjs',
  'tools/db/prune-test-tenants.mjs',
  'tools/test/under-load.mjs',
  'package.json',
  'turbo.json',
  'packages/*/src/testing.ts',
];
const layout = changedSince(planBase(), LAYOUT);
const decisions = rd('docs/DECISIONS.md').split('\n');
if (layout.length) {
  need(section('docs/ARCHITECTURE.md', '## pnpm verify under its limit, second pass (track TVSP2)'), 'the ARCHITECTURE TVSP2 section', layout);
  need(section('docs/HOWTO.md', '## Keep pnpm verify under its limit: second pass (track TVSP2)'), 'the HOWTO TVSP2 section', [
    'count.mjs --compare',
    'under-load.mjs',
    '1,000 s',
    '850 s',
    'node-fresh',
    'closeConnections',
  ]);
} else if (!decisions.some((l) => l.startsWith('- TVSP2S09:') && /layout unchanged/i.test(l)))
  bad.push('no layout file changed, so docs/DECISIONS.md needs a "- TVSP2S09: … layout unchanged …" line');

const b = section('docs/BUILD_REPORT.md', '## Final build, track TVSP2');
if (b) {
  const reqs = Object.keys(JSON.parse(rd('autobuild/plan.json') || '{}').requirements || {});
  const rows = b.split('\n');
  for (const r of reqs) if (!rows.some((l) => l.startsWith(`| ${r} |`))) bad.push(`no row ${r}`);
  const target = rows.find((l) => l.startsWith('| QVSP2.5 |')) || '';
  if (target && !/partly/i.test(target)) bad.push('the QVSP2.5 row does not say "partly" (the GitHub half is read on the pull request)');
  for (const w of ['Not verified:', 'For the chain session:']) if (!b.includes(w)) bad.push(`the BUILD_REPORT TVSP2 section lacks ${w}`);
  if (!rows.some((l) => l.startsWith('| views-resolve |'))) bad.push('the BUILD_REPORT TVSP2 section has no row "| views-resolve |"');
  const chain = b.slice(b.indexOf('For the chain session:'));
  for (const w of ['GitHub', 'KPI_LOG', 'DECISIONS']) if (b.includes('For the chain session:') && !chain.includes(w)) bad.push(`"For the chain session:" lacks the closing instruction (no "${w}")`);
  const owed = rows.find((l) => l.startsWith('Owed reviews:'));
  const files = new Set();
  for (const f of readdirSync('autobuild/reports').filter((x) => /^TVSP2S0[3-7][a-z]*\.md$/.test(x))) {
    const l = rd(`autobuild/reports/${f}`).split('\n').find((x) => x.startsWith('Changed sensitive files:'));
    if (!l) continue;
    for (const m of l.slice('Changed sensitive files:'.length).matchAll(/[\w@./-]+\/[\w@.-]+\.[a-z]{2,4}\b/g)) files.add(m[0]);
  }
  if (!owed) bad.push('the BUILD_REPORT TVSP2 section has no "Owed reviews:" line');
  else if (files.size === 0 && owed.trim() !== 'Owed reviews: none') bad.push('no sensitive file changed, so the line must read "Owed reviews: none"');
  else for (const f of files) if (!owed.includes(f)) bad.push(`"Owed reviews:" does not name ${f}`);
}
for (const id of ['TVSP2S08', 'TVSP2S09']) if (!decisions.some((l) => l.startsWith(`- ${id}:`))) bad.push(`docs/DECISIONS.md has no - ${id}: line`);
if (bad.length) {
  console.error(`documents TVSP2S09:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`documents TVSP2S09 ok (layout files changed: ${layout.length ? layout.join(', ') : 'none'})`);
