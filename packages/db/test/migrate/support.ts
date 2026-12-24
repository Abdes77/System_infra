// Helpers of the migration tests: a temporary migrations folder and scratch schemas, so a test
// never touches the bookkeeping tables of the real `meta` schema.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { localDbEnv, type MigrateTarget } from '../../src/env.ts';

const urlOf = (target: MigrateTarget): string =>
  localDbEnv(target).MIGRATOR_PLATFORM_DATABASE_URL ?? '';

export const url = urlOf('test');

/**
 * A scratch folder and scratch schemas in the platform database of `target`: `test` as the
 * migration tests name it, or the target a test gives its own run (`split` under pnpm test:split).
 */
export function scratch(target: MigrateTarget = 'test'): {
  dir: string;
  meta: string;
  schema: string;
  write(kind: 'platform' | 'tenant', name: string, sql: string): void;
  sql: postgres.Sql;
  cleanup(): Promise<void>;
} {
  const tag = randomBytes(4).toString('hex');
  const dir = mkdtempSync(join(tmpdir(), 'erp-migrate-'));
  const sql = postgres(urlOf(target), { max: 1, onnotice: () => {} });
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
