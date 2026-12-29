// A recorder of the connections a process opens (T12HS04a): every pool with the module that opened it,
// its user and database, and the statements by connection. For a test that mocks the driver with it:
//   vi.mock('postgres', async (original) =>
//     (await import('<this file>')).recorded(await original()));
import type postgres from 'postgres';
import { expect } from 'vitest';

export type Side = 'tenant' | 'platform' | 'snapshot' | 'other';

export interface RecordedPool {
  /** By the module of `packages/db/src` that opened it: both sides may lead to one database. */
  side: Side;
  user: string;
  database: string;
  sql: postgres.Sql;
  /** The statements by connection, since they were last cleared. */
  asked: Map<number, string[]>;
}

/** Every pool of the process, in the order they were opened. */
export const pools: RecordedPool[] = [];

const MODULES: readonly [string, Side][] = [
  ['/db/src/platform-api.ts', 'platform'],
  ['/db/src/tenant-db.ts', 'tenant'],
  ['/db/src/snapshot.ts', 'snapshot'],
];

/** The driver as it is, but that `pools` holds what it opens. */
export function recorded(driver: { default: typeof postgres }): { default: typeof postgres } {
  const real = driver.default as unknown as (...args: unknown[]) => postgres.Sql;
  const open = (...args: unknown[]): postgres.Sql => {
    if (typeof args[0] !== 'string') return real(...args);
    const url = new URL(args[0]);
    const from = new Error('opened').stack ?? '';
    const asked: RecordedPool['asked'] = new Map();
    const debug = (connection: number, text: string): void => {
      asked.set(connection, [...(asked.get(connection) ?? []), text]);
    };
    const sql = real(args[0], { ...(args[1] as object | undefined), debug });
    pools.push({
      side: MODULES.find(([file]) => from.includes(file))?.[1] ?? 'other',
      user: url.username,
      database: url.pathname.slice(1),
      sql,
      asked,
    });
    return sql;
  };
  return { ...driver, default: Object.assign(open, driver.default) as typeof postgres };
}

/** Forgets the statements so far. */
export const forgetAsked = (): void => {
  for (const pool of pools) pool.asked.clear();
};

/**
 * `<database> <current user>` of every pool of `side` that was asked something since `forgetAsked`, each
 * once. Fails when a connection took another role on the way.
 */
export async function openedAs(side: Side): Promise<string[]> {
  const seen = new Set<string>();
  for (const pool of pools.filter((p) => p.side === side && p.asked.size > 0)) {
    for (const text of [...pool.asked.values()].flat()) {
      expect(text).not.toMatch(/\bset\s+(local\s+|session\s+)?(role|session\s+authorization)\b/i);
    }
    const [row] = await pool.sql.unsafe('select current_user::text as name');
    expect(row?.name).toBe(pool.user);
    seen.add(`${pool.database} ${pool.user}`);
  }
  return [...seen].sort();
}
