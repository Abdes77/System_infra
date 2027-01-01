// The database of KWS5 (./kws5.mjs) and KWS7 (./kws7.mjs), full of websites (./load-seed.ts), with the
// folder of their pictures beside it. Made for a run and dropped after it. With `--keep` it stays,
// and the next run takes it when the same files made it; a run without `--keep` drops it at its end.
// A trial has one of its own, so it takes nothing away from a measurement.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dropDatabase, psqlAsync } from '../../db/lib.mjs';
import { DATABASES } from './load-plan.mjs';
import { runOn } from './load-processes.mjs';
import { envOf, ownDatabase } from './server-base.mjs';

const WHOLE = 'erp_kws5_kpi';
const TRIAL = 'erp_kws5_trial';
export const databaseOf = ({ small }) => (small ? TRIAL : WHOLE);

/** The tenant databases beside `main`, by id: a database knows its own id and refuses another. */
const othersOf = (name) =>
  DATABASES.filter((id) => id !== 'main').map((id) => ({ id, name: `${name}_${id}` }));

/** `url` with the database `name` in place of its own. */
export function addressOf(url, name) {
  const address = new URL(url);
  address.pathname = `/${name}`;
  return address.href;
}

/** What a database was made with: another size, seed, document or schema makes another one. */
function markOf(root, sites) {
  const hash = createHash('sha256').update(String(sites));
  for (const file of ['load-seed.ts', 'load-plan.mjs', 'kws7-records.mjs']) {
    hash.update(readFileSync(join(root, 'tools/kpi/sites', file)));
  }
  for (const folder of [
    'packages/db/migrations/platform',
    'packages/db/migrations/tenant',
    'packages/site/src/examples',
  ]) {
    for (const file of readdirSync(join(root, folder)).sort()) {
      hash.update(file).update(readFileSync(join(root, folder, file)));
    }
  }
  return hash.digest('hex');
}

/** The note of what the last run left here, or null: there is none, or it was made another way. */
async function keptOne(name, at, mark) {
  if (!existsSync(at.note)) return null;
  const note = JSON.parse(readFileSync(at.note, 'utf8'));
  if (note.mark !== mark) return null;
  const there = await psqlAsync(`select 1 from pg_database where datname = '${name}'`);
  return there.trim() === '1' ? note : null;
}

/**
 * Gives `{ name, others, env, pictures, made, kept }`: `others` the tenant databases beside it,
 * `{ id, name }`, `env` for whatever works on the database, without the addresses of the others,
 * `pictures` the address of a picture by the known host that has it, `kept` whether it was there.
 * `more(env)` puts something of a measure's own into it, once, and `added` is what it gave.
 */
export async function siteDatabase(defer, { root, args, more = null }) {
  const name = databaseOf(args);
  const folder = join(root, '.tmp', name);
  const at = { files: join(folder, 'files'), note: join(folder, 'made.json') };
  const others = othersOf(name);
  const env = envOf(root, name, { FILES_DIR: at.files, FILES_S3_BUCKET: '' });
  const mark = markOf(root, args.sites);
  let note = await keptOne(name, at, mark);
  const kept = note !== null;
  let whole = kept;
  // Half a database is of no use to anybody, and one that is not to be kept goes with the run.
  defer(async () => {
    if (args.keep && whole) return;
    for (const one of [...others.map((other) => other.name), name]) await dropDatabase(one);
    rmSync(folder, { recursive: true, force: true });
  });
  if (!kept) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(at.files, { recursive: true });
    // Its own clean-up would drop a database that is to stay; the one above does it.
    await ownDatabase(() => {}, root, name);
    const seedEnv = { ...env };
    for (const other of others) {
      await dropDatabase(other.name);
      await psqlAsync(`create database ${other.name} template ${name} owner erp_migrator`);
      await psqlAsync(
        `update hosting.settings set value = '${other.id}' where key = 'database_id'`,
        { db: other.name },
      );
      const url = addressOf(env.MIGRATOR_TENANT_DATABASE_URL, other.name);
      seedEnv[`MIGRATOR_TENANT_DATABASE_URL_${other.id.toUpperCase()}`] = url;
    }
    const asked = JSON.stringify({ sites: args.sites, files: at.files });
    const output = await runOn(defer, {
      root,
      env: seedEnv,
      args: ['tools/kpi/sites/load-seed.ts', asked],
    });
    note = { mark, made: JSON.parse(output.at(-1) ?? 'null'), added: null };
  }
  if (more !== null && note.added === null) {
    whole = false;
    note.added = await more(env);
  }
  // What was just written is on the disk before anything is timed.
  await psqlAsync('checkpoint');
  writeFileSync(at.note, JSON.stringify(note));
  whole = true;
  const { pictures, ...made } = note.made;
  return { name, others, env, pictures, made, added: note.added, kept };
}
