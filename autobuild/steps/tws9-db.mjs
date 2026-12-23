// node autobuild/steps/tws9-db.mjs: brings every local database into step with migrations 4530 to
// 4533 of track TWS9 after their files changed, then runs the migrator. Safe to run at any time and
// any number of times: a database whose recorded checksums equal the files is left alone. Until the
// track is merged into `main` the four files are rewritten in place (autobuild/PLAN_REVIEW.md,
// "Replan of 23 December 2026"); the migrator refuses a changed file (`MigrationChangedError`), so
// what the old one made is dropped here first, with the rows in it. No other table is touched.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { literal, psql, root } from '../../tools/db/lib.mjs';

const DROP = {
  platform: `
    drop table if exists platform.payment_accounts, platform.payment_account_owners;
    do $$ declare f regprocedure; begin
      for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where (n.nspname = 'platform_api' and p.proname like 'payment\\_account\\_%')
                   or (n.nspname = 'platform' and p.proname like 'payment\\_account%')
      loop execute 'drop function ' || f; end loop;
    end $$;`,
  tenant: `
    drop table if exists tenant.payment_refunds, tenant.payment_events, tenant.payment_tokens,
      tenant.payments;
    drop function if exists tenant_fn.payment_refunds_guard();
    drop function if exists tenant_fn.payments_guard();`,
};
/** The checksum the migrator records, by `<kind>/<name>`. */
const files = new Map();
for (const kind of Object.keys(DROP)) {
  const dir = join(root, 'packages', 'db', 'migrations', kind);
  for (const name of readdirSync(dir).filter((n) => /^453[0-3]_.*\.sql$/.test(n))) {
    const sum = createHash('sha256').update(readFileSync(join(dir, name), 'utf8')).digest('hex');
    files.set(`${kind}/${name}`, sum);
  }
}

const names = psql(`select datname from pg_database where datname like 'erp\\_%'
  and datname not like 'erp\\_tpl\\_%' and datallowconn`);
for (const db of names.split('\n').filter(Boolean)) {
  if (psql(`select to_regclass('meta.schema_migrations') is not null`, { db }) !== 't') continue;
  const rows = psql(
    `select kind || '/' || name || ' ' || checksum from meta.schema_migrations
      where name ~ '^453[0-3]_'`,
    { db },
  );
  const old = rows.split('\n').filter(Boolean).map((row) => row.split(' '));
  for (const kind of Object.keys(DROP)) {
    const mine = old.filter(([key]) => key.startsWith(`${kind}/`));
    if (mine.every(([key, sum]) => files.get(key) === sum)) continue;
    psql(
      `begin; ${DROP[kind]}
       delete from meta.schema_migrations where kind = ${literal(kind)} and name ~ '^453[0-3]_';
       commit;`,
      { db },
    );
    console.log(`tws9-db: ${db}: the ${kind} part of 4530 to 4533 was dropped`);
  }
}

// Databases of their own, so at the same time.
const migrate = (target) =>
  new Promise((resolve) => {
    const child = spawn('pnpm', ['db:migrate', '--target', target], { cwd: root });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (data) => {
        out += data;
      });
    }
    child.on('close', (code) => resolve({ target, code, out }));
  });
const done = await Promise.all(['dev', 'test', 'split'].map(migrate));
for (const { target, code, out } of done) {
  if (code !== 0) console.error(`tws9-db: db:migrate --target ${target} exit ${code}\n${out}`);
}
const failed = done.some(({ code }) => code !== 0);
if (!failed) console.log('tws9-db: dev, test and split are in step with the files');
process.exit(failed ? 1 : 0);
