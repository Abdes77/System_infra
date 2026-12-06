// pnpm dev:stack [--target dev|e2e] [--no-seed]: the whole product on *.localhost.
//   client API 3100, client app 3000 (/api goes to the API), admin API 3101, admin app 3001.
// Without --no-seed it first migrates and seeds the database of the target (default erp_dev).
// Open http://acme.localhost:3000 (users admin@acme.test, sales@acme.test, ...; the sign-in code
// arrives in the fake inbox, .tmp/inbox). Stops every process on Ctrl-C.
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { dbEnv, envFile, PORTS, root, sleep } from './lib.mjs';

const argv = process.argv.slice(2);
const at = argv.indexOf('--target');
const target = at >= 0 ? argv[at + 1] : 'dev';
const seed = !argv.includes('--no-seed');

const env = {
  ...process.env,
  ...dbEnv(target),
  APP_DOMAIN: `localhost:${PORTS.clientApp}`,
  APP_ENV: 'development',
  RESEND_API_KEY: '', // the fake inbox, never a real mailbox
  STRIPE_SECRET_KEY: '', // mock payment
  ...envFile(target),
};

function step(args) {
  const r = spawnSync('pnpm', args, { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`dev:stack: "pnpm ${args.join(' ')}" failed`);
    process.exit(r.status ?? 1);
  }
}

if (seed) {
  step(['db:migrate', '--target', target]);
  step(['seed', '--target', target]);
}

const children = [];
function start(name, command, args, extra = {}) {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...env, ...extra },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  children.push(child);
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`dev:stack: ${name} stopped (${signal ?? code})`);
      stop(1);
    }
  });
  return child;
}

let stopping = false;
function stop(code = 0) {
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  setTimeout(() => {
    for (const c of children) if (c.exitCode === null) c.kill('SIGKILL');
    process.exit(code);
  }, 3000).unref();
  Promise.all(
    children.map((c) => new Promise((r) => (c.exitCode === null ? c.once('exit', r) : r()))),
  ).then(() => process.exit(code));
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0));

async function ready(port, path) {
  for (let i = 0; i < 240 && !stopping; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}${path}`);
      if (res.status < 500) return;
    } catch {
      // not listening yet
    }
    await sleep(500);
  }
  throw new Error(`nothing answered on port ${port}`);
}

const tsx = join(root, 'node_modules', '.bin', 'tsx');
try {
  // The client app comes last: whoever waits for port 3000 waits for the whole stack.
  start('admin API', tsx, ['--tsconfig', 'tools/dev/tsconfig.json', 'apps/admin/server/index.ts'], {
    PORT: String(PORTS.adminApi),
  });
  await ready(PORTS.adminApi, '/api/health');
  start(
    'client API',
    tsx,
    ['--tsconfig', 'tools/dev/tsconfig.json', 'apps/client/server/index.ts'],
    { PORT: String(PORTS.clientApi) },
  );
  await ready(PORTS.clientApi, '/api/health');
  start('admin app', 'node', [
    'tools/dev/vite-app.mjs',
    'admin',
    String(PORTS.adminApp),
    String(PORTS.adminApi),
  ]);
  await ready(PORTS.adminApp, '/');
  start('client app', 'node', [
    'tools/dev/vite-app.mjs',
    'client',
    String(PORTS.clientApp),
    String(PORTS.clientApi),
  ]);
  await ready(PORTS.clientApp, '/api/health');
  console.log(
    `dev:stack ready (${target}): http://acme.localhost:${PORTS.clientApp}  admin http://localhost:${PORTS.adminApp}`,
  );
} catch (error) {
  console.error(`dev:stack: ${error instanceof Error ? error.message : error}`);
  stop(1);
}
