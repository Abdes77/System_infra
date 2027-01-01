// The start of every browser-test run (Playwright's globalSetup): free the ports of the stack,
// rebuild database `erp_e2e` (dropped and created as the local superuser, owner erp_migrator, the
// way `pnpm db:setup` connects), migrate and seed it and empty the fake inbox.
//
// Between the migration and the seed the flag `logs` of `lifecycle.settings` is set to `legacy`
// (a fresh database starts on `v2`, migration 1120): `e2e/support.spec.ts` reads the audit row of
// the support edit from the old table, so the browser suite runs on a database from before the
// switch, as one is until `pnpm db:online` runs `1150_logs_switch` (T11AS10, docs/DECISIONS.md).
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

/**
 * Features a workspace has before the servers start, so no test waits the 30 s a changed feature
 * takes: `gallery` the page Voice with its switch (e2e/a11y/voice.spec.ts)
 * and the import of files (e2e/pictures/timpsc.shots.ts), `globex` screens and
 * sharing them (e2e/a11y/shared-screens.spec.ts) and own pages (e2e/a11y/own-page.spec.ts), `flows`
 * the workflows with their connections (e2e/workflows.spec.ts, e2e/a11y/workflows.spec.ts). Merged into what the seed gave it; no seed, no
 * plan and no other workspace has them from here.
 */
function workspaceFeatures(workspace, features) {
  const rows = psql(
    `insert into platform.tenant_overrides (tenant_id, features)
     select distinct tenant_id, '${JSON.stringify(Object.fromEntries(features.map((f) => [f, true])))}'::jsonb
       from platform.tenant_domains where hostname like '${workspace}.%'
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || excluded.features
     returning tenant_id`,
    { db: DATABASE },
  );
  if (rows.split('\n').filter(Boolean).length !== 1) {
    throw new Error(`${DATABASE} has not exactly one workspace ${workspace}`);
  }
}

export async function reset() {
  const env = { ...process.env, ...envFile('e2e') };
  await freePorts(Object.values(PORTS));
  run(process.execPath, [join(root, 'tools/db/ensure.mjs')], env);
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  run('pnpm', ['db:migrate', '--target', 'e2e'], env);
  psql(`update lifecycle.settings set value = 'legacy', updated_at = now() where key = 'logs'`, {
    db: DATABASE,
  });
  const flag = psql(`select value from lifecycle.settings where key = 'logs'`, { db: DATABASE });
  if (flag !== 'legacy') throw new Error(`the logs flag of ${DATABASE} says "${flag}", not legacy`);
  run('pnpm', ['seed', '--target', 'e2e'], env);
  workspaceFeatures('gallery', ['assistant.voice', 'settings.module', 'intake.core']);
  workspaceFeatures('globex', ['assistant.screens', 'assistant.share', 'personal.pages']);
  workspaceFeatures('flows', [
    'workflows.core',
    'workflows.schedule',
    'workflows.incoming',
    'workflows.approvals',
    'workflows.connectors',
    'workflows.ai',
    'connectors.core',
    'connectors.http',
  ]);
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
