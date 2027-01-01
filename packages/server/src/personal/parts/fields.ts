// The part `fields` of the personal layer (track TUP2; autobuild/SPEC.md Q47.205): a user's own
// fields and their values. `config.resolved` names the fields the user can use now, never a value;
// `../fields.ts` holds the statements, and `../fields-sweep.ts` those of the sweep. What one person
// is given of the part (Q47.210) is read here: both tables as they are stored, whatever the user can
// reach now and also what they took away, in two lists of which the page ends somewhere.
import type { PersonalAnswer } from '@erp/api-contract';
import { type Json, type JsonObject, ownRows, type PersonalUser, type TenantReadTx } from '@erp/db';
import { invalidPersonalCursor, personalJsonBytes, personalRowsThatFit } from '@erp/records';
import { forgetFields, ownFields, readableTypes } from '../fields.ts';
import { sweepFields } from '../fields-sweep.ts';
import type { PersonalExportPage, PersonalPartEntry } from '../parts.ts';

type Loaded = PersonalAnswer['fields'];

// ---------- the export of one person ----------

/** More than a row takes in the answer beside its label, options or data. */
const ROW_BYTES = 400;
/** The two lists and their names in the answer. */
const LIST_BYTES = 50;

const iso = (at: Date | string): string => new Date(at).toISOString();
const isoOrNull = (at: Date | string | null): string | null => (at === null ? null : iso(at));

/** A list of a page: its rows, and the place behind the last one while there are more. */
interface Listed {
  rows: JsonObject[];
  /** What the rows take in the answer. */
  size: number;
  /** Null when the list is at its end; empty when none of it fitted. */
  next: string | null;
}

/** What is asked of a list: from where, how much, and whether one row comes however large. */
interface Ask {
  rows: number;
  bytes: number;
  first: boolean;
}

/**
 * One page of a list: the keys behind the place with their sizes, then whole only the rows that fit,
 * measured once more, because a row can have grown between the two statements.
 */
async function listed<K extends { size: number }>(
  ask: Ask,
  keys: readonly K[],
  placeOf: (key: K) => string,
  read: (keys: readonly K[]) => Promise<{ place: string; row: JsonObject }[]>,
): Promise<Listed> {
  const chosen = personalRowsThatFit(
    keys.slice(0, ask.rows),
    (key) => key.size,
    ask.bytes,
    ask.first,
  );
  const last = chosen.at(-1);
  if (last === undefined) return { rows: [], size: 0, next: keys.length > 0 ? '' : null };
  const found = await read(chosen);
  const sizeOf = ({ row }: { row: JsonObject }) => personalJsonBytes(row);
  const kept = personalRowsThatFit(found, sizeOf, ask.bytes, ask.first);
  const more = keys.length > chosen.length ? placeOf(last) : null;
  return {
    rows: kept.map(({ row }) => row),
    size: kept.reduce((sum, one) => sum + sizeOf(one), 0),
    next: kept.length < found.length ? (kept.at(-1)?.place ?? '') : more,
  };
}

/** The user's fields behind `after`, by id, those taken away too. */
async function storedFields(
  tx: TenantReadTx,
  who: PersonalUser,
  after: string | null,
  ask: Ask,
): Promise<Listed> {
  const own = ownRows('personal_fields', who);
  const keys = await tx.query<{ id: string; size: number }>(
    `select id, octet_length(to_json(label)::text) + octet_length(options::text) + $3::int as size
       from tenant.personal_fields
      where ${own.text} and ($4::uuid is null or id > $4::uuid)
      order by id limit $5::int`,
    [...own.params, ROW_BYTES, after, ask.rows + 1],
  );
  return listed(
    ask,
    keys,
    (key) => key.id,
    async (chosen) => {
      const rows = await tx.query<{
        id: string;
        type_id: string;
        label: string;
        field_type: string;
        options: Json;
        position: number;
        removed_at: Date | null;
        created_at: Date;
      }>(
        `select id, type_id, label, field_type, options, position, removed_at, created_at
           from tenant.personal_fields
          where ${own.text} and id = any($3::uuid[]) order by id`,
        [...own.params, chosen.map((key) => key.id)],
      );
      return rows.map((row) => ({
        place: row.id,
        row: {
          id: row.id,
          typeId: row.type_id,
          label: row.label,
          type: row.field_type,
          options: row.options,
          position: row.position,
          removedAt: isoOrNull(row.removed_at),
          createdAt: iso(row.created_at),
        },
      }));
    },
  );
}

/** The user's rows of values behind `after`, by type and record, whatever they can reach now. */
async function storedValues(
  tx: TenantReadTx,
  who: PersonalUser,
  after: readonly [typeId: string, recordId: string] | null,
  ask: Ask,
): Promise<Listed> {
  const own = ownRows('personal_values', who);
  const keys = await tx.query<{ type_id: string; record_id: string; size: number }>(
    `select type_id, record_id, octet_length(data::text) + $3::int as size
       from tenant.personal_values
      where ${own.text}
        and ($4::uuid is null or (type_id, record_id) > ($4::uuid, $5::uuid))
      order by type_id, record_id limit $6::int`,
    [...own.params, ROW_BYTES, after?.[0] ?? null, after?.[1] ?? null, ask.rows + 1],
  );
  return listed(
    ask,
    keys,
    (key) => `${key.type_id}/${key.record_id}`,
    async (chosen) => {
      const mine = ownRows('personal_values', who, 'v');
      const rows = await tx.query<{
        type_id: string;
        record_id: string;
        data: Json;
        lost_since: Date | null;
        updated_at: Date;
      }>(
        `select v.type_id, v.record_id, v.data, v.lost_since, v.updated_at
           from tenant.personal_values v
           join unnest($3::uuid[], $4::uuid[]) as k(type_id, record_id)
             on v.type_id = k.type_id and v.record_id = k.record_id
          where ${mine.text} order by v.type_id, v.record_id`,
        [...mine.params, chosen.map((key) => key.type_id), chosen.map((key) => key.record_id)],
      );
      return rows.map((row) => ({
        place: `${row.type_id}/${row.record_id}`,
        row: {
          typeId: row.type_id,
          recordId: row.record_id,
          data: row.data,
          lostSince: isoOrNull(row.lost_since),
          updatedAt: iso(row.updated_at),
        },
      }));
    },
  );
}

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PLACE = new RegExp(`^(?:fields/(${ID})|values/(?:(${ID})/(${ID}))?)$`, 'i');

/** All fields, then all values; the place is `fields/<id>` or `values/<type>/<record>`. */
async function exportFields(
  tx: TenantReadTx,
  who: PersonalUser,
  { cursor, rows, bytes }: PersonalExportPage,
): Promise<{ data: Json | null; next: string | null }> {
  const place = cursor === null ? [] : PLACE.exec(cursor);
  if (place === null) throw invalidPersonalCursor();
  const [, field, type, record] = place;
  const room = bytes - LIST_BYTES;
  const inValues = cursor !== null && field === undefined;
  const fields = inValues
    ? { rows: [], size: 0, next: null }
    : await storedFields(tx, who, field ?? null, { rows, bytes: room, first: true });
  if (fields.next !== null) {
    return { data: { fields: fields.rows, values: [] }, next: `fields/${fields.next}` };
  }
  const after = type !== undefined && record !== undefined ? ([type, record] as const) : null;
  const values = await storedValues(tx, who, after, {
    rows,
    bytes: room - fields.size,
    first: fields.rows.length === 0,
  });
  const empty = fields.rows.length === 0 && values.rows.length === 0;
  return {
    data: empty ? null : { fields: fields.rows, values: values.rows },
    next: values.next === null ? null : `values/${values.next}`,
  };
}

// ---------- the part ----------

export const fieldsPart: PersonalPartEntry = {
  key: 'fields',
  feature: 'personal.fields',
  /** Without a field whose type is gone or taken from the user: `personal.fields.list` tells of it. */
  async load(tx, who, ctx): Promise<Loaded> {
    const fields = await ownFields(tx, who);
    const readable = await readableTypes(ctx.store, fields);
    return fields
      .filter((field) => readable.has(field.typeId))
      .map(({ removedAt: _, ...field }) => field);
  },
  own: (loaded) => ({ fields: (loaded as Loaded).map(({ id, typeId }) => ({ id, typeId })) }),
  forget: forgetFields,
  sweep: (input) => sweepFields(input),
  export: exportFields,
};
