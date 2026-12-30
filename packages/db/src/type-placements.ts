// Where the records of a tenant's types live while and after a type moves to a table of its own
// (docs/design/part-33.md 2.9, docs/contracts/tenancy.md §4.1). The statement of the prologue that
// reads the tenant's storage state also reads its placements here and sets `erp.type_moves`, the
// setting that tells the guard of migration 3302 whether to look at all; tenant-db.ts puts the
// result on `tx.storage.types`. The table and the columns of a moved type are kept per process.
import type { SqlRunner, TypePlacement } from './contract.ts';
import { fieldColumn, GENERATED_TABLE_PATTERN } from './generated/plan.ts';

type Columns = NonNullable<TypePlacement['columns']>;

/** The states a transaction must know about; in any other the shared table holds the records. */
const PLACED_STATES: readonly string[] = [
  'copying',
  'ready',
  'switching',
  'moved',
  'reverting',
] satisfies TypePlacement['state'][];
/** The states in which the type's records are read from its own table. */
const TABLE_STATES: readonly string[] = ['moved', 'reverting'] satisfies TypePlacement['state'][];

const TENANT = `nullif(current_setting('app.tenant_id', true), '')::uuid`;
/** When the table was made, exact and the same in every time zone. */
const CREATED = 'extract(epoch from p.table_created_at)::text';

/**
 * The tenant's placements as one more sub-select of the statement that reads the storage state; it
 * runs only after `app.tenant_id` is set, and in a write of an app role after the shared records
 * lock. The same sub-select sets `erp.type_moves` for the transaction: `'0'` when the tenant has
 * none, else `'1'`. With `guarded` it is always `'1'`: a write of the migrator holds no shared
 * lock, so a placement may enter such a state right after this read.
 */
export const typeMovesColumn = (guarded: boolean): string => `(select jsonb_build_object(
     'setting', set_config('erp.type_moves', ${guarded ? `'1'` : `case when count(*) = 0 then '0' else '1' end`}, true),
     'types', coalesce(jsonb_agg(jsonb_build_object(
       'id', p.type_id, 'state', p.state, 'rev', p.rev::text, 'created', ${CREATED})), '[]'))
     from tenant.record_type_placements p
     where p.tenant_id = ${TENANT}
       and p.state in (${PLACED_STATES.map((s) => `'${s}'`).join(', ')})) as type_moves`;

/** One placement as the prologue read it. */
interface PlacementRow {
  id: string;
  state: TypePlacement['state'];
  rev: string;
  created: string | null;
}

/**
 * The table and the columns of the types asked for. It reads the placement again beside them, in
 * one snapshot: a read holds no lock, so the placement may have changed since the prologue. A
 * column that does not exist yet (`requested`) is left out.
 */
const MAPS = `select p.type_id::text as id, p.state, p.rev::text as rev, ${CREATED} as created,
    p.table_name as "table",
    (select jsonb_agg(jsonb_build_object('field', c.field_id, 'kind', c.kind, 'state', c.state,
              'indexReady', c.index_state = 'ready') order by c.field_id)
       from tenant.record_type_columns c
      where c.tenant_id = p.tenant_id and c.type_id = p.type_id
        and c.state in ('added', 'filling', 'live')) as columns
  from tenant.record_type_placements p
  where p.tenant_id = ${TENANT} and p.type_id = any($1::uuid[])`;

interface MapRow extends Omit<PlacementRow, 'state'> {
  [column: string]: unknown;
  /** Any state: the type may have left the five since the prologue. */
  state: string;
  table: string | null;
  columns:
    | (Pick<Columns[string], 'kind' | 'state' | 'indexReady'> & { readonly field: string })[]
    | null;
}

interface CachedMap {
  created: string;
  placement: TypePlacement;
}
const MAX_MAPS = 500;
const MAPS_KEY = Symbol.for('erp.db.typePlacements');
/**
 * The maps of this process, least recently used first, one per database, tenant and type: a new
 * revision takes the place of the old one. One store for both copies of the package, as the
 * storage scopes (tenant-db.ts).
 */
function keptMaps(): Map<string, CachedMap> {
  const holder = globalThis as { [MAPS_KEY]?: Map<string, CachedMap> };
  holder[MAPS_KEY] ??= new Map();
  return holder[MAPS_KEY];
}

/**
 * The kept map of `row`, only when it was read at that very revision. `rev` alone does not say
 * so: a placement can be deleted and made again with any `rev`, but only the migrator writes the
 * time its table was made, anew each time.
 */
function keptMap(key: string, row: PlacementRow): TypePlacement | undefined {
  const maps = keptMaps();
  const kept = maps.get(key);
  if (
    !kept ||
    kept.created !== row.created ||
    kept.placement.rev !== row.rev ||
    kept.placement.state !== row.state
  ) {
    return undefined;
  }
  maps.delete(key);
  maps.set(key, kept);
  return kept.placement;
}

function keepMap(key: string, created: string, placement: TypePlacement): void {
  const maps = keptMaps();
  maps.delete(key);
  maps.set(key, { created, placement });
  for (const oldest of maps.keys()) {
    if (maps.size <= MAX_MAPS) break;
    maps.delete(oldest);
  }
}

/** The placement of a row of `MAPS`; undefined when the type is in none of the five states now. */
function placementOf(row: MapRow): TypePlacement | undefined {
  if (!PLACED_STATES.includes(row.state)) return undefined;
  const state = row.state as TypePlacement['state'];
  if (!TABLE_STATES.includes(state)) return Object.freeze({ state, rev: row.rev });
  const { table } = row;
  if (typeof table !== 'string' || !GENERATED_TABLE_PATTERN.test(table)) {
    throw new Error(`the placement of record type ${row.id} names no generated table`);
  }
  const columns: Record<string, Columns[string]> = {};
  for (const { field, kind, state: columnState, indexReady } of row.columns ?? []) {
    columns[field] = Object.freeze({
      column: fieldColumn(field),
      kind,
      state: columnState,
      indexReady,
    });
  }
  return Object.freeze({ state, rev: row.rev, table, columns: Object.freeze(columns) });
}

/** The placements of a tenant without one: always this object. */
const NONE: Readonly<Record<string, TypePlacement>> = Object.freeze({});

/**
 * `tx.storage.types` from `moves`, the value of `typeMovesColumn`. The maps of moved types come
 * from the process, else from one query for all that are missing, sent through `query` of the same
 * transaction. `databaseKey` names the database the transaction runs on (a reporting copy has its
 * own); null keeps nothing (a snapshot).
 */
export async function typePlacementsOf(
  moves: unknown,
  query: SqlRunner['query'],
  databaseKey: string | null,
  tenantId: string,
): Promise<Readonly<Record<string, TypePlacement>>> {
  const rows = (moves as { types?: unknown } | null | undefined)?.types;
  if (!Array.isArray(rows)) throw new Error('the placements of the record types were not read');
  if (rows.length === 0) return NONE;
  const types: Record<string, TypePlacement> = {};
  const missing: string[] = [];
  const keyOf = (typeId: string) => JSON.stringify([databaseKey, tenantId, typeId]);
  for (const row of rows as PlacementRow[]) {
    if (!TABLE_STATES.includes(row.state)) {
      types[row.id] = Object.freeze({ state: row.state, rev: row.rev });
      continue;
    }
    const kept = databaseKey === null ? undefined : keptMap(keyOf(row.id), row);
    if (kept) types[row.id] = kept;
    else missing.push(row.id);
  }
  if (missing.length > 0) {
    // What this query sees is what the statements after it see, so its answer wins over the
    // prologue's, also when the type is no longer placed at all.
    for (const row of await query<MapRow>(MAPS, [missing])) {
      const placement = placementOf(row);
      if (!placement) continue;
      types[row.id] = placement;
      // Without the time its table was made, nothing tells a placement from one made again with
      // the same `rev`: such a map is read each time.
      if (placement.table !== undefined && databaseKey !== null && row.created !== null) {
        keepMap(keyOf(row.id), row.created, placement);
      }
    }
  }
  return Object.freeze(types);
}

/**
 * The tenant's placements in a snapshot (snapshot.ts), read as a transaction reads them live but
 * never kept: a snapshot is no database this process serves. `query` is null for a snapshot older
 * than the table of placements.
 */
export async function snapshotPlacements(
  query: SqlRunner['query'] | null,
  tenantId: string,
): Promise<Readonly<Record<string, TypePlacement>>> {
  if (!query) return NONE;
  const [row] = await query(`select ${typeMovesColumn(true)}`);
  return typePlacementsOf(row?.type_moves, query, null, tenantId);
}
