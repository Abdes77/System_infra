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
//   tsx tools/config/storage.ts --to-patches [--tenant <id>] [--target <t>]
//       the conversion of online step 0401 (whole-body overrides to patch entries), for a tenant
//       the step reported once its cause is repaired, after a way back and forth, or every
//       active tenant
//   tsx tools/config/storage.ts --check patches [--tenant <id>] [--target <t>]
//       changes nothing; exits 1, naming them, when the published document or the open draft of
//       a tenant in storage 2 still holds a whole-body override of an object live below
//
// One line per tenant; exits 1 when a tenant failed or was refused. Each tenant is one transaction
// as the migrator through `commitChange` (packages/config/src/server/convert.ts), under the lock that
// keeps a move of it out (packages/db/src/move-guard.ts): a tenant that is being moved is refused.
import { fileURLToPath } from 'node:url';
import {
  legacyOverridesOf,
  type PatchConversion,
  type StorageMove,
  storageOf,
  toDocuments,
  toPatches,
  toRows,
} from '../../packages/config/src/server/convert.ts';
import { commandEnv, type Env, targetFromArgs } from '../../packages/db/src/env.ts';
import { withToolLocks } from '../../packages/db/src/move-guard.ts';
import { platformApi } from '../../packages/db/src/platform-api.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import { reasonOf } from './online.ts';

const USAGE =
  'usage: tsx tools/config/storage.ts --to-documents | --to-rows | --to-patches | --check rows|patches [--tenant <id>] [--target <t>]';

export type StorageCommand =
  | {
      mode: 'to-documents' | 'to-rows' | 'to-patches';
      tenantId: string | null;
      target: string | undefined;
    }
  | { mode: 'check'; tenantId: string | null; target: string | undefined }
  | { mode: 'check-patches'; tenantId: string | null; target: string | undefined };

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
  const modes = ['--to-documents', '--to-rows', '--to-patches', '--check'].filter((m) =>
    argv.includes(m),
  );
  if (modes.length !== 1) throw new Error(USAGE);
  if (modes[0] === '--check') {
    const what = argOf('--check');
    if (what !== 'rows' && what !== 'patches') {
      throw new Error(`--check takes "rows" or "patches"\n${USAGE}`);
    }
    return {
      mode: what === 'rows' ? 'check' : 'check-patches',
      tenantId: argOf('--tenant'),
      target,
    };
  }
  const tenantId = argOf('--tenant');
  const mode =
    modes[0] === '--to-rows'
      ? 'to-rows'
      : modes[0] === '--to-patches'
        ? 'to-patches'
        : 'to-documents';
  return { mode, tenantId, target };
}

/** The tenants a command is about: the one named, or every active tenant in id order. */
export async function tenantsOf(env: Env, tenantId: string | null): Promise<string[]> {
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

const patchLineOf = (tenantId: string, c: PatchConversion): string => {
  if (!c.converted) {
    if (c.storage === null) return `${tenantId}: left alone, no configuration`;
    if (c.storage === 1) return `${tenantId}: skipped, in storage 1 (move it with --to-rows first)`;
    return `${tenantId}: left alone, no whole-body override to convert`;
  }
  const version =
    c.version === null
      ? 'the published version had nothing to convert'
      : `version ${c.version}: ${c.overrides} override(s) stored as patches, ${c.removed} removed`;
  const draft = c.draft
    ? `; the open draft (rev ${c.draft.rev}): ${c.draft.overrides} converted, ${c.draft.removed} removed`
    : '';
  return `${tenantId}: converted, ${version}${draft}`;
};

/** `--check patches`: the tenants in storage 2 that still hold a whole-body override. */
async function checkPatches(
  env: Env,
  tenants: string[],
  log: (line: string) => void,
): Promise<number> {
  const behind: string[] = [];
  for (const tenantId of tenants) {
    const found = await legacyOverridesOf(tenantDbFor(tenantId, 'migrator', env));
    if (found?.storage !== 2) continue;
    const where = [
      ...(found.published.length > 0 ? [`published ${found.published.join(' ')}`] : []),
      ...(found.draft.length > 0 ? [`draft ${found.draft.join(' ')}`] : []),
    ];
    if (where.length > 0) behind.push(`${tenantId} (${where.join('; ')})`);
  }
  if (behind.length > 0) {
    log(
      `config patches: ${behind.length} tenant(s) still hold whole-body overrides: ${behind.join(', ')}`,
    );
    return 1;
  }
  log(
    `config patches: no tenant in storage 2 holds a whole-body override of an object live below (${tenants.length} checked)`,
  );
  return 0;
}

/** Runs one command; resolves to the exit code. `lockMs`: how long to try for a tenant's lock (tests). */
export async function runStorage(
  command: StorageCommand,
  log: (line: string) => void = (line) => console.log(line),
  env: Env = commandEnv(command.target),
  { lockMs }: { lockMs?: number } = {},
): Promise<number> {
  const tenants = await tenantsOf(env, command.tenantId);
  if (command.mode === 'check') {
    const behind: string[] = [];
    for (const tenantId of tenants) {
      const storage = await storageOf(tenantDbFor(tenantId, 'migrator', env));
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
  if (command.mode === 'check-patches') return checkPatches(env, tenants, log);
  const { mode } = command;
  const write = async (tenantId: string): Promise<string> => {
    const db = tenantDbFor(tenantId, 'migrator', env);
    if (mode === 'to-patches') return patchLineOf(tenantId, await toPatches(db));
    return lineOf(tenantId, await (mode === 'to-rows' ? toRows : toDocuments)(db));
  };
  let failed = 0;
  await withToolLocks(env, { lockMs }, async (guarded) => {
    for (const tenantId of tenants) {
      let done: string | undefined;
      try {
        const { refused } = await guarded(tenantId, async () => {
          done = await write(tenantId);
        });
        if (refused) failed += 1;
        log(refused ? `${tenantId}: refused: ${refused.reason}` : (done as string));
      } catch (error) {
        failed += 1;
        const how =
          done === undefined ? `${tenantId}: FAILED, rolled back` : `${done}; FAILED after it`;
        log(`${how}: ${reasonOf(error)}`);
      }
    }
  });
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
