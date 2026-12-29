// What the tests of a planted secret share (KW2 in `leak.test.ts`, KC2 in
// `../api-keys/leak.test.ts`, the voice tests of TAS3): the two scans of the database and the capture of the console and of
// stdout and stderr. What counts as a leak is in `needles.ts`.
import { format } from 'node:util';
import { unsafeDbEnv, withConn } from '@erp/db/testing';
import { expect, vi } from 'vitest';

/** A text that must not hold a secret, and where it was found. */
export interface Sink {
  where: string;
  text: string;
}

/** Every row of the workspace in one tenant table. */
export interface TableSink extends Sink {
  table: string;
  rows: number;
}

/**
 * Every row of every tenant table of the workspace as text; `without` names a column that is left
 * out of the rows of its table.
 */
export async function tenantRows(
  tenantId: string,
  without: Readonly<Record<string, string>> = {},
): Promise<TableSink[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const tables = await c.query(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    );
    const out: TableSink[] = [];
    for (const { name } of tables) {
      const table = String(name);
      const column = without[table];
      const expr = column === undefined ? 'x::text' : `(to_jsonb(x) - '${column}')::text`;
      const rows = await c.query(
        `select ${expr} as t from tenant."${table}" x where x.tenant_id = $1::uuid`,
        [tenantId],
      );
      out.push({
        table,
        rows: rows.length,
        where: `tenant.${table}`,
        text: rows.map((r) => String(r.t)).join('\n'),
      });
    }
    await c.query('commit');
    return out;
  });
}

export interface ScannedTable {
  table: string;
  rows: number;
  /** The rows (lower case) that hold one of the roots: the only ones a needle can be in. */
  suspects: string[];
  control: number;
}

/** Connections the tables are read over side by side: the reading takes most of the time. */
const SCAN_LANES = 3;

/** SQLSTATEs of a relation, or its schema, dropped by another file after it was listed. */
const GONE = new Set(['42P01', '3F000']);

/**
 * Every table of every schema but `tenant` (the platform's, sign-in's, the staff's), all rows:
 * how many rows each holds, the text of the rows that hold one of `roots`, and how many hold
 * one of `control` (both in lower case). `without`: schemas the caller has read already.
 *
 * Read as the local superuser (TFX1S05): other files of the run plant tables that the migrator
 * may not read (the isolation probe's `tenant_selftest.owned`, owned by a scratch role), and the
 * superuser reads every row of every table, whoever owns it and whatever its policy. A table
 * another file drops between the listing and its read is no longer there to hold anything; it
 * is passed over only once the catalog no longer has its oid.
 */
export async function otherSchemas(
  roots: string[],
  control: string[],
  without: string[] = [],
): Promise<ScannedTable[]> {
  const scanned = new Set<string>();
  // `withConn('client', ...)` connects with the CLIENT_* URLs, here the superuser's.
  for (const [name, value] of Object.entries(unsafeDbEnv('superuser'))) vi.stubEnv(name, value);
  const scan = (target: 'platform' | 'tenant') =>
    withConn('client', target, async (c) => {
      const [db] = await c.query('select current_database()::text as name');
      // One database holds both, unless the test environment is the split one.
      if (scanned.has(String(db?.name))) return [];
      scanned.add(String(db?.name));
      const [who] = await c.query('select current_setting($1)::text as superuser', [
        'is_superuser',
      ]);
      expect(who?.superuser, 'the scan reads as the superuser').toBe('on');
      const tables = await c.query(
        `select n.nspname::text as schema, c.relname::text as name, c.oid::int8::text as oid
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('r', 'p') and n.nspname <> 'tenant'
            and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
            and n.nspname <> all($1::text[])
          order by 1, 2`,
        [without],
      );
      const out: (ScannedTable | undefined)[] = [];
      let taken = 0;
      const lane = async (on: typeof c) => {
        for (let i = taken++; i < tables.length; i = taken++) {
          const t = tables[i] as (typeof tables)[number];
          const read = on.query(
            `select count(*)::int as rows,
                  coalesce(array_agg(y.s) filter (where exists (
                    select 1 from unnest($1::text[]) as n where strpos(y.s, n) > 0)), '{}') as suspects,
                  count(*) filter (where exists (
                    select 1 from unnest($2::text[]) as n where strpos(y.s, n) > 0))::int as control
             from "${String(t.schema)}"."${String(t.name)}" x
            cross join lateral (select lower(x::text) as s offset 0) y`,
            [roots, control],
          );
          const [row] = await read.catch(async (error: { code?: string }) => {
            if (!GONE.has(error?.code ?? '')) throw error;
            const [still] = await on.query(
              'select exists (select 1 from pg_class where oid = $1::oid) as there',
              [t.oid],
            );
            if (still?.there !== false) throw error;
            return [];
          });
          if (!row) continue;
          out[i] = {
            table: `${String(db?.name)}: ${String(t.schema)}.${String(t.name)}`,
            rows: Number(row?.rows),
            suspects: (row?.suspects ?? []) as string[],
            control: Number(row?.control),
          };
        }
      };
      const more = Array.from({ length: SCAN_LANES - 1 }, () => withConn('client', target, lane));
      await Promise.all([lane(c), ...more]);
      return out.filter((t) => t !== undefined);
    });
  try {
    return [...(await scan('platform')), ...(await scan('tenant'))];
  } finally {
    vi.unstubAllEnvs();
  }
}

const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;

/**
 * Writes the console's lines and every write to stdout and stderr down, until
 * `vi.restoreAllMocks()`. `canary` is a line the test writes to each at its end: found there, the
 * capture is live.
 */
export function captureOutput({
  canary,
  consoleLines,
  streamWrites,
}: {
  canary: string;
  consoleLines: string[];
  streamWrites: string[];
}): void {
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleLines.push(`${method}: ${format(...args)}`);
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString();
      streamWrites.push(text);
      // The canary is kept out of the run's own output.
      return text.includes(canary) ? true : write(chunk, ...rest);
    }) as never);
  }
}
