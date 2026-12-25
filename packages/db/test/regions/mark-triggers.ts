// The marking triggers of migration platform/3120 as the catalog has them, for triggers.test.ts and
// marks.test.ts: the row triggers that run after a change and whose function writes a mark.
export type Run = <T extends object>(text: string, params?: unknown[]) => Promise<T[]>;
export type Op = 'insert' | 'update' | 'delete';

export interface MarkTrigger {
  /** `platform.tenants`, `auth.user`. */
  table: string;
  name: string;
  ops: Op[];
  /** The columns its `when` compares; null without a `when`, so every such change marks. */
  compares: string[] | null;
}

export async function markTriggers(sql: Run): Promise<MarkTrigger[]> {
  const rows = await sql<{
    table: string;
    name: string;
    type: number;
    condition: boolean;
    def: string;
    columns: string[];
  }>(
    `select n.nspname || '.' || c.relname as "table", t.tgname as name, t.tgtype::int as type,
            t.tgqual is not null as condition, pg_get_triggerdef(t.oid) as def,
            array(select a.attname::text from pg_attribute a
                   where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
       from pg_trigger t
       join pg_class c on c.oid = t.tgrelid
       join pg_namespace n on n.oid = c.relnamespace
       join pg_proc p on p.oid = t.tgfoid
      where not t.tgisinternal and t.tgenabled in ('O', 'A')
        and (p.prosrc ~ 'platform[.]region_mark[(]' or p.prosrc ~ 'insert into platform[.]region_marks')
      order by 1, 2`,
  );
  return rows
    .filter((r) => (r.type & 1) === 1 && (r.type & (2 | 64)) === 0)
    .map((r) => ({
      table: r.table,
      name: r.name,
      ops: [
        ...((r.type & 4) !== 0 ? (['insert'] as const) : []),
        ...((r.type & 16) !== 0 ? (['update'] as const) : []),
        ...((r.type & 8) !== 0 ? (['delete'] as const) : []),
      ],
      compares: r.condition ? comparedIn(r.def, r.columns) : null,
    }));
}

/** The columns a `when` names one by one, or all but those it takes out of the whole row. */
function comparedIn(def: string, columns: string[]): string[] {
  const but = /to_jsonb\(old\.\*\) - '\{([\w,]+)\}'::text\[\]\) IS DISTINCT FROM/.exec(def)?.[1];
  if (but) return columns.filter((c) => !but.split(',').includes(c));
  return [...def.matchAll(/old\.(\w+) IS DISTINCT FROM new\.\1/g)].map((m) => m[1] as string);
}
