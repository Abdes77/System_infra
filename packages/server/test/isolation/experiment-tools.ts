// What the attacks on the tests with real visitors share (experiments.test.ts, experiment-figures.test.ts):
// the refusal of a call with every word it says, a search for a mark in every table outside its tenant,
// one statement as a database role, and what the console got.
import { type DbTarget, setDbRole } from '@erp/db';
import { SCRATCH_QUEUE_PREFIX, withConn } from '@erp/db/testing';
import { expect, vi } from 'vitest';
import { asTableOwner, type Tenant, tenantTables } from './world.ts';

/** The code of a refused right. */
export const DENIED = '42501';
/** The code of a table that is not there. */
const GONE = '42P01';
/**
 * The schemas other test files make and drop in the shared database at any moment: scratch queues
 * and the schemas of the migration tests (`packages/db/test/migrate/support.ts`).
 */
const SCRATCH = new RegExp(`^(${SCRATCH_QUEUE_PREFIX}[0-9]+_|meta_t_|t_)[0-9a-f]{8}[.]`);

/** Everything an error says: its own fields too (`detail`, `hint`, `where` of the database). */
export function wordsOf(error: unknown): string {
  const e = error as Error;
  const own = Object.fromEntries(Object.getOwnPropertyNames(e).map((k) => [k, (e as never)[k]]));
  delete own.stack;
  // The statement and its parameters are the caller's own.
  delete own.query;
  delete own.parameters;
  delete own.args;
  return JSON.stringify({ name: e.name, ...own });
}
export interface Refusal {
  code: string;
  message: string;
  words: string;
}
/** The refusal `call` ends with; fails when it is answered. */
export async function refusal(call: Promise<unknown>): Promise<Refusal> {
  const [result] = await Promise.allSettled([call]);
  if (result.status === 'fulfilled') {
    throw new Error(`the attack was answered: ${JSON.stringify(result.value)}`);
  }
  const { code, message } = result.reason as { code?: string; message?: string };
  return { code: String(code), message: String(message), words: wordsOf(result.reason) };
}

/** Runs `fn` as the staff process does. */
export async function inStaffProcess<T>(fn: () => Promise<T>): Promise<T> {
  setDbRole('admin');
  try {
    return await fn();
  } finally {
    setDbRole('client');
  }
}

/** What the console got while `fn` ran. */
export async function logged(fn: () => Promise<void>): Promise<string> {
  const lines: string[] = [];
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(
        args.map((x) => (x instanceof Error ? wordsOf(x) + x.stack : String(x))).join(' '),
      );
    }),
  );
  try {
    await fn();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return lines.join('\n');
}

/** The tables outside schema `tenant` that hold one of `marks`, and those of `b` inside it. */
export async function placesOf(
  marks: string | readonly string[],
  b: Tenant,
): Promise<{ found: string[]; looked: string[] }> {
  // One look at each row, however many marks: letters, digits and `-` alone, so none is a pattern itself.
  const pattern = [marks].flat().join('|');
  expect(pattern).toMatch(/^[a-z0-9|-]+$/);
  const found: string[] = [];
  const looked: string[] = [];
  for (const target of ['platform', 'tenant'] as const) {
    const tables = await withConn('migrator', target, (c) =>
      c.query<{ name: string }>(
        `select format('%I.%I', n.nspname, c.relname) as name
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('r', 'p') and not c.relispartition
            and n.nspname not like 'pg\\_%' and n.nspname not in ('information_schema', 'tenant')
          order by 1`,
      ),
    );
    // The queue's schemas belong to the dispatcher.
    let rest = tables.map(({ name }) => name);
    for (const role of ['migrator', 'dispatch'] as const) {
      if (role === 'dispatch' && target === 'platform') break;
      const refused: string[] = [];
      await withConn(role, target, async (c) => {
        for (const name of rest) {
          try {
            const [row] = await c.query<{ n: number }>(
              `select count(*)::int as n from ${name} x where x::text ~* $1`,
              [pattern],
            );
            looked.push(name);
            if (row?.n) found.push(name);
          } catch (error) {
            const { code } = error as { code?: string };
            // Of another test file, dropped with its schema since the list was read. The queue of the
            // calling file, a scratch queue too, stands until the end of the file and is read.
            if (code === GONE && SCRATCH.test(name)) continue;
            if (code !== DENIED) throw error;
            refused.push(name);
          }
        }
      });
      rest = refused;
    }
    if (target === 'tenant') expect(rest, 'tables nobody could read').toEqual([]);
  }
  for (const table of await tenantTables()) {
    const rows = await asTableOwner(
      b.ids.tenantId,
      `select 1 from tenant."${table}" x where x::text ~* $1 limit 1`,
      [pattern],
    );
    if (rows.length > 0) found.push(`tenant.${table} of B`);
  }
  return { found, looked };
}

/** The SQLSTATE of one statement as `role`, with the tenant `tenantId` set, or how many rows it answered. */
export const attemptIn =
  (tenantId: string) =>
  (
    role: 'client' | 'admin' | 'migrator',
    target: DbTarget,
    text: string,
    params: unknown[] = [],
  ): Promise<string | number> =>
    withConn(role, target, async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        return (await c.query(text, params)).length;
      } catch (error) {
        return String((error as { code?: string }).code ?? error);
      } finally {
        await c.query('rollback');
      }
    });

/** Every way to a table that a role without a right on it must be refused; `first` is a column of it. */
export const statementsOn = (table: string, first: string): string[] => [
  `select ${first} from ${table}`,
  `select count(*) from ${table}`,
  `select 1 from ${table} for update`,
  `insert into ${table} default values`,
  `update ${table} set ${first} = ${first}`,
  `delete from ${table}`,
  `truncate ${table}`,
  `merge into ${table} t using (values (1)) v(i) on false when not matched then insert default values`,
  `copy ${table} to stdout`,
  `create trigger k1 before insert on ${table} for each row execute function pg_catalog.suppress_redundant_updates_trigger()`,
];
