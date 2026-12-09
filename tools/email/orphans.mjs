// pnpm email:orphans [--remove]: the sending domains the email provider holds that no row of
// `platform.email_domains` holds (design part 9, 4.4 and section 8: deleted tenants and failed
// adds leave domains at the provider, and the provider charges for each). Prints one domain per
// line and the count; `--remove` removes each one through `removeDomain` and says so. The rows
// are read as erp_admin; nothing is written to the database. Exit code 1 when a removal failed.
//
// Three things keep `--remove` from taking a domain that is in use:
//   - The platform's own sending domains live at the same provider account and never have a row
//     (a workspace may not add them): the domains of APP_DOMAIN, FALLBACK_EMAIL_DOMAIN and the
//     address of EMAIL_FROM are never orphans. They are printed as `kept <domain> ...`. With a
//     live provider `--remove` is refused while EMAIL_FROM is unset, because the tool then cannot
//     tell which domain platform mail (sign-in codes, billing) goes from.
//   - The provider is listed before the rows are read. A workspace's domain gets its row before
//     it is registered at the provider (`addEmailDomain`), so every listed domain that is in use
//     has its row by the time the rows are read.
//   - With a live provider the database is the one the process environment names, never the
//     local `dev` database: against a database without the rows every domain looks orphaned.
import { fileURLToPath } from 'node:url';
import { commandEnv, loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { emailProvider } from '../../packages/server/src/adapters/email-provider.ts';

const hostOf = (value) =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');

/**
 * The platform's own domain names, in lower case: APP_DOMAIN without port and
 * FALLBACK_EMAIL_DOMAIN (the names `reservedEmailDomains` of the server refuses to workspaces),
 * and the domain of the address of EMAIL_FROM, which platform mail goes from.
 */
export function platformDomains(env = process.env) {
  const from = String(env.EMAIL_FROM ?? '').trim();
  const address = (from.match(/<([^<>\s]+)>\s*$/)?.[1] ?? from).trim();
  const at = address.lastIndexOf('@');
  const names = [
    hostOf(
      String(env.APP_DOMAIN ?? '')
        .trim()
        .replace(/:\d+$/, ''),
    ),
    hostOf(env.FALLBACK_EMAIL_DOMAIN),
    hostOf(at >= 0 ? address.slice(at + 1) : ''),
  ];
  return [...new Set(names.filter((n) => n !== ''))];
}

/** True when `domain` is one of `names`, lies under one, or holds one (`example.com` for `mail.example.com`). */
export function isPlatformDomain(domain, names) {
  const d = hostOf(domain);
  return names.some((p) => d === p || d.endsWith(`.${p}`) || p.endsWith(`.${d}`));
}

/**
 * The platform database URL of erp_admin. Without a live provider it is the one every command
 * uses (the process environment, else the local `dev` target); with a live provider only the
 * process environment counts, and a missing URL is an error.
 */
export function adminPlatformUrl(provider, env = process.env) {
  return loadDbEnv('admin', provider.name === 'fake' ? commandEnv(undefined, env) : env)
    .platformUrl;
}

/**
 * `orphans`: the domains the provider holds and no row holds, in the provider's order, each
 * once, without the platform's own; `kept`: the platform's own domains among the unheld ones.
 */
export async function findOrphans({ provider, sql, env = process.env }) {
  // The provider first, then the rows (see the head of this file).
  const listed = await provider.listDomains();
  const held = new Set(
    (await sql.unsafe('select domain from platform.email_domains')).map((r) =>
      String(r.domain).toLowerCase(),
    ),
  );
  const own = platformDomains(env);
  const seen = new Set();
  const orphans = [];
  const kept = [];
  for (const d of listed) {
    const key = d.domain.toLowerCase();
    if (held.has(key) || seen.has(key)) continue;
    seen.add(key);
    (isPlatformDomain(key, own) ? kept : orphans).push(d);
  }
  return { orphans, kept };
}

/**
 * Runs the tool. `provider` defaults to `emailProvider()`, `argv` is the list of arguments after
 * the script, `log` receives each line, `sql` (a postgres.js client) defaults to a connection
 * as erp_admin that is closed afterwards, and `env` (default: the process environment) names the
 * database and the platform's own domains. Returns `{ orphans, removed, failed }`.
 */
export async function runOrphans({
  provider = emailProvider(),
  argv = [],
  log = console.log,
  sql,
  env = process.env,
} = {}) {
  const unknown = argv.filter((a) => a !== '--remove');
  if (unknown.length > 0) throw new Error(`email:orphans: unknown argument ${unknown[0]}`);
  const remove = argv.includes('--remove');
  if (remove && provider.name !== 'fake' && String(env.EMAIL_FROM ?? '').trim() === '') {
    throw new Error(
      "email:orphans: --remove needs EMAIL_FROM (and APP_DOMAIN, FALLBACK_EMAIL_DOMAIN) set as the server has them, so the platform's own sending domains are kept",
    );
  }
  const own = !sql;
  const db = sql ?? connect(adminPlatformUrl(provider, env));
  try {
    const { orphans, kept } = await findOrphans({ provider, sql: db, env });
    for (const o of orphans) log(o.domain);
    for (const k of kept) log(`kept ${k.domain} (the platform's own)`);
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
