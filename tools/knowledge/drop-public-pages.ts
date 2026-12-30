// pnpm knowledge:drop-public-pages [--tenant <id>] [--apply] [--target dev|test|split|e2e|perf]
//
// Takes the public pages about the business (track TWS11; packages/server/src/knowledge/
// public-pages.ts) out of the knowledge sources of all tenants, whatever their status, or of one:
// their rows, declined ones too, with their page rows and the values they gave the business profile,
// and archives their facts that no person edited. It is run before a build from before that track goes live again: such a build takes a
// public page for the tenant's website and reads the whole site it stands on. Switch the feature
// `knowledge.profile` off first, or the next reading of a website proposes pages anew.
//
// Without `--apply` it only says what it would do. One line per tenant that has such rows, then a
// last line with the totals. A tenant that cannot be read or changed gets a line with the kind of
// the error, the others go on, and the command exits 1; run it again then, it goes on where it
// stopped. Nothing printed holds an address, a fact or a database URL.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { commandEnv } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import {
  countPublicPages,
  dropPublicPages,
} from '../../packages/server/src/knowledge/public-pages.ts';
import { listTenants } from '../db/storage.mjs';
import { rebuildEnv } from '../jobs/rebuild.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME = 'knowledge:drop-public-pages';

export const USAGE = `usage: pnpm ${NAME} [--tenant <id>] [--apply] [--target dev|test|split|e2e|perf]`;

/** A refusal of the command line itself. */
class UsageError extends Error {}

export interface DropArgs {
  target: string | undefined;
  tenantId: string | undefined;
  apply: boolean;
}

/** Reads the command line; throws on an unknown option, an argument or a wrong tenant id. */
export function parseDropArgs(argv: readonly string[]): DropArgs {
  const parse = () =>
    parseArgs({
      args: argv[0] === '--' ? argv.slice(1) : [...argv],
      options: {
        target: { type: 'string' },
        tenant: { type: 'string' },
        apply: { type: 'boolean' },
      },
      strict: true,
    }).values;
  let values: ReturnType<typeof parse>;
  try {
    values = parse();
  } catch {
    throw new UsageError();
  }
  const { target, tenant, apply = false } = values;
  if (target?.trim() === '' || (tenant !== undefined && !UUID.test(tenant))) throw new UsageError();
  return { target, tenantId: tenant?.toLowerCase(), apply };
}

export interface CommandDeps {
  out?(line: string): void;
  err?(line: string): void;
  /** The tenants without `--tenant`: every one of the platform (a test names its own). */
  tenants?(): Promise<readonly string[]>;
}

const allTenants = async (target: string | undefined): Promise<string[]> =>
  (await listTenants(commandEnv(target))).map(({ id }: { id: string }) => id);

/** Runs one command line (without `node` and the script) and answers the exit code. */
export async function main(argv: readonly string[], deps: CommandDeps = {}): Promise<number> {
  const out = deps.out ?? ((line) => console.log(line));
  const err = deps.err ?? ((line) => console.error(line));
  let args: DropArgs;
  try {
    args = parseDropArgs(argv);
    // The connections of `@erp/db` read the process environment when they open: set it first.
    Object.assign(process.env, rebuildEnv(args.target));
  } catch {
    err(`${NAME}: usage`);
    out(USAGE);
    return 1;
  }
  const { apply, tenantId, target } = args;
  const tenants =
    tenantId === undefined ? await (deps.tenants ?? (() => allTenants(target)))() : [tenantId];
  const total = { tenants: 0, pages: 0, failed: 0 };
  for (const id of tenants) {
    try {
      const db = getTenantDb(id, 'client');
      let pages = await countPublicPages(db);
      if (pages === 0) continue;
      let facts = '';
      if (apply) {
        const actor = { userId: null, staffId: null, requestId: `${NAME}:${newId()}` };
        const dropped = await dropPublicPages(db, actor);
        pages = dropped.pages;
        facts = `, ${dropped.archivedItems} fact(s) archived`;
      }
      total.tenants += 1;
      total.pages += pages;
      out(`tenant ${id}: ${pages} public page(s) ${apply ? 'deleted' : 'to delete'}${facts}`);
    } catch (error) {
      total.failed += 1;
      const { code, name } = error as { code?: unknown; name?: unknown };
      err(`${NAME}: tenant ${id} left out: ${String(code ?? name ?? 'Error')}`);
    }
  }
  const failed = total.failed === 0 ? '' : `, ${total.failed} tenant(s) left out`;
  out(
    `${NAME}: ${total.pages} public page(s) of ${total.tenants} tenant(s) ${
      apply ? 'deleted' : 'to delete; nothing was changed, --apply does it'
    }${failed}`,
  );
  return total.failed === 0 ? 0 : 1;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  let code = 1;
  try {
    code = await main(process.argv.slice(2));
  } catch (error) {
    const { code: reason, name } = error as { code?: unknown; name?: unknown };
    console.error(`${NAME}: ${String(reason ?? name ?? 'Error')}`);
  }
  process.exit(code);
}
