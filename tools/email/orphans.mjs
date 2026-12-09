// pnpm email:orphans [--remove]: the sending domains the email provider holds that no row of
// `platform.email_domains` holds (design part 9, 4.4 and section 8: deleted tenants and failed
// adds leave domains at the provider, and the provider charges for each). Prints one domain per
// line and the count; `--remove` removes each one through `removeDomain` and says so. The rows
// are read as erp_admin; nothing is written to the database. Exit code 1 when a removal failed.
import { fileURLToPath } from 'node:url';
import { commandEnv, loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { emailProvider } from '../../packages/server/src/adapters/email-provider.ts';

/** The domains the provider holds and no row holds, in the provider's order, each once. */
export async function findOrphans({ provider, sql }) {
  const held = new Set(
    (await sql.unsafe('select domain from platform.email_domains')).map((r) =>
      String(r.domain).toLowerCase(),
    ),
  );
  const seen = new Set();
  const orphans = [];
  for (const d of await provider.listDomains()) {
    const key = d.domain.toLowerCase();
    if (held.has(key) || seen.has(key)) continue;
    seen.add(key);
    orphans.push(d);
  }
  return orphans;
}

/**
 * Runs the tool. `provider` defaults to `emailProvider()`, `argv` is the list of arguments after
 * the script, `log` receives each line, and `sql` (a postgres.js client) defaults to a connection
 * as erp_admin that is closed afterwards. Returns `{ orphans, removed, failed }`.
 */
export async function runOrphans({
  provider = emailProvider(),
  argv = [],
  log = console.log,
  sql,
} = {}) {
  const unknown = argv.filter((a) => a !== '--remove');
  if (unknown.length > 0) throw new Error(`email:orphans: unknown argument ${unknown[0]}`);
  const remove = argv.includes('--remove');
  const own = !sql;
  const db = sql ?? connect(loadDbEnv('admin', commandEnv(undefined)).platformUrl);
  try {
    const orphans = await findOrphans({ provider, sql: db });
    for (const o of orphans) log(o.domain);
    log(`orphans: ${orphans.length}`);
    let removed = 0;
    let failed = 0;
    if (remove) {
      for (const o of orphans) {
        try {
          await provider.removeDomain(o.providerId);
          removed += 1;
          log(`removed ${o.domain}`);
        } catch (error) {
          failed += 1;
          log(`failed ${o.domain}: ${error instanceof Error ? error.message : 'error'}`);
        }
      }
      log(`removed: ${removed}`);
    }
    return { orphans: orphans.map((o) => o.domain), removed, failed };
  } finally {
    if (own) await db.end({ timeout: 5 });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runOrphans({ argv: process.argv.slice(2) })
    .then((r) => {
      if (r.failed > 0) process.exit(1);
    })
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
