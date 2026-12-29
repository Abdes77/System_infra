// The published definitions that read a field hidden from some role, by hand, run with tsx:
//
//   pnpm exec tsx tools/config/hidden-reads.ts [--tenant <id>] [--target <t>]
//
// For the tenant named, or every active tenant, it lists each default, show-when condition and rule
// of a record type and each condition of a role that reads a field hidden from another role which
// reads the record type (`hiddenReads` of packages/config/src/hidden-reads.ts). Since the repair of
// the review findings F1, F2a and F2b nobody from whom the field is hidden can publish such a
// definition; what was published before stays as it is, and whoever sees the field may have meant it.
// So a person looks at each line. The command only reads, and prints ids and role keys, never a
// value, a label or the text of a formula. Exits 0 when it read every tenant, else 1.
import { fileURLToPath } from 'node:url';
import { hiddenReads } from '../../packages/config/src/hidden-reads.ts';
import { effectiveConfig } from '../../packages/config/src/index.ts';
import { getPublished } from '../../packages/config/src/server/store.ts';
import { layersOf } from '../../packages/config/src/server/tenant-store.ts';
import { type Env, targetFromArgs } from '../../packages/db/src/env.ts';
import { registryEnv } from '../../packages/db/src/migrate-targets.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import { reasonOf } from './online.ts';
import { tenantsOf } from './storage.ts';

const USAGE = 'usage: tsx tools/config/hidden-reads.ts [--tenant <id>] [--target <t>]';

export interface HiddenReadsCommand {
  tenantId: string | null;
  target: string | undefined;
}

/** Reads the command line; throws with the usage on anything else. */
export function parseArgs(argv: string[]): HiddenReadsCommand {
  const target = targetFromArgs(argv);
  let tenantId: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    if (arg.startsWith('--target=')) continue;
    const value = argv[i + 1];
    if ((arg !== '--tenant' && arg !== '--target') || !value || value.startsWith('--')) {
      throw new Error(USAGE);
    }
    if (arg === '--tenant') tenantId = value;
    i += 1;
  }
  return { tenantId, target };
}

/** Runs the check; resolves to the exit code. */
export async function runHiddenReads(
  command: HiddenReadsCommand,
  log: (line: string) => void = (line) => console.log(line),
  env: Env = registryEnv(command.target),
): Promise<number> {
  const tenants = await tenantsOf(env, command.tenantId);
  let failed = 0;
  let found = 0;
  let within = 0;
  for (const tenantId of tenants) {
    try {
      const published = await getPublished(tenantDbFor(tenantId, 'migrator', env));
      if (published === null) continue;
      const layers = await layersOf(published.pins);
      const reads = hiddenReads(effectiveConfig({ layers, doc: published.doc }));
      if (reads.length > 0) within += 1;
      found += reads.length;
      for (const r of reads) {
        log(
          `${tenantId}: ${r.kind} objects.${r.objectId} ${r.path}, hidden from ${r.hiddenFrom.join(' ')}`,
        );
      }
    } catch (error) {
      failed += 1;
      log(`${tenantId}: FAILED: ${reasonOf(error)}`);
    }
  }
  log(
    `hidden reads: ${found} definition(s) in ${within} tenant(s) read a field hidden from some role (${tenants.length} checked, ${failed} failed)`,
  );
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let code = 1;
  try {
    code = await runHiddenReads(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`hidden reads: ${(error as Error).message}`);
  }
  // The connection pools of the tenant handles stay open; the command ends here.
  process.exit(code);
}
