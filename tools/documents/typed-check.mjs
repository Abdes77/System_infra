// Lists every tenant whose published configuration breaks the rule on typed tables
// (docs/design/part-15.md D3; docs/contracts/records.md §1.5, configuration.md §4.2): a record type
// on a table that is not registered, a second one on the same table, a tenant's own type on a
// table only a template may use, a field on the wrong column. Read only: run it before and after a
// release that adds a typed table or changes the rule.
//
//   pnpm exec tsx tools/documents/typed-check.mjs [--target <t>] [--least <n>] [--tenant <id>]
//
// Reads the active tenants one at a time, each through its own handle, or only the one named, and
// judges the layers and the document of the published version with `stackIssues`, as publishing
// does. Prints `<tenant id> <path> <code>` for each `invalid_storage` and `invalid_column`, then
// `<n> tenant(s) read, <m> refused`. A tenant without a configuration has nothing to judge and is
// not counted as read. Never prints a tenant's name or its data.
//
// Exit 0: no tenant is refused. Exit 1: one is, one could not be read (named, with the kind of the
// error), or fewer than `--least` (default 0) were read. Exit 2: a wrong argument.
import { pathToFileURL } from 'node:url';
import { stackIssues } from '../../packages/config/src/index.ts';
import { getPublished } from '../../packages/config/src/server/index.ts';
import { isMigrateTarget, targetFromArgs } from '../../packages/db/src/env.ts';
import { registryEnv } from '../../packages/db/src/migrate-targets.ts';
import { platformApi } from '../../packages/db/src/platform-api.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';

const USAGE =
  'usage: tsx tools/documents/typed-check.mjs [--target <t>] [--least <n>] [--tenant <id>]';
const CODES = new Set(['invalid_storage', 'invalid_column']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PAGE = 100;

export class UsageError extends Error {}

/** Reads the command line; throws a `UsageError` on anything else. */
export function parseArgs(argv) {
  const values = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const [, name, inline] = /^--(target|least|tenant)(?:=(.*))?$/s.exec(argv[i]) ?? [];
    if (name === undefined) throw new UsageError(`unknown argument "${argv[i]}"`);
    if (values.has(name)) throw new UsageError(`--${name} is given twice`);
    if (inline === undefined) i += 1;
    const value = inline ?? argv[i];
    if (!value || value.startsWith('--')) throw new UsageError(`--${name} needs a value`);
    values.set(name, value);
  }
  const target = targetFromArgs(argv);
  if (target !== undefined && !isMigrateTarget(target)) {
    throw new UsageError(`unknown target "${target}"`);
  }
  const least = values.get('least') ?? '0';
  if (!/^\d{1,9}$/.test(least))
    throw new UsageError(`--least takes a whole number, not "${least}"`);
  const tenant = values.get('tenant');
  if (tenant !== undefined && !UUID.test(tenant))
    throw new UsageError('--tenant takes a tenant id');
  return { target, least: Number(least), tenant };
}

/** The ids of the active tenants, in id order. */
export async function* activeTenants(api) {
  for (let after = null; ; ) {
    const ids = await api.sweep_tenants(after, PAGE);
    if (ids.length === 0) return;
    yield* ids;
    after = ids.at(-1);
  }
}

/** The published stack of a tenant; null without a configuration. */
async function publishedStack(env, tenantId, layerOf) {
  const published = await getPublished(tenantDbFor(tenantId, 'migrator', env));
  if (published === null) return null;
  const layers = [];
  for (const pin of published.pins) layers.push(await layerOf(pin));
  return { layers, doc: published.doc };
}

/**
 * Runs the check; resolves to the exit code. `tenants` lists the tenants to read in place of the
 * active ones (for a test, which has a database of many others); `--tenant` names one.
 */
export async function runCheck(
  { target, least, tenant },
  { log = console.log, tenants = activeTenants } = {},
) {
  const env = registryEnv(target);
  const api = platformApi('migrator', env);
  // A published template version never changes, so each is fetched once.
  const known = new Map();
  const layerOf = async ({ templateId, version }) => {
    const key = `${templateId}:${version}`;
    if (!known.has(key)) {
      const layer = await api.template_version(templateId, version);
      if (!layer) throw Object.assign(new Error('no such version'), { name: 'MissingTemplate' });
      known.set(key, { templateId, version, doc: layer.doc });
    }
    return known.get(key);
  };
  const totals = { read: 0, refused: 0, unread: 0 };
  for await (const tenantId of tenant === undefined ? tenants(api) : [tenant]) {
    try {
      const stack = await publishedStack(env, tenantId, layerOf);
      if (stack === null) continue;
      const issues = stackIssues(stack).filter((i) => CODES.has(i.code));
      totals.read += 1;
      if (issues.length > 0) totals.refused += 1;
      for (const { path, code } of issues) log(`${tenantId} ${path} ${code}`);
    } catch (error) {
      totals.unread += 1;
      // The kind of the error only: its message may hold what is stored.
      log(`${tenantId} cannot be read: ${error?.name ?? 'Error'} ${error?.code ?? ''}`.trim());
    }
  }
  log(`${totals.read} tenant(s) read, ${totals.refused} refused`);
  if (totals.read < least) log(`fewer than the ${least} asked for`);
  return totals.refused === 0 && totals.unread === 0 && totals.read >= least ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let code = 1;
  try {
    code = await runCheck(parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`typed-check: ${error?.message ?? error}`);
    if (error instanceof UsageError) {
      console.error(USAGE);
      code = 2;
    }
  }
  // The connection pools of the tenant handles stay open; the command ends here.
  process.exit(code);
}
