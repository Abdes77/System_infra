// `node tools/kpi/sites.mjs [--only KWS9[,KWS1]] [--gate]`: the KPIs of the websites, one file each
// at `tools/kpi/sites/<id in lower case>.mjs` with
//   export const kpi = { id, target };
//   export async function measure({ argv, root }): Promise<{ value, pass, detail, reading }>
// The reading goes into autobuild/kpi.json and one row of docs/KPI_LOG.md (step from `KL_STEP`),
// unless `measure` answers `record: false`. A measurement that broke has the value null. Exit 1 for
// one that broke, for an unknown id and, with `--gate`, for a missed target.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

const folder = join(import.meta.dirname, 'sites');

/** The ids asked for with `--only`, all of the folder without it; throws for an unknown one. */
export function chosen(argv) {
  const all = readdirSync(folder)
    .filter((name) => /^kws\d+\.mjs$/.test(name))
    .map((name) => name.slice(0, -'.mjs'.length).toUpperCase());
  const at = argv.indexOf('--only');
  if (at < 0) return all;
  const ids = (argv[at + 1] ?? '').split(',').map((id) => id.trim().toUpperCase());
  const unknown = ids.filter((id) => !all.includes(id));
  if (unknown.length > 0) throw new Error(`--only takes ids of ${all.join(', ')}`);
  return ids;
}

/** Measures one, writes what there is to write and answers the exit code. */
export async function runKpi({ kpi, measure }, argv, root = repoRoot) {
  let result;
  try {
    result = await measure({ argv, root });
  } catch (error) {
    result = { value: null, pass: false, detail: `measurement broke: ${error?.message ?? error}` };
  }
  const { value, pass, detail } = result;
  const verdict = value === null ? 'measurement broke' : pass ? 'target met' : 'target missed';
  console.log(`${kpi.id}: ${value ?? 'no reading'}; ${detail}; ${verdict}`);
  if (result.record !== false) {
    record(kpi.id, { value, pass, detail, target: kpi.target }, argv, root);
    const day = new Date().toISOString().slice(0, 10);
    const step = process.env.KL_STEP || 'TWS18S04';
    const cell = (text) => String(text).replaceAll('|', '/').replaceAll(/\s+/g, ' ');
    logRow(
      root,
      `| ${day} | ${step} | ${kpi.id} | ${cell(value ?? 'no reading')} | ${verdict}; ${cell(detail)} |`,
    );
  }
  return value === null || (argv.includes('--gate') && !pass) ? 1 : 0;
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2);
  let code = 0;
  for (const id of chosen(argv)) {
    const file = await import(`./sites/${id.toLowerCase()}.mjs`);
    code = Math.max(code, await runKpi(file, argv));
  }
  process.exit(code);
}
