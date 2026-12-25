// Helpers of the migration tests: a temporary migrations folder and scratch schemas, so a test
// never touches the bookkeeping tables of the real `meta` schema.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { localDbEnv } from '../../src/env.ts';

export const url = localDbEnv('test').MIGRATOR_PLATFORM_DATABASE_URL ?? '';

export function scratch(): {
  dir: string;
  meta: string;
  schema: string;
  write(kind: 'platform' | 'tenant', name: string, sql: string): void;
  sql: postgres.Sql;
  cleanup(): Promise<void>;
} {
  const tag = randomBytes(4).toString('hex');
  const dir = mkdtempSync(join(tmpdir(), 'erp-migrate-'));
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const meta = `meta_t_${tag}`;
  const schema = `t_${tag}`;
  return {
    dir,
    meta,
    schema,
    sql,
    write(kind, name, body) {
      mkdirSync(join(dir, kind), { recursive: true });
      writeFileSync(join(dir, kind, name), body.replaceAll('$S', schema));
    },
    async cleanup() {
      rmSync(dir, { recursive: true, force: true });
      await sql.unsafe(`drop schema if exists ${meta} cascade`);
      await sql.unsafe(`drop schema if exists ${schema} cascade`);
      await sql.end({ timeout: 5 });
    },
  };
}

/** Locks a table in another session, exclusively or as a writer does, until `release()` is called. */
export async function holdTableLock(
  table: string,
  mode: 'access exclusive' | 'row exclusive' = 'access exclusive',
): Promise<{ release(): Promise<void> }> {
  const other = postgres(url, { max: 1, onnotice: () => {} });
  let free: () => void = () => {};
  const held = new Promise<void>((r) => {
    free = r;
  });
  let locked = () => {};
  const ready = new Promise<void>((r) => {
    locked = r;
  });
  const done = other.begin(async (tx) => {
    await tx.unsafe(`lock table ${table} in ${mode} mode`).simple();
    locked();
    await held;
  });
  await ready;
  let released = false;
  return {
    async release() {
      if (released) return;
      released = true;
      free();
      await done;
      await other.end({ timeout: 5 });
    },
  };
}

/** Ends the session that holds the advisory lock `name`, as a cut connection does. */
export async function cutHolder({ sql }: { sql: postgres.Sql }, name: string): Promise<void> {
  const ended = await sql.unsafe(
    `with k as (select hashtextextended($1, 0) as key)
     select pg_terminate_backend(l.pid, 5000) as ended from pg_locks l, k
      where l.locktype = 'advisory' and l.granted
        and l.database = (select oid from pg_database where datname = current_database())
        and l.classid::bigint = (k.key >> 32) & 4294967295
        and l.objid::bigint = k.key & 4294967295`,
    [name],
  );
  if (ended.length !== 1 || ended[0]?.ended !== true) throw new Error(`no holder of ${name} ended`);
}
