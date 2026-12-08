// The storage of tenant configurations by hand (docs/design/part-04.md 3.5), run with tsx:
//
//   tsx tools/config/storage.ts --to-documents [--tenant <id>] [--target <t>]
//       the way back: storage 1 (whole documents) for one tenant, or every active tenant
//   tsx tools/config/storage.ts --to-rows [--tenant <id>] [--target <t>]
//       the move of online step 0400, for a tenant the step reported as failed once its cause
//       is repaired, or every active tenant
//   tsx tools/config/storage.ts --check rows [--tenant <id>] [--target <t>]
//       changes nothing; exits 1, naming them, when an active tenant with a configuration (or
//       the one named) is not in storage 2
//
// One line per tenant; exits 1 when a tenant failed. Each tenant is one transaction as the
// migrator through `commitChange` (packages/config/src/server/convert.ts).
import { fileURLToPath } from 'node:url';
import { type StorageMove, toDocuments, toRows } from '../../packages/config/src/server/convert.ts';
import { commandEnv, type Env, targetFromArgs } from '../../packages/db/src/env.ts';
import { platformApi } from '../../packages/db/src/platform-api.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import { reasonOf } from './online.ts';

const USAGE =
  'usage: tsx tools/config/storage.ts --to-documents | --to-rows | --check rows [--tenant <id>] [--target <t>]';

export type StorageCommand =
  | { mode: 'to-documents' | 'to-rows'; tenantId: string | null; target: string | undefined }
  | { mode: 'check'; tenantId: string | null; target: string | undefined };

/** Reads the command line; throws with the usage on anything else. */
export function parseArgs(argv: string[]): StorageCommand {
  const target = targetFromArgs(argv);
  const argOf = (flag: string): string | null => {
    const i = argv.indexOf(flag);
    if (i < 0) return null;
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value\n${USAGE}`);
    return value;
  };
  const modes = ['--to-documents', '--to-rows', '--check'].filter((m) => argv.includes(m));
  if (modes.length !== 1) throw new Error(USAGE);
  if (modes[0] === '--check') {
    if (argOf('--check') !== 'rows') throw new Error(`--check takes "rows"\n${USAGE}`);
    return { mode: 'check', tenantId: argOf('--tenant'), target };
  }
  const tenantId = argOf('--tenant');
  return { mode: modes[0] === '--to-rows' ? 'to-rows' : 'to-documents', tenantId, target };
}

/** The tenants a command is about: the one named, or every active tenant in id order. */
async function tenantsOf(env: Env, tenantId: string | null): Promise<string[]> {
  if (tenantId) return [tenantId];
  const api = platformApi('migrator', env);
  const all: string[] = [];
  let after: string | null = null;
  for (;;) {
    const ids = await api.sweep_tenants(after, 100);
    if (ids.length === 0) return all;
    all.push(...ids);
    after = ids[ids.length - 1] ?? null;
  }
}

const lineOf = (tenantId: string, move: StorageMove): string => {
  if (!move.moved) {
    return move.storage === null
      ? `${tenantId}: left alone, no configuration`
      : `${tenantId}: left alone, already in storage ${move.storage}`;
  }
  return move.storage === 2
    ? `${tenantId}: moved to storage 2 (${move.versions} version(s) read back equal, ${move.rows} row(s) inserted)`
    : `${tenantId}: moved to storage 1 (version ${move.version} holds the full document)`;
};

/** Runs one command; resolves to the exit code. */
export async function runStorage(
  command: StorageCommand,
  log: (line: string) => void = (line) => console.log(line),
  env: Env = commandEnv(command.target),
): Promise<number> {
  const tenants = await tenantsOf(env, command.tenantId);
  if (command.mode === 'check') {
    const behind: string[] = [];
    for (const tenantId of tenants) {
      const rows = await tenantDbFor(tenantId, 'migrator', env).read((tx) =>
        tx.query(`select storage from tenant.config_state where tenant_id = $1::uuid`, [
          tx.tenantId,
        ]),
      );
      const storage = rows[0] ? Number(rows[0].storage) : null;
      if (storage !== null && storage !== 2) behind.push(`${tenantId} (storage ${storage})`);
    }
    if (behind.length > 0) {
      log(`config storage: ${behind.length} tenant(s) not in storage 2: ${behind.join(', ')}`);
      return 1;
    }
    log(
      `config storage: every active tenant with a configuration is in storage 2 (${tenants.length} checked)`,
    );
    return 0;
  }
  const move = command.mode === 'to-rows' ? toRows : toDocuments;
  let failed = 0;
  for (const tenantId of tenants) {
    try {
      log(lineOf(tenantId, await move(tenantDbFor(tenantId, 'migrator', env))));
    } catch (error) {
      failed += 1;
      log(`${tenantId}: FAILED, rolled back: ${reasonOf(error)}`);
    }
  }
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let code = 1;
  try {
    code = await runStorage(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`config storage: ${(error as Error).message}`);
  }
  // The connection pools of the tenant handles stay open; the command ends here.
  process.exit(code);
}
