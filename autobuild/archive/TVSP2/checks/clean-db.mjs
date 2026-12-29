// Track TVSP2, planner's helper (not a builder file; protected in every step): gives the local test
// database the clean state every KVSP1 reading of this track is taken on, the way TVSPS01 took its
// "verify (clean database)" reading and TVSPS06 rebuilt it: `erp_test` dropped as the local
// superuser (open connections ended), `pnpm db:setup`, `pnpm db:migrate --target test`. Local only:
// it refuses unless every URL of .env.test points at localhost. Prints
// `clean-db: erp_test rebuilt in <s> s; tenants <n>, <mb> MB`. Builders and gates run it before a
// measured `pnpm verify`; nothing else may be running against erp_test then.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const started = Date.now();
const env = parseEnv(readFileSync('.env.test', 'utf8'));
const urls = Object.entries(env).filter(([k, v]) => /_URL$/.test(k) && /^postgres(ql)?:/.test(v));
const remote = urls.filter(([, v]) => !['localhost', '127.0.0.1'].includes(new URL(v).hostname));
if (urls.length === 0 || remote.length > 0) {
  console.error(`clean-db: refused, .env.test has non-local URLs: ${remote.map(([k]) => k).join(', ') || 'none found'}`);
  process.exit(1);
}
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(`clean-db: ${cmd} ${args.join(' ')} failed:\n${r.stdout}${r.stderr}`);
    process.exit(1);
  }
  return r.stdout;
};
const sql = (q, db = 'postgres') => run('runuser', ['-u', 'postgres', '--', 'psql', '-qAtX', '-d', db, '-c', q]).trim();

spawnSync('pg_ctlcluster', ['16', 'main', 'start'], { stdio: 'ignore' });
sql('drop database if exists erp_test with (force)');
run('pnpm', ['db:setup']);
run('pnpm', ['db:migrate', '--target', 'test']);
const tenants = sql('select count(*) from platform.tenants', 'erp_test');
const mb = (Number(sql("select pg_database_size('erp_test')")) / 1048576).toFixed(1);
console.log(`clean-db: erp_test rebuilt in ${((Date.now() - started) / 1000).toFixed(1)} s; tenants ${tenants}, ${mb} MB`);
