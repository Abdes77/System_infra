// pnpm dev:stack --regions [--no-seed]: the client API of two regions on this machine, as in
// production (docs/design/part-31.md 4.4, Q31.48). Every request goes to the router by region:
//   router 3200, the Stripe stand-in 12111, the EU client API 3100 and the North American one 3110
//   over the databases of the local target `regions` (tools/db/regions-target.mjs). The North
//   American process has no tenant database URL: it reaches its own by the sealed credential.
// The platform is on app.localhost:3200, the workspaces on <name>.ws.localhost:3200, API only: no
// web app, admin API, worker or portal. Without --no-seed it first migrates and registers the
// databases and seeds the platform data, the plan and the CRM template.
//
// A process gets the settings named here and nothing else of the calling shell, so no email, Stripe
// or AI key and no other database reaches it. Sign-in codes arrive in REGIONS_INBOX_DIR.
// `startRegionsStack` is the same stack for a test, on ports of its own.
import { join } from 'node:path';
import { scrubUrlText } from '../../packages/db/src/url-scrub.ts';
import { ensureRegionsTarget, regionsTargetEnv } from '../db/regions-target.mjs';
import { LOCAL_TENANT_SECRETS_KEYS, listeners, PORTS, root, splitOpsUrls } from './lib.mjs';
import { processGroup } from './processes.mjs';

/** The fake inbox and the folder of the connector calls, relative to the repository root. */
export const REGIONS_INBOX_DIR = '.tmp/inbox-regions';
const EGRESS_DIR = '.tmp/egress-regions';

/**
 * The secrets both API processes share. Public and local only, and never read from the shell: what
 * one run seals or signs in the databases of the target, the next must be able to open.
 */
export const LOCAL_REGIONS_SECRETS = {
  AUTH_SECRET: 'local-only-auth-secret-for-regions-0123456789abcdef',
  TENANT_SECRETS_KEYS: LOCAL_TENANT_SECRETS_KEYS,
  CRON_SECRET: 'local-only-cron-secret-for-regions-0123456789abcdef',
};

/** The names a process takes from the shell: where programs and temporary files are. */
const FROM_SHELL = ['PATH', 'HOME', 'TMPDIR', 'LANG'];

/** The ports of the stack, by their names in `PORTS`. */
const STACK_PORTS = ['regionRouter', 'stripeMock', 'clientApi', 'clientApiNa'];

/** `vars` without the names that are there only to say that they must not be set. */
const given = (vars) =>
  Object.fromEntries(Object.entries(vars).filter(([, value]) => value !== undefined));

/** The whole environment of each process: `{ stripe, eu, na, router, seed }`. */
export function regionsStackEnv(ports = PORTS) {
  const shell = given(Object.fromEntries(FROM_SHELL.map((name) => [name, process.env[name]])));
  const domains = {
    APP_ENV: 'development',
    APP_DOMAIN: `localhost:${ports.regionRouter}`,
    TENANT_DOMAIN: `ws.localhost:${ports.regionRouter}`,
  };
  const api = (region, port) => ({
    ...shell,
    ...domains,
    // Client processes: without the addresses of erp_ops, which only the staff side holds.
    ...splitOpsUrls(given(regionsTargetEnv(region))).shared,
    ...LOCAL_REGIONS_SECRETS,
    PORT: String(port),
    FAKE_INBOX_DIR: REGIONS_INBOX_DIR,
    FAKE_EGRESS_DIR: EGRESS_DIR,
    STRIPE_MOCK_URL: `http://127.0.0.1:${ports.stripeMock}`,
    TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
  });
  const eu = given(regionsTargetEnv('eu'));
  /** The EU's connections of one role. */
  const of = (role) =>
    Object.fromEntries(Object.entries(eu).filter(([name]) => name.startsWith(`${role}_`)));
  return {
    stripe: shell,
    eu: api('eu', ports.clientApi),
    na: api('na', ports.clientApiNa),
    // It only asks the platform database which tenant a hostname names. The plain names, as on a
    // host: with the client's prefixed ones alone packages/db takes the target `dev` instead.
    router: {
      ...shell,
      ...domains,
      PLATFORM_DATABASE_URL: eu.CLIENT_PLATFORM_DATABASE_URL,
      TENANT_DATABASE_URL: eu.CLIENT_TENANT_DATABASE_URL,
    },
    seed: { ...shell, ...domains, ...of('MIGRATOR'), ...of('ADMIN') },
  };
}

/** Starts the processes in `group`, each after what it needs answers; returns their addresses. */
async function launch(group, { ports, seed, log }) {
  const busy = STACK_PORTS.map((name) => ports[name]).filter((port) => listeners(port).length > 0);
  if (busy.length > 0) throw new Error(`port ${busy.join(', ')} is in use`);
  const env = regionsStackEnv(ports);
  // The process itself, not a `tsx` wrapper, gets the signals.
  const node = (file, ...args) => [process.execPath, ['--import', 'tsx', file, ...args]];
  if (seed) {
    await ensureRegionsTarget({ log });
    for (const file of ['tools/seed/platform.mjs', 'tools/seed/templates.mjs'])
      await group.run(file, ...node(file), env.seed);
  }
  const url = (name) => `http://127.0.0.1:${ports[name]}`;
  const stripe = [
    '--port',
    String(ports.stripeMock),
    // To the platform's address, as Stripe reaches it: through the router.
    '--webhook-url',
    `${url('regionRouter')}/api/auth/stripe/webhook`,
    '--webhook-host',
    `app.localhost:${ports.regionRouter}`,
  ];
  const router = [
    '--port',
    String(ports.regionRouter),
    '--upstream',
    `eu=${url('clientApi')}`,
    '--upstream',
    `na=${url('clientApiNa')}`,
  ];
  group.start('stripe mock', ...node('tools/stripe-mock/server.mjs', ...stripe), env.stripe);
  group.start('client API eu', ...node('apps/client/server/index.ts'), env.eu);
  group.start('client API na', ...node('apps/client/server/index.ts'), env.na);
  await Promise.all([
    group.ready(ports.stripeMock, '/health'),
    group.ready(ports.clientApi, '/api/health'),
    group.ready(ports.clientApiNa, '/api/health'),
  ]);
  group.start('router', ...node('tools/dev/region-router.mjs', ...router), env.router);
  await group.ready(ports.regionRouter, '/api/health');
  const urls = {
    router: url('regionRouter'),
    app: `http://app.localhost:${ports.regionRouter}`,
    eu: url('clientApi'),
    na: url('clientApiNa'),
    stripe: url('stripeMock'),
  };
  log(
    `dev:stack ready (regions): ${urls.app}  workspaces http://<name>.ws.localhost:${ports.regionRouter}  eu ${urls.eu}  na ${urls.na}`,
  );
  return urls;
}

/** The group of the stack: every line of a process goes to `log` with the name of the process. */
const regionsGroup = (log, ended) =>
  processGroup({ ended, log, line: (name, text) => log(`${name}: ${text}`) });

/**
 * Starts the stack and resolves once the router answers. `ports` replaces some or all of the fixed
 * ones (`PORTS`), `log` gets every line, those of the processes too. A start that fails stops what
 * it started; `stop()` resolves when no process is left.
 */
export async function startRegionsStack({ ports = {}, log = console.log } = {}) {
  const group = regionsGroup(log);
  try {
    const urls = await launch(group, { ports: { ...PORTS, ...ports }, seed: true, log });
    return { urls, stop: group.stop };
  } catch (error) {
    await group.stop();
    throw error;
  }
}

/**
 * The command: runs the stack until a signal (exit code 0), or until it cannot start or one of its
 * processes ends (1); resolves to the exit code once every process has stopped.
 */
export function runRegionsStack({ seed }) {
  return new Promise((done) => {
    const group = regionsGroup(console.log, () => finish(1));
    const finish = (code) => group.stop().then(() => done(code));
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => finish(0));
    launch(group, { ports: PORTS, seed, log: console.log }).catch((error) => {
      const text = error instanceof Error ? error.message : String(error);
      console.error(`dev:stack: ${scrubUrlText(text, []).split('\n')[0]}`);
      finish(1);
    });
  });
}
