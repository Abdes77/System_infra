// Track TVSP2, planner's check (not a builder file; protected in every step).
// node autobuild/checks/kpi-section.mjs <step> <KPI>[:<min rows>] …
// `tools/checks/kpi-log.mjs` finds a KPI's row anywhere in docs/KPI_LOG.md, and track TVSP already
// wrote KVSP1 to KVSP3 rows; this check reads only the section `## Track TVSP2` (to the next `## `
// heading) and fails unless it has, for each KPI named, at least <min rows> (default 1) table rows
// `| <date> | <step> | <KPI> | <reading> | <note> |` with that step, a date and a reading.
import { readFileSync } from 'node:fs';

const [step, ...wanted] = process.argv.slice(2);
if (!step || !wanted.length) {
  console.error('usage: node autobuild/checks/kpi-section.mjs <step> <KPI>[:<min rows>] …');
  process.exit(2);
}
const all = readFileSync('docs/KPI_LOG.md', 'utf8').split('\n');
const at = all.indexOf('## Track TVSP2');
const bad = [];
let section = [];
if (at < 0) bad.push('docs/KPI_LOG.md has no heading "## Track TVSP2"');
else {
  const rest = all.slice(at + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  section = end < 0 ? rest : rest.slice(0, end);
}
const rows = section
  .filter((l) => l.startsWith('|'))
  .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
for (const w of wanted) {
  const [kpi, min = '1'] = w.split(':');
  const n = rows.filter((c) => c.length >= 5 && /^\d{4}-\d{2}-\d{2}$/.test(c[0]) && c[1] === step && c[2] === kpi && c[3]).length;
  if (n < Number(min)) bad.push(`the TVSP2 section has ${n} ${kpi} rows of step ${step}, want at least ${min}`);
}
if (bad.length) {
  console.error(`kpi-section: ${bad.join('; ')}`);
  process.exit(1);
}
console.log(`kpi-section ok: ${step} ${wanted.join(' ')}`);
