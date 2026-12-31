// Makes sure PostgreSQL answers, is set up as a throw-away server and has the local roles and
// databases.
import { spawnSync } from 'node:child_process';
import { answers, hasCommand, missing, root } from './lib.mjs';
import { applySettings } from './throwaway.mjs';

const notRunning = 'PostgreSQL is not running. Start it with: pg_ctlcluster 16 main start';

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

if (!answers()) {
  if (hasCommand('pg_ctlcluster')) {
    spawnSync('pg_ctlcluster', ['16', 'main', 'start'], { stdio: 'inherit' });
    for (let i = 0; i < 60 && !answers(); i++) sleep(500);
  }
  if (!answers()) {
    console.error(notRunning);
    process.exit(1);
  }
}

let absent;
try {
  const said = applySettings();
  if (said !== null) console.log(`db: ${said}`);
  absent = missing();
} catch (e) {
  console.error(`Cannot inspect PostgreSQL as its superuser: ${e.message}`);
  process.exit(1);
}
if (absent.length > 0) {
  console.log(`db: missing ${absent.join(', ')}; running pnpm db:setup`);
  const r = spawnSync('pnpm', ['db:setup'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log('db ok');
