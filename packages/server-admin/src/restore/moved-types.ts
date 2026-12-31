// The record types of a tenant that live in a table of their own (`tenant.rt_m_...`), in a restore
// (docs/design/part-33.md 2.12; track TS10B). `TENANT_TABLES` cannot name such a table, so the run
// takes it from the tenant's own placement:
// - `placedTypes`: the types that are `switching`, `moved` or `reverting`. Only their placement and
//   column rows are compared with the snapshot's, whole (`placementsChanged`): in every other state all
//   records are in the shared table, while the rows may change for weeks (`ready`, `progress`);
// - `placedRefusals`: the clear codes. `record_type_moving`: a type switches or moves back, live or in the
//   snapshot; `record_type_moved:<type id>`: it moved on one side only, or its table is another one or
//   is not there;
// - `withMovedTypes`: the context of a phase with the table of each moved type in its manifest, kind
//   `restore`, so staging, counting and the swap treat it as any other. The list is the snapshot's, which
//   never changes, so every call of a run has the same one; the guards hold it equal to the live one, at
//   the check phase and again behind the swap's lock.
// - `recordPlaces`: every table the tenant's `json` records stand in, for what asks for the deleted ones
//   (deleted.ts): the table of the layout without the rows of the moved types, and theirs.
// The rows a move left behind in `tenant.records_v2` are swapped with that table (`LET_LEFT_ROWS_IN`); they
// are no records any more, so they are not counted per type and get no new version.
import {
  currentTypePlacement,
  GENERATED_TABLE_PATTERN,
  type Row,
  type TenantDb,
  type TenantTableInfo,
} from '@erp/db';
import { type RecordTable, recordTables } from '@erp/records';
import type { PhaseContext } from './engine.ts';

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

/** The tables a run compares by the state of the type, and never writes. */
export const PLACEMENT_TABLES: ReadonlySet<string> = new Set([
  'record_type_placements',
  'record_type_columns',
]);

/**
 * Lets the swap's transaction, and no other one, write rows of moved types into the shared table: the
 * guard of migration 3302 asks for it when the owner function inserts them.
 */
export const LET_LEFT_ROWS_IN = `select set_config('erp.type_move_restore', '1', true)`;

export interface PlacedType {
  state: 'switching' | 'moved' | 'reverting';
  /** The table its placement names; null when it names none, or one this database does not have. */
  table: string | null;
}
/** By type id. */
export type PlacedTypes = ReadonlyMap<string, PlacedType>;

/** The tenant's types that switch, moved or move back in the database `q` reads, without a lock. */
export async function placedTypes(q: Query, tenantId: string): Promise<PlacedTypes> {
  // A snapshot can be older than the table.
  const [there] = await q(
    `select to_regclass('tenant.record_type_placements') is not null as present`,
  );
  if (there?.present !== true) return new Map();
  const rows = await q(
    `select p.type_id::text as id, p.state, p.table_name as name,
            to_regclass(format('tenant.%I', p.table_name)) is not null as present
       from tenant.record_type_placements p
      where p.tenant_id = $1::uuid and p.state in ('switching', 'moved', 'reverting')
      order by p.type_id`,
    [tenantId],
  );
  return new Map(
    rows.map((r) => {
      const named = typeof r.name === 'string' && GENERATED_TABLE_PATTERN.test(r.name);
      const table = named && r.present === true ? String(r.name) : null;
      return [String(r.id), { state: r.state as PlacedType['state'], table }];
    }),
  );
}

/** `placedTypes` in a transaction of its own. */
export const placedTypesOf = (db: TenantDb): Promise<PlacedTypes> =>
  db.read((tx) => placedTypes((text, params) => tx.query(text, params ?? []), tx.tenantId));

/** The refusals of the types placed live and in the snapshot, in order. */
export function placedRefusals(now: PlacedTypes, then: PlacedTypes): string[] {
  const out = new Set<string>();
  const ids = [...new Set([...now.keys(), ...then.keys()])].sort();
  const moving = (type: PlacedType | undefined) => type !== undefined && type.state !== 'moved';
  if (ids.some((id) => moving(now.get(id)) || moving(then.get(id)))) out.add('record_type_moving');
  for (const id of ids) {
    const [live, was] = [now.get(id), then.get(id)];
    if (moving(live) || moving(was)) continue;
    if (!live?.table || live.table !== was?.table) out.add(`record_type_moved:${id}`);
  }
  return [...out];
}

// ---- the rows of the placement tables ----

/** The tenant's rows of a placement table: the types placed there, and one hash per type. */
export interface PlacementPrints {
  placed: ReadonlySet<string>;
  prints: ReadonlyMap<string, string>;
}

/** The rows of `table`, one of `PLACEMENT_TABLES`, per type; `leaveOut` columns aside. */
export async function placementPrints(
  q: Query,
  table: string,
  tenantId: string,
  leaveOut: readonly string[],
): Promise<PlacementPrints> {
  if (!PLACEMENT_TABLES.has(table)) throw new TypeError(`placementPrints: "${table}"`);
  const rows = await q(
    `select s.type_id, count(*)::text || ':' || md5(string_agg(s.h, '' order by s.h)) as print
       from (select t.type_id::text as type_id, md5((to_jsonb(t) - $2::text[])::text) as h
               from tenant.${table} t where t.tenant_id = $1::uuid) s
      group by s.type_id`,
    [tenantId, [...leaveOut]],
  );
  return {
    placed: new Set((await placedTypes(q, tenantId)).keys()),
    prints: new Map(rows.map((r) => [String(r.type_id), String(r.print)])),
  };
}

/** Whether a type placed on either side has other rows live than in the snapshot. */
export const placementsChanged = (now: PlacementPrints, then: PlacementPrints): boolean =>
  [...now.placed, ...then.placed].some((id) => now.prints.get(id) !== then.prints.get(id));

// ---- the manifest of the run ----

type Manifest = Readonly<Record<string, TenantTableInfo>>;

/**
 * `ctx` with the tables of the types that moved in the snapshot: in `manifest`, and by type id in
 * `movedTypes`. Without one it is `ctx` itself.
 */
export async function withMovedTypes(ctx: PhaseContext): Promise<PhaseContext> {
  const types = await placedTypesOf(await ctx.snapshotTenant());
  const movedTypes = new Map<string, string>();
  for (const [id, { state, table }] of types) {
    if (state !== 'moved') continue;
    // The guards refuse such a run; here nothing may go on without the records of the type.
    if (table === null) throw new Error(`restore: the table of the moved type ${id} is missing`);
    movedTypes.set(id, table);
  }
  if (movedTypes.size === 0) return ctx;
  const manifest: Manifest = {
    ...ctx.manifest,
    ...Object.fromEntries(
      [...movedTypes.values()].map((table) => [table, { restore: 'restore' as const }]),
    ),
  };
  return Object.create(ctx, {
    manifest: { value: manifest, enumerable: true },
    movedTypes: { value: movedTypes, enumerable: true },
  }) as PhaseContext;
}

/** The types of `ctx.movedTypes`, for a statement that leaves the rows they left behind out. */
export const movedTypeIds = (ctx: Pick<PhaseContext, 'movedTypes'>): string[] =>
  [...ctx.movedTypes.keys()].sort();

// ---- where the records are ----

/** The table of a record layout, which holds the records of every `json` type that did not move. */
export type SharedTable = 'records' | 'records_v2';

/** One table with records of `json` types, as `recordTables` names it. */
export interface RecordPlace extends RecordTable {
  /** The type that has the table to itself; null for the shared table. */
  typeId: string | null;
}

/** The tables the records stand in when the types of `moved` (their tables by type id) moved. */
export function recordPlaces(
  shared: SharedTable,
  moved: ReadonlyMap<string, string>,
): RecordPlace[] {
  const types = [...moved].sort(([a], [b]) => (a < b ? -1 : 1));
  return [
    { table: `tenant.${shared}`, without: types.map(([typeId]) => typeId), typeId: null },
    ...types.map(([typeId, name]) => {
      if (!GENERATED_TABLE_PATTERN.test(name)) {
        throw new Error(`restore: the table of the moved type ${typeId} has no valid name`);
      }
      return { table: `tenant."${name}"`, without: [], typeId };
    }),
  ];
}

/** The types whose rows in the shared table are no records for the running tenant transaction. */
export const leftBehind = (): readonly string[] => recordTables()[0]?.without ?? [];

/** `recordPlaces` of the running tenant transaction, by the placements it read. */
export const recordPlacesHere = (shared: SharedTable): RecordPlace[] =>
  recordPlaces(
    shared,
    new Map(leftBehind().map((typeId) => [typeId, currentTypePlacement(typeId)?.table ?? ''])),
  );

/** SQL, ` and ...`: the row `r` of the place is a record, not one a move left behind. */
export const isRecord = (place: RecordPlace, params: unknown[]): string =>
  place.without.length === 0
    ? ''
    : ` and not (r.type_id = any($${params.push([...place.without])}::uuid[]))`;

/**
 * SQL: the record that the columns `type` and `id` of `row` name stands in one of the places, with
 * `state` true of its row `r`. A table of one type is asked for a record of that type alone.
 */
export const standsIn = (
  places: readonly RecordPlace[],
  params: unknown[],
  row: { alias: string; type: string; id: string },
  state: string,
): string =>
  `(${places
    .map((place) => {
      const own =
        place.typeId === null
          ? ''
          : `${row.alias}.${row.type} is not distinct from $${params.push(place.typeId)}::uuid and `;
      return `${own}exists (select 1 from ${place.table} r
                 where r.tenant_id = ${row.alias}.tenant_id and r.id = ${row.alias}.${row.id}
                   and ${state}${isRecord(place, params)})`;
    })
    .join(' or ')})`;
