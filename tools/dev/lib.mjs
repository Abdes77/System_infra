// Shared by tools/dev and tools/e2e: the repository root, the environment of a target and the
// ports of the local stack.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * client app, admin app, portal app, client API, admin API, portal API, the websites (apps/site),
 * the Stripe stand-in (tools/stripe-mock), the PDF renderer stand-in (tools/print/renderer.mjs),
 * the identity provider stand-in (tools/idp-mock), the Neon stand-in (tools/neon-mock), the router by region
 * (tools/dev/region-router.mjs) and the North American client API behind it; the staff workspace's
 * app and API are started by tools/dev/workspace.mjs, not by the stack
 */
export const PORTS = {
  clientApp: 3000,
  adminApp: 3001,
  portalApp: 3002,
  clientApi: 3100,
  adminApi: 3101,
  portalApi: 3102,
  siteApp: 3103,
  stripeMock: 12111,
  pdfRenderer: 3120,
  idpMock: 12112,
  neonMock: 12113,
  workspaceApp: 5175,
  workspaceApi: 3005,
  regionRouter: 3200,
  clientApiNa: 3110,
};

/**
 * The staff instance's signing secret of a local stack and `pnpm seed` when ADMIN_AUTH_SECRET is
 * unset. Public and local only: a hosted environment sets its own (the admin entry refuses to
 * start without one).
 */
export const LOCAL_ADMIN_AUTH_SECRET = 'local-only-admin-auth-secret-for-dev-0123456789abcdef';

/**
 * The master key for the secrets of connections (TENANT_SECRETS_KEYS) of a local stack when it is
 * unset: `<kid>:<base64 of 32 bytes>`. Local only, not a secret. Who gets it: `secretsEnv`.
 */
export const LOCAL_TENANT_SECRETS_KEYS = 'k1:bG9jYWwtb25seS1ub3QtYS1zZWNyZXQtMDEyMzQ1Njc=';

/**
 * The options of `tools/dev/stack.mjs`: `{ regions, seed }` with `--regions`, which stands alone or
 * beside `--no-seed` (anything else throws), else `{ regions, seed, target, preview, portal }`:
 * `portal` is whether the portal app starts, for the target `dev` always and for `e2e` only with
 * `--portal`, so that no suite but `pnpm test:portal` waits for it.
 */
export function parseStackArgs(argv) {
  const seed = !argv.includes('--no-seed');
  if (argv.includes('--regions')) {
    const other = argv.filter((arg) => arg !== '--regions' && arg !== '--no-seed');
    if (other.length > 0) throw new Error('usage: node tools/dev/stack.mjs --regions [--no-seed]');
    return { regions: true, seed };
  }
  const at = argv.indexOf('--target');
  const target = at >= 0 ? argv[at + 1] : 'dev';
  return {
    regions: false,
    seed,
    target,
    preview: argv.includes('--client') && argv[argv.indexOf('--client') + 1] === 'preview',
    portal: target === 'dev' || argv.includes('--portal'),
  };
}

/**
 * TENANT_SECRETS_KEYS for the process or step `name` of the local stack, as hosted
 * (docs/RUNBOOK.md): the client API and the client worker, whose send job opens a channel's secret,
 * and the seed, which seals one, get the key of `env` or the local one; every other gets none, also
 * when the calling shell has one (the admin API refuses to start with a key,
 * docs/design/part-08.md 2.14).
 */
export function secretsEnv(name, env = process.env) {
  const opens = ['client API', 'worker', 'seed'].includes(name);
  return {
    TENANT_SECRETS_KEYS: opens ? env.TENANT_SECRETS_KEYS || LOCAL_TENANT_SECRETS_KEYS : '',
  };
}

/**
 * What the staff processes of a local stack get instead of a key the shell or `.env.<target>` holds
 * for the client side: the admin API refuses to start with either (`adminKeysProblem`).
 */
export const NO_CLIENT_KEYS = { TENANT_SECRETS_KEYS: '', ADS_MANAGER_PRIVATE_KEY: '' };

/**
 * `env` cut in two: `staff`, the addresses of erp_ops (`OPS_PLATFORM_DATABASE_URL`,
 * `OPS_TENANT_DATABASE_URL[_<ID>]`), and `shared`, everything else. On a host only the staff side
 * holds these addresses, so a local stack hands them to its staff processes alone.
 */
export function splitOpsUrls(env) {
  const isOps = ([name]) => /^OPS_(PLATFORM|TENANT)_DATABASE_URL(_[A-Z0-9_]+)?$/.test(name);
  const entries = Object.entries(env);
  return {
    staff: Object.fromEntries(entries.filter(isOps)),
    shared: Object.fromEntries(entries.filter((e) => !isOps(e))),
  };
}

/** The domain of the websites of a local stack; its names are `<name>.sites.localhost`. */
export const LOCAL_SITES_DOMAIN = `sites.localhost:${PORTS.siteApp}`;

/** What a local stack signs the tickets of public forms with when it is unset. Not a secret. */
export const LOCAL_SITES_SIGNING_KEY = 'local-only-sites-signing-key-0123456789abcdef';

/**
 * The header a local stack takes a visitor's country from, as if the hosting network had written it: a
 * test sends it, nobody else does, and without it the country is unknown and everybody is asked.
 */
export const LOCAL_COUNTRY_HEADER = 'x-test-country';

const siteSecrets = join(root, 'packages', 'server', 'src', 'sites', 'secrets.json');
/**
 * What apps/site gets of `env`: no secret that does not belong there, for its health answer is a 503
 * for each (packages/server/src/sites/health.ts) and a stack waits for a good one; of the database
 * addresses only the client's, under their plain names as on the hosted project. Without a plain
 * one and the migrator's a process takes the database of the target `dev` (`commandEnv` of @erp/db).
 * The address of a second tenant database goes too, and `tell` is told its name: the tenants there
 * have no website on a local stack. The country comes from `LOCAL_COUNTRY_HEADER`, whatever the shell
 * names: no hosting network stands before a local stack.
 */
export function siteEnv(env, tell = console.warn) {
  const { refused } = JSON.parse(readFileSync(siteSecrets, 'utf8'));
  const addresses = Object.keys(env).filter((name) => /_DATABASE_URL(_|$)/.test(name));
  const none = [...Object.values(refused).flat(), ...addresses];
  for (const name of addresses) {
    if (!/^(CLIENT_)?TENANT_DATABASE_URL_/.test(name) || !(env[name] ?? '').trim()) continue;
    tell(`dev:stack: the site app gets no ${name}: the tenants of that database have no website`);
  }
  return {
    ...Object.fromEntries(none.map((name) => [name, ''])),
    PLATFORM_DATABASE_URL: env.CLIENT_PLATFORM_DATABASE_URL,
    TENANT_DATABASE_URL: env.CLIENT_TENANT_DATABASE_URL,
    CLIENT_COUNTRY_HEADER: LOCAL_COUNTRY_HEADER,
  };
}

/** The variables of `.env.e2e` (the e2e target) or none (dev uses the local database defaults). */
export function envFile(target) {
  const file = join(root, `.env.${target}`);
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
}

/** The process ids that listen on a TCP port. */
export function listeners(port) {
  const r = spawnSync('lsof', ['-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
  return (r.stdout ?? '')
    .split('\n')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Ends whatever listens on the ports: a polite stop first, then a kill. */
export async function freePorts(ports) {
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    let any = false;
    for (const port of ports) {
      for (const pid of listeners(port)) {
        any = true;
        try {
          process.kill(pid, signal);
        } catch {
          // already gone
        }
      }
    }
    if (!any) return;
    for (let i = 0; i < 20; i++) {
      if (ports.every((p) => listeners(p).length === 0)) return;
      await sleep(250);
    }
  }
  const busy = ports.filter((p) => listeners(p).length > 0);
  if (busy.length > 0) throw new Error(`could not free port ${busy.join(', ')}`);
}

const PASSWORDS = {
  client: 'erp_client_local',
  admin: 'erp_admin_local',
  ops: 'erp_ops_local',
  migrator: 'erp_migrator_local',
};

/**
 * The connection URLs of the local database of a target (`dev` is erp_dev, `e2e` is erp_e2e), as
 * packages/db/src/env.ts `localDbEnv` makes them; plain Node cannot import that file.
 */
export function dbEnv(target) {
  const name = { dev: 'erp_dev', e2e: 'erp_e2e' }[target];
  if (!name) throw new Error(`unknown target "${target}"; use dev or e2e`);
  const out = {};
  for (const [role, password] of Object.entries(PASSWORDS)) {
    const prefix = role.toUpperCase();
    const url = `postgres://erp_${role}:${password}@localhost:5432/${name}`;
    out[`${prefix}_PLATFORM_DATABASE_URL`] = url;
    out[`${prefix}_TENANT_DATABASE_URL`] = url;
  }
  // The queue's role reaches the tenant database only (tenancy.md §1.8): no platform URL.
  out.DISPATCH_TENANT_DATABASE_URL = `postgres://erp_dispatch:erp_dispatch_local@localhost:5432/${name}`;
  return out;
}
