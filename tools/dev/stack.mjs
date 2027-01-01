// pnpm dev:stack [--target dev|e2e] [--no-seed] [--portal]: the whole product on *.localhost: the
//   platform on app.localhost, the workspaces on <name>.ws.localhost (TENANT_DOMAIN).
//   client API 3100, client app 3000 (/api goes to the API), admin API 3101, admin app 3001,
//   the portal API 3102 (apps/portal/server), the portal app 3002 on <name>.portal.localhost
//   (PORTAL_DOMAIN; target dev always, target e2e only with --portal, which `pnpm test:portal` gives),
//   the tenants' websites 3103 (apps/site/server, <name>.sites.localhost:3103, SITES_DOMAIN),
//   the Stripe stand-in 12111 (tools/stripe-mock: Checkout and portal pages, signed webhooks to
//   the client API as app.<domain>), the PDF renderer stand-in 3120 (tools/print/renderer.mjs:
//   Gotenberg's HTML route printed with the local Chromium; PDF_RENDERER_URL points every API at it),
//   the identity provider stand-in 12112 (tools/idp-mock: Google and Microsoft sign-in; target dev,
//   or when GOOGLE_OIDC_DISCOVERY_URL names it), and the two workers that run the jobs: `pnpm worker` (apps/worker/src/main.ts, client role)
//   and `pnpm worker:staff` (apps/admin/server/worker.ts, admin role), started as
//   `node --import tsx <file>` so a signal reaches the worker itself. The stack is ready only after the
//   first heartbeat of each (tools/dev/heartbeats.mjs).
// Without --no-seed it first migrates and seeds the database of the target (default erp_dev).
// With `--client preview` the client app is a production build (tools/build/preview-client.mjs).
// Open http://acme.ws.localhost:3000 (users admin@acme.test, sales@acme.test, ...; the sign-in code
// arrives in the fake inbox, .tmp/inbox). Stops every process on Ctrl-C: SIGTERM, then SIGKILL
// after 30 seconds, so a worker can finish its running jobs.
//
// pnpm dev:stack --regions [--no-seed]: the EU and the North American client API behind the local
// router by region instead, without apps, admin API, workers or portal (tools/dev/regions-stack.mjs).
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  dbEnv,
  envFile,
  LOCAL_ADMIN_AUTH_SECRET,
  LOCAL_SITES_DOMAIN,
  LOCAL_SITES_SIGNING_KEY,
  NO_CLIENT_KEYS,
  PORTS,
  parseStackArgs,
  root,
  secretsEnv,
  siteEnv,
  splitOpsUrls,
} from './lib.mjs';
import { processGroup } from './processes.mjs';

let options;
try {
  options = parseStackArgs(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
// `regions-stack.mjs` and `heartbeats.mjs` import TypeScript files of packages/db; the rest here is
// plain JavaScript.
const { register } = await import('tsx/esm/api');
register();
if (options.regions) {
  const { runRegionsStack } = await import('./regions-stack.mjs');
  process.exit(await runRegionsStack(options));
}
const { firstHeartbeats } = await import('./heartbeats.mjs');

// `preview` (`--client preview`): serve a production build of the client app (service worker
// included) instead of the development server; `pnpm test:pwa` runs on it.
const { target, seed, preview, portal } = options;

const env = {
  ...process.env,
  ...dbEnv(target),
  APP_DOMAIN: `localhost:${PORTS.clientApp}`,
  TENANT_DOMAIN: `ws.localhost:${PORTS.clientApp}`,
  // The member API and the portal API build invitation links from the same portal domain.
  PORTAL_DOMAIN: `portal.localhost:${PORTS.portalApp}`,
  // The client API and the worker claim addresses for websites and register the look at suspicious
  // ones, which is a stand-in here: it lets every website pass.
  SITES_DOMAIN: LOCAL_SITES_DOMAIN,
  SITES_RISK_CHECK: 'stand-in',
  APP_ENV: 'development',
  RESEND_API_KEY: '', // the fake inbox, never a real mailbox
  STRIPE_SECRET_KEY: '', // mock payment: tools/stripe-mock
  STRIPE_CONNECT_SECRET_KEY: '', // connected accounts: the same stand-in
  STRIPE_CONNECT_WEBHOOK_SECRET: '',
  AZURE_SPEECH_KEY: '', // the speech stand-in (adapters/speech-fixtures.ts), never the vendor
  AZURE_SPEECH_REGION: '',
  STRIPE_MOCK_URL: `http://127.0.0.1:${PORTS.stripeMock}`,
  // The admin API refuses to start without its own signing secret.
  ADMIN_AUTH_SECRET: process.env.ADMIN_AUTH_SECRET || LOCAL_ADMIN_AUTH_SECRET,
  // Connector calls of a local stack never leave the machine: the file fake of the egress gate
  // writes each call into this folder (relative to the repository root) and answers 200 {}.
  FAKE_EGRESS_DIR: process.env.FAKE_EGRESS_DIR || `.tmp/egress-${target}`,
  // The file scanner of a local stack is the stand-in, named on purpose: without a value no upload
  // is ever called clean (packages/server/src/adapters/scan.ts).
  FILES_SCAN: process.env.FILES_SCAN || 'eicar',
  // Google and Microsoft sign-in against the stand-in identity provider (tools/idp-mock) in the
  // target `dev` only; `e2e` stays dormant so its browser suite runs the release configuration
  // (docs/DECISIONS.md, T05). Any text serves as client id and secret. A method not yet built is
  // dropped with a warning by the client API.
  ...(target === 'dev'
    ? {
        GOOGLE_OIDC_DISCOVERY_URL: `http://127.0.0.1:${PORTS.idpMock}/google/.well-known/openid-configuration`,
        MICROSOFT_AUTHORITY: `http://127.0.0.1:${PORTS.idpMock}/microsoft`,
        GOOGLE_CLIENT_ID: 'idp-mock-google-client',
        GOOGLE_CLIENT_SECRET: 'idp-mock-google-secret',
        MICROSOFT_CLIENT_ID: 'idp-mock-microsoft-client',
        MICROSOFT_CLIENT_SECRET: 'idp-mock-microsoft-secret',
        SIGNIN_METHODS: 'password,passkey,totp,google,microsoft',
      }
    : {}),
  ...envFile(target),
  // The master key of the tenants' secrets reaches only those `secretsEnv` names (`step`, `start`);
  // a key in the calling shell is not handed to the other processes and steps.
  TENANT_SECRETS_KEYS: '',
  // Every process the stack starts (the APIs, and the job worker) renders through the stand-in.
  PDF_RENDERER_URL: `http://127.0.0.1:${PORTS.pdfRenderer}`,
};
// The CSV export reads through the reporting copy (design part 32, 2.14): its local stand-in is
// the client role's own tenant database under the application name `erp_reporting`, which
// `reportingState` accepts as a copy that is caught up (not in recovery, lag 0).
if (target === 'dev' || target === 'e2e') {
  const standIn = new URL(env.CLIENT_TENANT_DATABASE_URL);
  standIn.searchParams.set('application_name', 'erp_reporting');
  env.REPORTING_TENANT_DATABASE_URL = standIn.toString();
}

function step(args) {
  const r = spawnSync('pnpm', args, {
    cwd: root,
    env: { ...env, ...secretsEnv(args[0]) },
    stdio: 'inherit',
  });
  if (r.status !== 0) {
    console.error(`dev:stack: "pnpm ${args.join(' ')}" failed`);
    process.exit(r.status ?? 1);
  }
}

if (seed) {
  step(['db:migrate', '--target', target]);
  // A database made before the tenant domain gets its `<name>.ws.localhost` rows (step 0100).
  step(['db:online', '--target', target]);
  step(['seed', '--target', target]);
  // The demonstration portal, for a developer only: no suite's seed holds it (tools/seed/portal.mjs).
  if (target === 'dev') step(['seed:portal', '--target', target]);
}

// The addresses of erp_ops reach the admin API and the staff worker only (`opsUrls`). The staff side
// opens neither a box (design 2.14) nor a manager credential (Q41.410): the admin API refuses to
// start with a key of either (`NO_CLIENT_KEYS`).
const { staff: opsUrls, shared: sharedEnv } = splitOpsUrls(env);
// The browser script of the websites, which apps/site reads when it starts.
step(['build:site-script']);

const group = processGroup({ ended: () => stop(1) });
const start = (name, command, args, extra = {}) => {
  // Without the addresses of erp_ops: a staff process gets them by its `extra`.
  const env = sharedEnv;
  return group.start(name, command, args, { ...env, ...extra, ...secretsEnv(name) });
};
const { ready } = group;
/** Stops everything and ends with the code of the first call. */
const stop = (code = 0) => group.stop().then(() => process.exit(code));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0));

const tsx = join(root, 'node_modules', '.bin', 'tsx');
try {
  // The renderer stand-in first: it launches a browser, and every API renders through it.
  start('pdf renderer', 'node', ['tools/print/renderer.mjs', '--port', String(PORTS.pdfRenderer)]);
  await ready(PORTS.pdfRenderer, '/health');
  // The Stripe stand-in next: the client API points its Stripe client at it.
  start('stripe mock', 'node', [
    'tools/stripe-mock/server.mjs',
    '--port',
    String(PORTS.stripeMock),
    '--webhook-url',
    `http://127.0.0.1:${PORTS.clientApi}/api/auth/stripe/webhook`,
    '--webhook-host',
    `app.localhost:${PORTS.clientApp}`,
    '--connect-webhook-url',
    `http://127.0.0.1:${PORTS.clientApi}/api/hooks/payments`,
  ]);
  await ready(PORTS.stripeMock, '/health');
  // The identity provider stand-in (target dev, or named by GOOGLE_OIDC_DISCOVERY_URL): the client
  // API reads its addresses.
  const idpMock = `http://127.0.0.1:${PORTS.idpMock}/`;
  if (target === 'dev' || env.GOOGLE_OIDC_DISCOVERY_URL?.startsWith(idpMock)) {
    start('idp mock', 'node', ['tools/idp-mock/server.mjs', '--port', String(PORTS.idpMock)]);
    await ready(PORTS.idpMock, '/health');
  }
  // The client app comes last: whoever waits for port 3000 waits for the whole stack.
  start('admin API', tsx, ['--tsconfig', 'tools/dev/tsconfig.json', 'apps/admin/server/index.ts'], {
    PORT: String(PORTS.adminApi),
    ...NO_CLIENT_KEYS,
    ...opsUrls,
  });
  await ready(PORTS.adminApi, '/api/health');
  start(
    'client API',
    tsx,
    ['--tsconfig', 'tools/dev/tsconfig.json', 'apps/client/server/index.ts'],
    { PORT: String(PORTS.clientApi) },
  );
  // The portal API and the websites start beside the client API; all are waited for together.
  start(
    'portal API',
    tsx,
    ['--tsconfig', 'tools/dev/tsconfig.json', 'apps/portal/server/index.ts'],
    { PORT: String(PORTS.portalApi) },
  );
  start('site app', tsx, ['--tsconfig', 'tools/dev/tsconfig.json', 'apps/site/server/index.ts'], {
    PORT: String(PORTS.siteApp),
    SITES_SIGNING_KEY: process.env.SITES_SIGNING_KEY || LOCAL_SITES_SIGNING_KEY,
    ...siteEnv(env),
  });
  await Promise.all(
    [PORTS.clientApi, PORTS.portalApi, PORTS.siteApp].map((port) => ready(port, '/api/health')),
  );
  // The workers, after the APIs: the process itself, not a `tsx` wrapper, gets the signals.
  // `kind` is that of its heartbeats.
  const workers = [];
  const worker = (name, kind, file, extra = {}) => {
    workers.push({ name, kind, since: Date.now() });
    start(name, process.execPath, ['--import', 'tsx', file], {
      TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
      ...extra,
    });
  };
  worker('worker', 'worker', 'apps/worker/src/main.ts');
  worker('staff worker', 'staff', 'apps/admin/server/worker.ts', { ...NO_CLIENT_KEYS, ...opsUrls });
  start('admin app', 'node', [
    'tools/dev/vite-app.mjs',
    'admin',
    String(PORTS.adminApp),
    String(PORTS.adminApi),
  ]);
  if (portal) {
    start('portal app', 'node', [
      'tools/dev/vite-app.mjs',
      'portal',
      String(PORTS.portalApp),
      String(PORTS.portalApi),
    ]);
  }
  await Promise.all([
    ready(PORTS.adminApp, '/'),
    portal && ready(PORTS.portalApp, '/'),
    firstHeartbeats(env.DISPATCH_TENANT_DATABASE_URL, workers),
  ]);
  start(
    'client app',
    'node',
    preview
      ? [
          'tools/build/preview-client.mjs',
          '--port',
          String(PORTS.clientApp),
          '--api-port',
          String(PORTS.clientApi),
        ]
      : ['tools/dev/vite-app.mjs', 'client', String(PORTS.clientApp), String(PORTS.clientApi)],
  );
  await ready(PORTS.clientApp, '/api/health');
  const portals = portal ? `  portals http://<name>.${env.PORTAL_DOMAIN}` : '';
  console.log(
    `dev:stack ready (${target}): http://acme.ws.localhost:${PORTS.clientApp}  admin http://localhost:${PORTS.adminApp}${portals}`,
  );
  if (seed && target === 'dev') {
    console.log(
      `dev:stack: the demonstration portal http://nordic.${env.PORTAL_DOMAIN} (anna@alpha.test, bo@beta.test)`,
    );
  }
} catch (error) {
  console.error(`dev:stack: ${error instanceof Error ? error.message : error}`);
  stop(1);
}
