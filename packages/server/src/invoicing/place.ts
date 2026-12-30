// Whose country taxes a service (step T15IS16b; Q15.60, Q15.64): `supplier`, the seller's, or
// `customer`, the buyer's. The person who sells says it on the product or on one line, and the word
// on the line wins. The column of the line is never empty, it starts with `supplier`, so its value
// alone does not tell a word from the start: the history of the line does. While nobody said it on
// the line, the line goes by its product as it is now, and the system keeps the place it was
// computed with on the line (`keepPlaces` of `post.ts`), where people see it and can say otherwise.
// Server only.
import { createHash } from 'node:crypto';
import type { TenantDb } from '@erp/db';
import type { RecordTypeDef } from '@erp/records';
import { columns } from './context.ts';

export const SUPPLIER = 'supplier';
export const PLACE = 'service_place';

/** The field of a line that holds the place; none on a CRM version from before it. */
export const placeField = (line: RecordTypeDef): string | undefined => columns(line)[PLACE];

/** Who of the system wrote a place: the job of the figures, or a posting. */
export type Keeper = 'job' | 'posting';

/**
 * The command id of the system's own write of a place on a version of a line. It names a write, not
 * a row: sent again it is the same write, and in the history it tells that write from one of an API
 * key, which has no person either.
 */
export function placeCommand(by: Keeper, lineId: string, version: number): string {
  const hex = createHash('sha256')
    .update(`invoicing.place:${by}:${lineId}:${version}`)
    .digest('hex');
  const parts = [hex.slice(0, 8), hex.slice(8, 12), `8${hex.slice(13, 16)}`];
  return [...parts, `8${hex.slice(17, 20)}`, hex.slice(20, 32)].join('-');
}

/** A version of a line in its history: what tells the system's own write of a place from others. */
type Version = {
  id: string;
  version: number;
  /** The version a merged save was based on. */
  base: number | null;
  command: string | null;
  /** A member or a staff member wrote it: never the system. */
  person: boolean;
};

/**
 * Whether `keepPlaces` wrote this version, in the name of `by`. The command id is no secret: anybody
 * can work it out from the line and its version. So a save of a person never counts, whatever
 * command it names; the callers hold a save without a person (an API key, a workflow) to the place
 * alone (`invoicesOf` of `recalc.ts`).
 */
export const isKeptPlace = ({ id, version, base, command, person }: Version, by: Keeper): boolean =>
  !person && command === placeCommand(by, id, Number(base ?? version - 1));

/**
 * The ids of those of `lines` whose place somebody said on the line itself: a person, a workflow, an
 * import or an API key. Said is `customer` from the start and every later change but the system's
 * own; `supplier` from the start is what an empty one becomes, and nobody can tell the two apart.
 */
export async function saidPlaces(
  db: TenantDb,
  line: RecordTypeDef,
  lines: readonly { id: string; place: string }[],
): Promise<ReadonlySet<string>> {
  const field = placeField(line);
  if (field === undefined || lines.length === 0) return new Set();
  const rows = await db.read((tx) =>
    tx.query<Version & { action: string }>(
      `select distinct on (v.record_id) v.record_id::text as id, v.action, v.version,
              v.base_version as base, v.command_id::text as command,
              (v.actor_user_id is not null or v.actor_staff_id is not null) as person
         from tenant.record_versions v
        where v.tenant_id = $1::uuid and v.type_id = $2::uuid and v.record_id = any($3::uuid[])
          and v.changes ? $4::text
        order by v.record_id, v.version desc`,
      [tx.tenantId, line.id, lines.map(({ id }) => id), field],
    ),
  );
  const last = new Map(rows.map((row) => [row.id, row]));
  return new Set(
    lines.flatMap(({ id, place }) => {
      const row = last.get(id);
      if (row === undefined || row.action === 'create') return place === SUPPLIER ? [] : [id];
      return isKeptPlace(row, 'job') || isKeptPlace(row, 'posting') ? [] : [id];
    }),
  );
}

/** A place a line was computed with and does not hold yet, and the version it was read at. */
export interface TakenPlace {
  id: string;
  version: number;
  /** The place it holds: `SUPPLIER`, or one the system took from the product before. */
  held: string;
  place: string;
}
