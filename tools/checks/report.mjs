// `node tools/checks/report.mjs [--extras] [root]`: checks docs/BUILD_REPORT.md against the readings.
// It fails unless:
//   - a table row starting with each of K1 to K8 and R1 to R56 exists (R57 to R63 with --extras);
//   - each KPI row has a cell equal to its verdict from autobuild/kpi.json: "pass", "missed" (a value
//     that misses the target), "fail" (no value), or "not built (<step>)" when the reading carries
//     notBuilt;
//   - each suite of docs/acceptance/suites.json has a row starting with its id and a cell equal
//     to its result ("pass", "fail", "missed", "not built", "skipped"); with --extras a suite listed with
//     `extras: true` in tools/accept/suites.json and missing from the readings needs "not run";
//   - the R30 row has a cell that is exactly "met" (F-01 was closed by T01AS04; "met with
//     exception" no longer passes);
//   - docs/HUMAN_TODO.md has a heading for each of: R30 decision, accounts, domain, environment
//     variables, database roles, first migration, staff owner, tenant number one, live checks,
//     CI workflow, before the first paying customer.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, kpiIds, kpiVerdict, readKpi, repoRoot } from '../kpi/lib.mjs';

export const TODO_SECTIONS = [
  ['R30 decision', /R30/i],
  ['accounts', /account/i],
  ['domain', /domain/i],
  ['environment variables', /environment variable/i],
  ['database roles', /database role/i],
  ['first migration', /first migration/i],
  ['staff owner', /staff owner/i],
  ['tenant number one', /tenant number one/i],
  ['live checks', /live check/i],
  ['CI workflow', /CI workflow|workflow/i],
  ['before the first paying customer', /first paying customer/i],
];

const rows = (text) =>
  text
    .split('\n')
    .filter((l) => l.trim().startsWith('|'))
    .map((l) =>
      l
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim().replace(/^`|`$/g, '').replace(/\*\*/g, '')),
    );

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export function verdictOf(reading) {
  if (reading && typeof reading.notBuilt === 'string' && (reading.value ?? null) === null) {
    return `not built (${reading.notBuilt})`;
  }
  const verdict = kpiVerdict(reading);
  return verdict === 'none' ? 'fail' : verdict;
}

export function checkReport({ root = repoRoot, extras = false } = {}) {
  const errors = [];
  const reportFile = join(root, 'docs', 'BUILD_REPORT.md');
  if (!existsSync(reportFile)) return ['docs/BUILD_REPORT.md is missing'];
  const table = rows(readFileSync(reportFile, 'utf8'));
  const rowOf = (id) => table.find((r) => r[0] === id);
  const has = (row, text) => row.some((c) => c.toLowerCase() === text.toLowerCase());

  const kpi = readKpi(root);
  for (const id of [...kpiIds, 'K8']) {
    const row = rowOf(id);
    if (!row) {
      errors.push(`no row for ${id}`);
      continue;
    }
    const verdict = verdictOf(kpi[id]);
    if (!has(row, verdict))
      errors.push(`${id} verdict should be "${verdict}" as in autobuild/kpi.json`);
  }

  const rs = range(1, 56).concat(extras ? range(57, 63) : []);
  for (const n of rs) {
    const row = rowOf(`R${n}`);
    if (!row) errors.push(`no row for R${n}`);
    else if (n === 30 && !row.some((c) => /^met$/i.test(c.trim()))) {
      errors.push('R30 must be reported as "met"');
    }
  }

  const suitesFile = join(root, 'docs', 'acceptance', 'suites.json');
  let readings = [];
  if (!existsSync(suitesFile)) errors.push('docs/acceptance/suites.json is missing');
  else readings = JSON.parse(readFileSync(suitesFile, 'utf8'));
  for (const s of readings) {
    const row = rowOf(s.id);
    if (!row) errors.push(`no row for suite ${s.id}`);
    else if (!has(row, s.result))
      errors.push(`suite ${s.id} result should be "${s.result}" as in suites.json`);
  }
  const listFile = join(root, 'tools', 'accept', 'suites.json');
  if (extras && existsSync(listFile)) {
    for (const s of JSON.parse(readFileSync(listFile, 'utf8')).suites ?? []) {
      if (!s.extras || readings.some((r) => r.id === s.id)) continue;
      const row = rowOf(s.id);
      if (!row) errors.push(`no row for extras suite ${s.id}`);
      else if (!has(row, 'not run'))
        errors.push(`extras suite ${s.id} has no reading and should say "not run"`);
    }
  }

  const todoFile = join(root, 'docs', 'HUMAN_TODO.md');
  if (!existsSync(todoFile)) errors.push('docs/HUMAN_TODO.md is missing');
  else {
    const headings = readFileSync(todoFile, 'utf8')
      .split('\n')
      .filter((l) => /^#{1,6}\s/.test(l));
    for (const [name, re] of TODO_SECTIONS) {
      if (!headings.some((h) => re.test(h)))
        errors.push(`docs/HUMAN_TODO.md has no section for ${name}`);
    }
  }
  return errors;
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const root = args.find((a) => !a.startsWith('--')) ?? repoRoot;
  const errors = checkReport({ root, extras: args.includes('--extras') });
  if (errors.length > 0) {
    console.error(`report: failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
    process.exit(1);
  }
  console.log('report: ok');
}
