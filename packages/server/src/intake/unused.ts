// What of a source the plan leaves behind (docs/design/part-40-core.md 5.3 "What has no home";
// autobuild/SPEC.md Q40.145): which columns no field of the plan reads, how many of their cells hold
// something, and the tables no object of the plan takes.
//
// `unusedOf` answers it for the project as it is now, for the preview's answer and the start of a load;
// the preview counts the cells page by page with the same functions. Names and numbers only.
import type { TenantReadTx } from '@erp/db';
import type { IntakePlan } from '@erp/intake';
import {
  amongOf,
  currencyColumn,
  type IntakeProject,
  type PlanPart,
  type PlanSettled,
} from './store.ts';

/** `new`: only a field reads it that the workspace does not have yet; null: nothing does. */
export type ColumnUse = 'read' | 'new' | null;

/**
 * What the plan does with each column of the table `source`, by place. A name that stands twice means
 * its first column, as for `applyPlan`: the second one is read by nobody. The source's own id, a
 * column references find rows by, the currency of an amount and each part of a `join` are read too.
 */
export function usesOf(
  plan: IntakePlan | null,
  source: string,
  columns: readonly string[],
): ColumnUse[] {
  const uses = columns.map((): ColumnUse => null);
  const say = (column: string | undefined, use: ColumnUse) => {
    const at = column === undefined ? -1 : columns.indexOf(column);
    if (at >= 0 && uses[at] !== 'read') uses[at] = use;
  };
  for (const object of plan?.objects ?? []) {
    const isOwn = object.source === source;
    if (isOwn) say(object.sourceId, 'read');
    for (const field of object.fields) {
      const { to, from, transform } = field;
      if (isOwn) {
        const use = 'newField' in to || 'newType' in object.target ? 'new' : 'read';
        if ('column' in from) say(from.column, use);
        if ('columns' in from) for (const column of from.columns) say(column, use);
        say(currencyColumn(field), use);
      }
      const isNamed = transform.kind === 'reference' && transform.object === source;
      if (isNamed && transform.by !== 'sourceId') say(transform.by.column, 'read');
    }
  }
  return uses;
}

/** What `trim` of JavaScript takes off, but for the rare spaces: a cell of these alone is empty. */
const BLANK = `E' \\t\\n\\u000b\\f\\r\\u00a0\\ufeff'`;

/**
 * How many cells of the columns at `places` hold something, by place; one without any is not there.
 * Of the whole table, or of the rows after `after` up to `last` (null: to the end).
 *
 * The cells of a wide row are stored apart, and `r.cells->>place` reads all of them again for each
 * place: a page of 5,000 rows with 500 columns then runs past the limit of a transaction. So `c` holds
 * them read once a row; `offset 0` keeps the planner from putting the two together again.
 */
export async function filledOf(
  tx: TenantReadTx,
  { projectId, objectNo }: { projectId: string; objectNo: number },
  places: readonly number[],
  { after, last }: { after: number; last: number | null } = { after: 0, last: null },
): Promise<Map<number, number>> {
  if (places.length === 0) return new Map();
  const counted = await tx.query<{ place: number; filled: number }>(
    `select w.place, count(*)::int as filled
       from tenant.intake_rows r
      cross join lateral (select r.cells || '[]' as cells offset 0) c
      cross join lateral (
        select p.place from unnest($4::int[]) as p(place)
         where btrim(c.cells->>p.place, ${BLANK}) <> '' offset 0) w
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = $3::int
        and r.row_no > $5::int and ($6::int is null or r.row_no <= $6::int)
      group by w.place`,
    [tx.tenantId, projectId, objectNo, places, after, last],
  );
  return new Map(counted.map(({ place, filled }) => [place, filled]));
}

export interface Unused {
  /** Each column with a filled cell that no field of the plan reads, in a table the plan takes. */
  columns: { object: string; column: string; filled: number }[];
  /** Each table with rows that no object of the plan takes, whatever its columns are called. */
  tables: { object: string; rows: number }[];
}

/**
 * What the plan of the project leaves behind now, but for what a person settled: a settled column, or
 * a settled table with all its columns. Whose the project is was asked before. The cells of the
 * columns nobody reads are counted, which takes about a second for the largest project.
 */
export async function unusedOf(
  tx: TenantReadTx,
  project: Pick<IntakeProject, 'id'>,
): Promise<Unused> {
  const at = [tx.tenantId, project.id];
  const [state] = await tx.query<{ plan: IntakePlan | null; settled: PlanSettled[] }>(
    `select plan, plan_settled as settled from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid`,
    at,
  );
  const objects = await tx.query<{ no: number; key: string; columns: string[]; rows: number }>(
    `select object_no as no, object_key as key, columns, rows from tenant.intake_objects
      where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready' order by object_no`,
    at,
  );
  const plan = state?.plan ?? null;
  const isSettled = amongOf(state?.settled ?? []);
  const isLeft = (part: PlanPart) => !isSettled(part);
  const planned = new Set(plan?.objects.map(({ source }) => source));
  const unused: Unused = { columns: [], tables: [] };
  for (const { no, key, columns, rows } of objects) {
    if (rows === 0 || !isLeft({ table: key, column: null })) continue;
    if (!planned.has(key)) {
      unused.tables.push({ object: key, rows });
      continue;
    }
    const uses = usesOf(plan, key, columns);
    const places = columns.flatMap((column, place) =>
      uses[place] === null && isLeft({ table: key, column }) ? [place] : [],
    );
    const filled = await filledOf(tx, { projectId: project.id, objectNo: no }, places);
    for (const place of places) {
      const count = filled.get(place);
      if (count) unused.columns.push({ object: key, column: columns[place] ?? '', filled: count });
    }
  }
  return unused;
}
