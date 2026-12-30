// Makes sure PostgreSQL answers, is set up as a throw-away server and has the local roles, their
// rights and the databases.
import { spawnSync } from 'node:child_process';
import { answers, hasCommand, missing, psql, root } from './lib.mjs';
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

// The rights of `erp_migrator` that `pnpm db:setup` grants and an older cluster lacks. Asked only
// when the role exists.
function missingRights() {
  const [set, stats] = psql(`select
    has_parameter_privilege('erp_migrator', 'session_replication_role', 'SET'),
    pg_has_role('erp_migrator', 'pg_read_all_stats', 'USAGE')`).split('|');
  return [
    ...(set === 't' ? [] : ['the right of erp_migrator to set session_replication_role']),
    ...(stats === 't' ? [] : ['erp_migrator in pg_read_all_stats']),
  ];
}

let absent;
try {
  const said = applySettings();
  if (said !== null) console.log(`db: ${said}`);
  absent = missing();
  if (absent.length === 0) absent = missingRights();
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
