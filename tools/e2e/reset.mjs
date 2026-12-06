// The start of every browser-test run (Playwright's globalSetup): free the ports of the stack,
// rebuild database `erp_e2e` (dropped and created as the local superuser, owner erp_migrator, the
// way `pnpm db:setup` connects), migrate and seed it and empty the fake inbox.
//
// Playwright starts the web server before it runs a globalSetup, and refuses to start it while
// its port is taken, so playwright.config.ts runs this file itself, once, as it loads the
// configuration, and sets E2E_RESET_DONE; the globalSetup call that follows then does nothing.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { psql } from '../db/lib.mjs';
import { envFile, freePorts, PORTS, root } from '../dev/lib.mjs';

const DATABASE = 'erp_e2e';

function run(command, args, env) {
  const r = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`"${command} ${args.join(' ')}" failed`);
}

export async function reset() {
  const env = { ...process.env, ...envFile('e2e') };
  await freePorts(Object.values(PORTS));
  run(process.execPath, [join(root, 'tools/db/ensure.mjs')], env);
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  run('pnpm', ['db:migrate', '--target', 'e2e'], env);
  run('pnpm', ['seed', '--target', 'e2e'], env);
  const inbox = env.FAKE_INBOX_DIR ?? '.tmp/inbox-e2e';
  const dir = isAbsolute(inbox) ? inbox : join(root, inbox);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

/** Playwright's globalSetup. */
export default async function globalSetup() {
  if (process.env.E2E_RESET_DONE === '1') return;
  await reset();
  process.env.E2E_RESET_DONE = '1';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  reset().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
