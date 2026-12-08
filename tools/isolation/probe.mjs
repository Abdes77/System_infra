// pnpm isolation:probe [--role admin|client|migrator] [--target <t>] [--json]: runs
// probeIsolation (packages/db/src/isolation-probe.ts) on every tenant database configured for
// the role and prints one line per database and one per defect, or with --json only the report.
// Exits 1 on any defect or error, else 0. It only reads.
import { commandEnv, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { probeIsolation } from '../../packages/db/src/isolation-probe.ts';
import { tenantPool } from '../../packages/db/src/tenant-db.ts';

const ROLES = ['admin', 'client', 'migrator'];

function roleFromArgs(argv) {
  const i = argv.indexOf('--role');
  const inline = argv.find((a) => a.startsWith('--role='));
  const role = i >= 0 ? argv[i + 1] : (inline?.slice('--role='.length) ?? 'admin');
  if (!ROLES.includes(role ?? '')) {
    throw new Error(`--role needs one of ${ROLES.join(', ')}`);
  }
  return role;
}

function print(report) {
  for (const db of report.databases) {
    const state = db.defects.length === 0 ? 'ok' : `${db.defects.length} defects`;
    console.log(`database ${db.id}: ${db.relations} relations, ${state}`);
    for (const d of db.defects) {
      const where = [d.relation, d.role && `role ${d.role}`].filter(Boolean).join(', ');
      console.log(`  ${d.code}${where ? ` (${where})` : ''}: ${d.detail}`);
    }
  }
  console.log(
    `isolation:probe ${report.ok ? 'ok' : 'FAILED'}: ${report.databases.length} databases in ${report.durationMs} ms`,
  );
}

async function main(argv) {
  const json = argv.includes('--json');
  const role = roleFromArgs(argv);
  const env = commandEnv(targetFromArgs(argv));
  const ids = Object.keys(loadDbEnv(role, env).tenantUrls);
  try {
    const report = await probeIsolation({ role, env, databaseIds: ids });
    if (json) console.log(JSON.stringify(report, null, 2));
    else print(report);
    return report.ok ? 0 : 1;
  } finally {
    // No export closes the pools: end the ones this run used so the process exits.
    for (const id of ids) await tenantPool(id, role, env).end({ timeout: 5 });
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(`isolation:probe: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  },
);
