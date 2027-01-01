// `pnpm standby:migrate --all` with a real registry (TS6BS08 joined with TS7A): the platform
// database is a scratch one that is also `main`, and one more database is known only by its row.
// With a standby configured the command stops at that row before it opens the standby; once the row
// is retired it goes on to the first stage. Without a standby the row is a target of the one
// `migrate()`: with its sealed credential it is migrated, without the key the command exits 1.
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect } from '../../../packages/db/src/migrate.ts';
import {
  createEmpty,
  dropAll,
  dropStale,
  expectClean,
  migratorEnv,
  migratorUrlOf,
  newRing,
  register,
} from '../../../packages/db/test/migrate/databases.ts';
import {
  createScratch,
  dropScratch,
  SCRATCH_TIMEOUT_MS,
} from '../../../packages/db/test/registry/scratch.ts';
import { standbyMigrate } from '../migrate.mjs';

const ID = 'only_registry';
const ring = newRing();
// Nothing listens there: a stage that opened the standby would fail with a connection error.
const DEAD = 'postgres://erp_migrator:pw-standby@127.0.0.1:1/standby';
const standby = {
  STANDBY_URLS: `main=${DEAD}`,
  STANDBY_REPLICATOR_URLS: `main=${DEAD.replace('erp_migrator', 'erp_replicator')}`,
};
let platform = '';
let other = '';
let sql: postgres.Sql;

async function run(env: Record<string, string | undefined>, more: object = {}) {
  const lines: string[] = [];
  const code = await standbyMigrate({
    env,
    argv: ['--all'],
    log: (line: string) => void lines.push(line),
    ...more,
  });
  expectClean([ring.text], ...lines);
  for (const line of lines) expect(line).not.toContain('pw-standby');
  return { code, lines };
}

beforeAll(async () => {
  dropStale();
  platform = await createScratch('erp_ts6a_standbyall_');
  other = createEmpty();
  sql = connect(migratorUrlOf(platform));
  await register(sql, ID, { url: migratorUrlOf(other), keys: ring.keys });
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await sql?.end({ timeout: 5 });
  dropAll([other].filter(Boolean));
  if (platform) dropScratch(platform);
}, SCRATCH_TIMEOUT_MS);

describe('standby:migrate --all and the registry', () => {
  it('with a standby it refuses a registry database, also without the key, and opens nothing', async () => {
    const seedsFn = vi.fn();
    for (const keys of [ring.text, undefined]) {
      const env = migratorEnv(platform, { ...standby, DATABASE_SECRET_KEYS: keys });
      const { code, lines } = await run(env, { seedsFn });
      expect(code).toBe(1);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(`the registry holds databases without a standby (${ID})`);
    }
    expect(seedsFn).not.toHaveBeenCalled();
  });

  it(
    'without a standby it migrates that database, and exits 1 when its credential does not open',
    async () => {
      const without = await run(migratorEnv(platform));
      expect(without.code).toBe(1);
      expect(without.lines.join('\n')).toContain(`standby:migrate: database ${ID} failed: its`);
      const opened = await run(migratorEnv(platform, { DATABASE_SECRET_KEYS: ring.text }));
      expect(opened.lines.filter((l) => / failed/.test(l) && !/ 0 failed/.test(l))).toEqual([]);
      expect(opened.code).toBe(0);
      const there = connect(migratorUrlOf(other));
      try {
        const [row] = await there.unsafe(
          `select count(*)::int as n from meta.schema_migrations where kind = 'tenant'`,
        );
        expect(Number(row?.n)).toBeGreaterThan(0);
      } finally {
        await there.end({ timeout: 5 });
      }
    },
    SCRATCH_TIMEOUT_MS,
  );

  it('with a standby and only a retired row it goes on to the first stage', async () => {
    await sql.unsafe(`update platform.databases set state = 'retired' where id = $1`, [ID]);
    const seedsFn = vi.fn(async () => {
      throw new Error('reached the standbys');
    });
    const { code, lines } = await run(migratorEnv(platform, standby), { seedsFn });
    expect(code).toBe(1);
    expect(seedsFn).toHaveBeenCalledTimes(1);
    expect(lines.at(-1)).toContain('the look at the standbys: reached the standbys');
  });
});
