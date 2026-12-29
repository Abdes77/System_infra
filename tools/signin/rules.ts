// pnpm signin:rules [--methods <list>|none] [--target <t>]: the saved sign-in rules staff should know
// of, by workspace. It only reads, as the admin role, database by database; the names come from the
// platform database in a statement of their own.
//
// `--methods`: what `SIGNIN_METHODS` holds, or will hold, in the deployment asked about (default: the
// variable here). Google and Microsoft count as set up when they are named.
//
// One line per workspace with something to say:
//   methods            its rule accepts only methods this deployment has not: nobody can sign in
//   second-factor      its rule requires a second factor and no authenticator is deployed
//   no-method          its rule names no method at all
//   policy-without-key, network-without-key, sso-without-key
//                      a saved policy, network list or rule that relies on company sign-on holds
//                      although the plan does not include the key: from the release of J-3 on it does
// and a last line with the counts. Exits 1 when a workspace has one of the first three (its people are,
// or will be, kept out: do not release with these methods before that is settled) or could not be
// read, else 0: the `*-without-key` findings alone keep nobody out. The staff alert
// `signin_rule_unmet` counts the first three (docs/RUNBOOK.md).
import { fileURLToPath } from 'node:url';
import { type Env, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { codeSuffix, registryEnv } from '../../packages/db/src/migrate-targets.ts';
import { platformApi } from '../../packages/db/src/platform-api.ts';
import { listDatabases } from '../../packages/db/src/registry.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import { deployedMethods } from '../../packages/server/src/auth/signin-methods.ts';
import {
  FEATURE_SIGNIN_POLICY,
  readSigninPolicyRow,
  reliesOnSso,
} from '../../packages/server/src/auth/signin-policy.ts';
import { unmetRule } from '../../packages/server/src/auth/unmet-rules.ts';
import { FEATURE_SIGNIN_NETWORK } from '../../packages/server/src/network-policy.ts';
import { FEATURE_SSO } from '../../packages/server/src/sso/features.ts';

const USAGE = 'usage: pnpm signin:rules [--methods <list>|none] [--target <t>]';
const PAGE = 200;

export const FINDINGS = [
  'methods',
  'second-factor',
  'no-method',
  'policy-without-key',
  'network-without-key',
  'sso-without-key',
] as const;
export type Finding = (typeof FINDINGS)[number];

/** The findings that keep people out. */
const KEPT_OUT: readonly Finding[] = ['methods', 'second-factor', 'no-method'];

/** The deployed methods a command line asks about. */
export function methodsOf(argv: readonly string[], env: Env = process.env): string[] {
  const i = argv.indexOf('--methods');
  if (i < 0) return deployedMethods(env);
  const value = argv[i + 1];
  if (!value || value.startsWith('--')) throw new Error(`--methods needs a value\n${USAGE}`);
  const named = value === 'none' ? '' : value;
  const providers = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'].concat([
    'MICROSOFT_CLIENT_ID',
    'MICROSOFT_CLIENT_SECRET',
  ]);
  return deployedMethods({
    ...Object.fromEntries(providers.map((name) => [name, 'named'])),
    SIGNIN_METHODS: named,
  });
}

/** What there is to say of one workspace. */
export async function findingsOf(
  tenantId: string,
  deployed: readonly string[],
  env?: Env,
): Promise<Finding[]> {
  const db = tenantDbFor(tenantId, 'admin', env);
  const [row, saved, runtime] = await Promise.all([
    readSigninPolicyRow(db),
    db.read(async (tx) => {
      const [found] = await tx.query<{ network: boolean; active: boolean }>(
        `select exists (select 1 from tenant.network_policy where tenant_id = $1::uuid) as network,
                exists (select 1 from tenant.sso_connections
                         where tenant_id = $1::uuid and status = 'active') as active`,
        [tx.tenantId],
      );
      return found;
    }),
    platformApi('admin', env).tenant_runtime(tenantId),
  ]);
  const features = runtime?.features ?? [];
  const out: Finding[] = [];
  if (row) {
    if (row.methods.length === 0) out.push('no-method');
    else {
      const unmet = unmetRule(row, features, deployed, saved?.active === true);
      if (unmet) out.push(unmet);
    }
    if (!features.includes(FEATURE_SIGNIN_POLICY)) out.push('policy-without-key');
    if (reliesOnSso(row) && !features.includes(FEATURE_SSO)) out.push('sso-without-key');
  }
  if (saved?.network && !features.includes(FEATURE_SIGNIN_NETWORK)) out.push('network-without-key');
  return out;
}

/**
 * The active workspaces of every tenant database in use, page by page: the registry's own list, so a
 * database without a usable credential is not left out and its workspaces count as not read.
 */
async function* pages(env: Env): AsyncGenerator<string[]> {
  const listed = await listDatabases({ role: 'admin', env });
  for (const { id: databaseId, state } of listed) {
    if (state !== 'active' && state !== 'draining') continue;
    let after: string | null = null;
    for (;;) {
      const ids: string[] = await platformApi('admin', env).database_tenants(
        databaseId,
        after,
        PAGE,
      );
      if (ids.length > 0) yield ids;
      if (ids.length < PAGE) break;
      after = ids.at(-1) ?? null;
    }
  }
}

/** Runs the command over `tenants` (default: every active one); resolves to the exit code. */
export async function runRules(
  deployed: readonly string[],
  env: Env,
  log: (line: string) => void = (line) => console.log(line),
  tenants: AsyncIterable<string[]> | Iterable<string[]> = pages(env),
): Promise<number> {
  const counts = new Map<Finding, number>();
  let [seen, failed] = [0, 0];
  const platform = connect(loadDbEnv('admin', env).platformUrl);
  try {
    for await (const ids of tenants) {
      const names = new Map(
        (
          await platform.unsafe<{ id: string; subdomain: string }[]>(
            'select id::text as id, subdomain from platform.tenants where id = any($1::uuid[])',
            [ids],
          )
        ).map((t) => [t.id, t.subdomain]),
      );
      for (const id of ids) {
        seen += 1;
        const at = `${names.get(id) ?? '?'} (${id})`;
        try {
          const findings = await findingsOf(id, deployed, env);
          for (const f of findings) counts.set(f, (counts.get(f) ?? 0) + 1);
          if (findings.length > 0) log(`${at}: ${findings.join(', ')}`);
        } catch (error) {
          failed += 1;
          log(`${at}: could not be read${codeSuffix(error)}`);
        }
      }
    }
  } finally {
    await platform.end();
  }
  const said = FINDINGS.map((f) => `${f} ${counts.get(f) ?? 0}`).join(', ');
  log(
    `signin:rules (methods: ${deployed.join(', ') || 'none'}): ${seen} workspaces, ${said}, not read ${failed}`,
  );
  return failed > 0 || KEPT_OUT.some((f) => counts.has(f)) ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let code = 1;
  try {
    const argv = process.argv.slice(2);
    const deployed = methodsOf(argv);
    code = await runRules(deployed, registryEnv(targetFromArgs(argv)));
  } catch (error) {
    console.error(`signin:rules: ${(error as Error).message}`);
  }
  // The connection pools of the tenant handles stay open; the command ends here.
  process.exit(code);
}
