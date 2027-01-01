// `databases.*` of the staff API (docs/design/part-30.md 2.13 and 4.2, Q30.30): staff see the
// registry of tenant databases (`databases.read`) and change the settings of a row that are no
// secret (`databases.manage`). Both read and change rows of the platform database only: the
// registry, the versions the migrations wrote there and a count of the tenant rows. No tenant's
// data is read and no other database is opened, so nothing is written to a tenant's log
// (docs/ARCHITECTURE.md, "Staff access to a tenant database"); `platform.staff_audit` holds each
// update. The host's reference of a database is not returned, and the stored credentials are out
// of reach of `erp_admin`.
import type { DatabaseEntry } from '@erp/api-contract-admin';
import { authDb, holdsCredentials, type SqlRunner } from '@erp/db';
import { storableText } from '../audit.ts';
import { impl } from './base.ts';
import { conflict, refuse } from './plans.ts';

/** What `platform.databases_state_guard` raises for a database a tenant row points at. */
const IN_USE = 'DATABASE_IN_USE';
/** What `platform.databases_lost_guard` (3033) raises for a database that was lost for good in a move. */
const LOST = 'DATABASE_LOST';

/**
 * The staff bundle has no migration files, so a schema is judged against the row that has the most
 * of them (the newest of equals): the same files are `ok`, fewer `behind`, any others `changed`.
 */
const VERSIONS = `
  platform.database_versions v
  cross join (select applied, files_sha256 from platform.database_versions
               order by applied desc, migrated_at desc, database_id limit 1) r`;
const STATUS = `
  case when v.files_sha256 = r.files_sha256 then 'ok'
       when v.applied < r.applied then 'behind'
       else 'changed' end`;

type Time = string | Date;
type ListRow = {
  id: string;
  kind: DatabaseEntry['kind'];
  host: DatabaseEntry['host'];
  region: string;
  state: DatabaseEntry['state'];
  accepts_new: boolean;
  max_tenants: number;
  max_bytes: string | number;
  tenants: number;
  size_bytes: string | number | null;
  size_measured_at: Time | null;
  touched_at: Time | null;
  note: string | null;
  schema_status: 'ok' | 'behind' | 'changed' | null;
  applied: number;
  latest: string;
  migrated_at: Time;
};

const iso = (time: Time): string => new Date(time).toISOString();
const isoOrNull = (time: Time | null): string | null => (time === null ? null : iso(time));

const toEntry = (row: ListRow): DatabaseEntry => ({
  id: row.id,
  kind: row.kind,
  host: row.host,
  region: row.region,
  state: row.state,
  acceptsNew: row.accepts_new,
  maxTenants: row.max_tenants,
  maxBytes: Number(row.max_bytes),
  tenants: row.tenants,
  sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
  sizeMeasuredAt: isoOrNull(row.size_measured_at),
  touchedAt: isoOrNull(row.touched_at),
  schema:
    row.schema_status === null
      ? null
      : {
          status: row.schema_status,
          applied: row.applied,
          latest: row.latest,
          migratedAt: iso(row.migrated_at),
        },
  note: row.note,
});

export const databasesList = impl.databases.list.handler(async () => {
  const rows = await authDb('admin').query<ListRow>(
    `select d.id, d.kind, d.host, d.region, d.state, d.accepts_new, d.max_tenants, d.max_bytes,
            (select count(*)::int from platform.tenants t where t.database_id = d.id) as tenants,
            d.size_bytes, d.size_measured_at, d.touched_at, d.note,
            s.schema_status, s.applied, s.latest, s.migrated_at
       from platform.databases d
       left join (select v.database_id, v.applied, v.latest, v.migrated_at,
                         ${STATUS} as schema_status
                    from ${VERSIONS}) s on s.database_id = d.id
      order by d.id`,
  );
  return { rows: rows.map(toEntry) };
});

/** The settings staff may change, as the input and the audit row name them. */
interface Settings {
  acceptsNew: boolean;
  state: DatabaseEntry['state'];
  maxTenants: number;
  maxBytes: number;
  note: string | null;
}
const COLUMNS = {
  acceptsNew: 'accepts_new',
  state: 'state',
  maxTenants: 'max_tenants',
  maxBytes: 'max_bytes',
  note: 'note',
} as const satisfies Record<keyof Settings, string>;

/** The row's settings, with the row locked until the transaction ends; null for an unknown id. */
async function lockSettings(
  tx: SqlRunner,
  id: string,
): Promise<{ now: Settings; removing: boolean } | null> {
  const [row] = await tx.query<
    Pick<ListRow, 'accepts_new' | 'state' | 'max_tenants' | 'max_bytes' | 'note'> & {
      removing: boolean;
    }
  >(
    `select accepts_new, state, max_tenants, max_bytes, note, provider_ref ? 'removing' as removing
       from platform.databases where id = $1 for update`,
    [id],
  );
  if (!row) return null;
  return {
    now: {
      acceptsNew: row.accepts_new,
      state: row.state,
      maxTenants: row.max_tenants,
      maxBytes: Number(row.max_bytes),
      note: row.note,
    },
    removing: row.removing,
  };
}

/** Whether the schema of `id` is `ok`; a database without a version row is not. */
async function schemaIsOk(tx: SqlRunner, id: string): Promise<boolean> {
  const [row] = await tx.query<{ status: string }>(
    `select ${STATUS} as status from ${VERSIONS} where v.database_id = $1`,
    [id],
  );
  return row?.status === 'ok';
}

/**
 * Whether `id` passed the gate of `pnpm db:databases` or `pnpm db:create`, which logs in to the
 * database with every stored credential, and nothing ended that since. Staff cannot run the gate, so
 * they open only such a database. `erp_admin` reads the table and cannot write it (migration 3011).
 */
async function passedTheGate(tx: SqlRunner, id: string): Promise<boolean> {
  const rows = await tx.query('select 1 from platform.database_checks where database_id = $1', [
    id,
  ]);
  return rows.length === 1;
}

export const databasesUpdate = impl.databases.update.handler(async ({ input, errors, context }) => {
  const { id: givenId, note, ...rest } = input;
  // Text the database cannot hold is no id of a row; in a note it is replaced, as in an audit row.
  const id = storableText(givenId);
  const wanted: Partial<Settings> = {
    ...rest,
    ...(note === undefined ? {} : { note: storableText(note) }),
  };
  // Staff read the note and the audit log keeps it for ever; the commands refuse the same.
  if (holdsCredentials(wanted.note ?? '')) {
    refuse(errors, [{ path: 'note', code: 'holds_credentials' }]);
  }
  try {
    await authDb('admin').transaction(async (tx) => {
      const row = await lockSettings(tx, id);
      if (!row) return refuse(errors, [{ path: 'id', code: 'unknown_database' }]);
      const { now, removing } = row;
      const changed = (Object.keys(COLUMNS) as (keyof Settings)[]).filter(
        (key) => wanted[key] !== undefined && wanted[key] !== now[key],
      );

      // `pnpm db:create` and `pnpm db:databases` alone take a database out of `preparing` and into
      // or out of `retired`; staff may only give up a creation that broke off. A row whose removal
      // has begun can be dropped at any moment, so it does not come back into use with that mark.
      const newState = changed.includes('state') ? wanted.state : undefined;
      const opens = newState !== undefined || wanted.acceptsNew === true;
      const givesUp =
        now.state === 'preparing' && newState === 'disabled' && wanted.acceptsNew !== true;
      const notReady = now.state === 'preparing' || now.state === 'retired';
      if (opens && (removing || (notReady && !givesUp))) conflict(errors, 'DATABASE_NOT_READY');
      // Into service as `platform.databases_service_guard` counts it. Every other change only closes
      // the database and asks nothing. `pnpm db:migrate --all` leaves disabled databases out, so one
      // may lack the newest files.
      const comesIntoService =
        newState === 'active' ||
        (newState === 'draining' && now.state !== 'active') ||
        (changed.includes('acceptsNew') && wanted.acceptsNew === true);
      if (comesIntoService) {
        if (!(await schemaIsOk(tx, id))) conflict(errors, 'DATABASE_BEHIND');
        if (!(await passedTheGate(tx, id))) conflict(errors, 'DATABASE_NOT_READY');
      }

      if (changed.length > 0) {
        const sets = changed.map((key, i) => `${COLUMNS[key]} = $${i + 3}`);
        // The conditions stand in the update itself too, as in `setDatabase` of @erp/db.
        const [done] = await tx.query(
          `update platform.databases set ${sets.join(', ')}, updated_at = now()
            where id = $1 and state = $2${opens ? ` and not (provider_ref ? 'removing')` : ''}
            returning id`,
          [id, now.state, ...changed.map((key) => wanted[key])],
        );
        if (!done) conflict(errors, 'DATABASE_NOT_READY');
      }
      const only = (from: Partial<Settings>) =>
        Object.fromEntries(changed.map((key) => [key, from[key]]));
      await context.audit.record(tx, {
        target: `database:${id}`,
        detail: { before: only(now), after: only(wanted) },
      });
    });
  } catch (error) {
    const refused = (error as { message?: unknown } | null)?.message;
    if (refused === IN_USE) conflict(errors, IN_USE);
    // No command opens it again either.
    if (refused === LOST) conflict(errors, 'DATABASE_NOT_READY');
    throw error;
  }
  return { ok: true as const };
});
