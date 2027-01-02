// pnpm dev:workspace [--target dev|e2e]: the staff workspace app (apps/workspace) on
//   http://work.localhost:5175 with its API on 3005 (/api goes to the API). A tool of its own, not
//   part of `pnpm dev:stack`, so that no other suite pays for two more processes
//   (docs/DECISIONS.md, TUI19). It runs beside the stack: the database of the target has to be
//   migrated and seeded, and PDFs and payments use the stack's stand-ins.
// WORKSPACE_HOST names the address, WORKSPACE_TENANT_HOST the workspace it stands for (default:
// acme's own host). The API answers there only while that workspace has the feature `staff`; until
// then every path but /api/health is a 404.
// It says when app and API both answer, and stops both on Ctrl-C or SIGTERM: SIGTERM, then
// SIGKILL after 30 seconds, as the stack does.
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  dbEnv,
  envFile,
  LOCAL_SITES_DOMAIN,
  listeners,
  PORTS,
  root,
  secretsEnv,
  sleep,
} from './lib.mjs';

/**
 * The environment of the workspace API: what tools/dev/stack.mjs gives its client API, so that no
 * local run reaches a real service, and the two names. `workspace.test.ts` compares the two files.
 */
export function workspaceEnv(target, base = process.env) {
  const env = {
    ...base,
    ...dbEnv(target),
    APP_DOMAIN: `localhost:${PORTS.clientApp}`,
    TENANT_DOMAIN: `ws.localhost:${PORTS.clientApp}`,
    PORTAL_DOMAIN: `portal.localhost:${PORTS.portalApp}`,
    // Websites: their addresses, and the look at suspicious ones, which lets every one pass here.
    SITES_DOMAIN: LOCAL_SITES_DOMAIN,
    SITES_RISK_CHECK: 'stand-in',
    APP_ENV: 'development',
    RESEND_API_KEY: '', // the fake inbox, never a real mailbox
    STRIPE_SECRET_KEY: '', // mock payment: tools/stripe-mock
    STRIPE_CONNECT_SECRET_KEY: '',
    STRIPE_CONNECT_WEBHOOK_SECRET: '',
    AZURE_SPEECH_KEY: '', // the speech stand-in, never the vendor
    AZURE_SPEECH_REGION: '',
    STRIPE_MOCK_URL: `http://127.0.0.1:${PORTS.stripeMock}`,
    // Connector calls never leave the machine: the file fake of the egress gate answers them.
    FAKE_EGRESS_DIR: base.FAKE_EGRESS_DIR || `.tmp/egress-${target}`,
    FILES_SCAN: base.FILES_SCAN || 'eicar',
    // Google and Microsoft sign-in against the stand-in, in the target `dev` only, as in the stack.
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
    PDF_RENDERER_URL: `http://127.0.0.1:${PORTS.pdfRenderer}`,
    WORKSPACE_HOST: base.WORKSPACE_HOST || `work.localhost:${PORTS.workspaceApp}`,
    WORKSPACE_TENANT_HOST: base.WORKSPACE_TENANT_HOST || `acme.ws.localhost:${PORTS.clientApp}`,
    ...secretsEnv('client API', base),
  };
  // The CSV export reads through the stand-in of the reporting copy, as in the stack.
  const standIn = new URL(env.CLIENT_TENANT_DATABASE_URL);
  standIn.searchParams.set('application_name', 'erp_reporting');
  env.REPORTING_TENANT_DATABASE_URL = standIn.toString();
  return env;
}

/** How long a stopping child may take after SIGTERM, and how long the start may take. */
const STOP_GRACE_MS = 30_000;
const START_LIMIT_MS = 120_000;

/** The status and text of a GET on a local port, asked by the workspace's hostname. */
function get(port, host, path) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { host }, timeout: 5_000 });
    req.on('response', (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('no answer within 5 s')));
    req.on('error', reject);
    req.end();
  });
}

async function main() {
  const at = process.argv.indexOf('--target');
  const target = at >= 0 ? process.argv[at + 1] : 'dev';
  const env = workspaceEnv(target);
  const host = env.WORKSPACE_HOST;

  const children = [];
  let stopping = false;
  function stop(code) {
    if (stopping) return;
    stopping = true;
    const running = children.filter((c) => c.exitCode === null && c.signalCode === null);
    for (const c of running) c.kill('SIGTERM');
    setTimeout(() => {
      for (const c of running) if (c.exitCode === null) c.kill('SIGKILL');
      process.exit(code);
    }, STOP_GRACE_MS).unref();
    // Each of these only resolves, and the timer above ends the process in any case.
    void Promise.all(running.map((c) => new Promise((r) => c.once('exit', r)))).then(() =>
      process.exit(code),
    );
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0));
  // A SIGTERM to `pnpm dev:workspace` ends pnpm and its shell and never comes here: started by
  // pnpm, this process also stops when that shell is gone.
  const parent = process.ppid;
  if (process.env.npm_lifecycle_event === 'dev:workspace') {
    setInterval(() => {
      if (process.ppid !== parent) stop(0);
    }, 500).unref();
  }

  function start(name, args, extra = {}) {
    // Node itself, not a wrapper: the signals reach the process that listens.
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...env, ...extra },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    children.push(child);
    child.on('exit', (code, signal) => {
      if (stopping) return;
      console.error(`dev:workspace: ${name} stopped (${signal ?? code})`);
      stop(1);
    });
  }

  /** Waits until `path` answers 200 at the workspace's address. */
  async function ready(port, path) {
    let last = 'nothing answered';
    for (const end = Date.now() + START_LIMIT_MS; Date.now() < end && !stopping; await sleep(250)) {
      try {
        const res = await get(port, host, path);
        if (res.status === 200) return;
        last = `${res.status} ${res.body.slice(0, 200)}`;
      } catch (error) {
        last = error instanceof Error ? error.message : String(error);
      }
    }
    if (!stopping) throw new Error(`port ${port}, ${path}: ${last}`);
  }

  try {
    for (const port of [PORTS.workspaceApi, PORTS.workspaceApp]) {
      if (listeners(port).length > 0) throw new Error(`port ${port} is in use`);
    }
    start('workspace API', ['--import', 'tsx', 'apps/workspace/server/index.ts'], {
      PORT: String(PORTS.workspaceApi),
      TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
    });
    start('workspace app', [
      'tools/dev/vite-app.mjs',
      'workspace',
      String(PORTS.workspaceApp),
      String(PORTS.workspaceApi),
    ]);
    await Promise.all([ready(PORTS.workspaceApi, '/api/health'), ready(PORTS.workspaceApp, '/')]);
    // Once more through the app's port: the proxy between the two works.
    await ready(PORTS.workspaceApp, '/api/health');
    if (!stopping) {
      console.log(
        `dev:workspace ready (${target}): http://${host} for ${env.WORKSPACE_TENANT_HOST}`,
      );
    }
  } catch (error) {
    console.error(`dev:workspace: ${error instanceof Error ? error.message : error}`);
    stop(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
