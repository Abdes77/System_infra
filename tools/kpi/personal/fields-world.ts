// The workspaces of KUP7's second half, for sweep-child.ts: own fields and own values of the product
// (track TUP2) whose records, type, role or field go and come back over 35 days, and one user with
// values on as many records as anybody may have, each record of real width. The sweeps are made at
// given times (`once` of sweep-child.ts); here the workspace is made, changed and read.
import type { ConfigObject } from '../../../packages/config/src/index.ts';
import { commitVersion } from '../../../packages/config/src/server/index.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb, type TenantDb } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import { setUserRoles } from '../../../packages/permissions/src/server/index.ts';
import { insertRawRecord, recordTablesOf } from '../../../packages/records/src/testing.ts';
import { seedTenant } from '../../../packages/server/src/testing.ts';
import { rowsOf } from '../../../packages/server/test/notifications/support.ts';
import {
  addMembers,
  auditOf,
  seedUsers,
} from '../../../packages/server/test/personal/sweep-support.ts';
import { unique } from '../../../packages/server/test/request-path/support.ts';

const DAY = 86_400_000;
const actor = { userId: null, staffId: null, requestId: 'kpi-own-fields' };

/** The fields of a record in this measure. */
const FIELDS = 30;
/** Three hashes of 32 characters a field: some 4 KB of JSON a record. */
const HASHES = 3;

const TYPE = newId();
const GONE_TYPE = newId();
const ROLE = newId();
const fieldIds = Array.from({ length: FIELDS }, () => newId());

const text = (id: string, typeId: string, n: number) => ({
  id,
  kind: 'field',
  key: `x_f${n}`,
  rev: 1,
  body: { typeId, type: 'text', name: { en: `Field ${n}` }, order: n },
});
const type = (id: string, key: string) => ({
  id,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: key }, storage: 'json' },
});
const role = (typeIds: string[]) => ({
  id: ROLE,
  kind: 'role',
  key: 'x_reader',
  rev: 1,
  body: {
    name: { en: 'Reader' },
    grants: {},
    rules: Object.fromEntries(typeIds.map((id) => [id, { read: { allow: true } }])),
  },
});
const wide = [type(TYPE, 'x_wide'), ...fieldIds.map((id, n) => text(id, TYPE, n))];
const taken = [type(GONE_TYPE, 'x_taken'), text(newId(), GONE_TYPE, 0)];

const docOf = (objects: object[]) => ({
  schemaVersion: 1 as const,
  objects: objects as unknown as ConfigObject[],
});

/** What the measure hands back to name a workspace: its ids by name, and the time of its day 0. */
interface OwnWorld {
  tenantId: string;
  base: number;
  users: Record<string, string>;
  /** Records and own fields, by id. */
  names: Record<string, string>;
}

/** Statements on one tenant's rows as the owner of the tables. */
const asOwner = <T>(tenantId: string, work: (run: Run) => Promise<T>): Promise<T> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const answer = await work((sql, params) => c.query(sql, [tenantId, ...params]));
    await c.query('commit');
    return answer;
  });
type Run = (sql: string, params: unknown[]) => Promise<unknown>;

/** Records in or out of everybody's reach: a deleted one is answered nobody. */
async function setDeleted(db: TenantDb, ids: string[], deleted: boolean): Promise<void> {
  const { records } = await recordTablesOf(db);
  await asOwner(db.tenantId, (run) =>
    run(
      `update ${records} set deleted_at = case when $2::boolean then now() end
        where tenant_id = $1::uuid and id = any($3::uuid[])`,
      [deleted, ids],
    ),
  );
}

/**
 * A workspace on day 0, before its first sweep, its users in the order the sweep takes them. The
 * type `x_taken` is out of the configuration already, and two members have lost their role.
 */
async function ownMade(): Promise<OwnWorld> {
  const base = Math.floor(Date.now() / 1000) * 1000 - 35 * DAY;
  const day = (n: number) => new Date(base + n * DAY).toISOString();
  const email = `${unique('own')}@example.test`;
  const { tenantId } = await seedTenant({
    subdomain: unique('own'),
    plan: 'standard',
    users: [email],
  });
  const db = getTenantDb(tenantId);
  const both = docOf([...wide, ...taken, role([TYPE, GONE_TYPE])]);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: both,
  });
  const order = ['partly', 'type taken', 'role taken', 'role back', 'fields', 'full'];
  const members = await addMembers({ tenantId, db, member: '' }, order.length);
  const users = Object.fromEntries(order.map((name, i) => [name, members[i] as string]));
  const names: Record<string, string> = {};
  for (const [at, name] of order.entries()) {
    const userId = users[name] as string;
    if (!name.startsWith('role')) await setUserRoles(db, actor, userId, [ROLE]);
    if (name === 'full') continue;
    await seedUsers({ tenantId, db, member: '' }, [userId], {
      sweptAt: new Date(base - (20 - at) * DAY),
    });
  }
  const named = (name: string, id = newId()) => {
    names[id] = name;
    return id;
  };
  const bare = named('bare');
  /** An own field; `removed`: the day it was taken away. */
  const field = async (user: string, name: string, typeId: string, removed?: number) => {
    const id = named(name);
    await asOwner(tenantId, (run) =>
      run(
        `insert into tenant.personal_fields (tenant_id, id, user_id, type_id, label, field_type,
           position, removed_at, command_id)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'text', 0, $6::timestamptz,
           gen_random_uuid())`,
        [id, users[user], typeId, name, removed === undefined ? null : day(removed)],
      ),
    );
    return id;
  };
  /** A value of the user under the fields named, on a record of its own. */
  const value = async (user: string, name: string, under: string[], typeId = TYPE) => {
    const schema = {
      types: [{ id: typeId, key: 'any', storage: 'json' as const, fields: [], labelFieldId: null }],
    } as never;
    const { id } = await insertRawRecord(db, typeId, {}, { schema });
    named(name, id);
    await asOwner(tenantId, (run) =>
      run(
        `insert into tenant.personal_values (tenant_id, user_id, type_id, record_id, data)
         select $1::uuid, $2::uuid, $3::uuid, $4::uuid, jsonb_object_agg(f, 'mine')
           from unnest($5::text[]) f`,
        [users[user], typeId, id, under],
      ),
    );
    return id;
  };
  for (const name of ['kept', 'back', 'again', 'returned', 'lost']) {
    await value('partly', name, [bare]);
  }
  const onTaken = await field('type taken', 'on the type taken', GONE_TYPE);
  await value('type taken', 'gone with its type', [onTaken], GONE_TYPE);
  await value('type taken', 'beside it', [bare]);
  for (const user of ['role taken', 'role back']) {
    for (const n of [1, 2]) await value(user, `${user} ${n}`, [bare]);
  }
  const live = await field('fields', 'live', TYPE);
  const old = await field('fields', 'removed for 40 days', TYPE, -5);
  const young = await field('fields', 'removed for 10 days', TYPE, 25);
  await value('fields', 'old and live', [old, live]);
  await value('fields', 'old alone', [old]);
  await value('fields', 'young alone', [young]);
  await commitVersion(db, actor, {
    source: 'upgrade',
    expectedVersion: 1,
    pins: [],
    doc: docOf([...wide, role([TYPE])]),
  });
  const world = { tenantId, base, users, names };
  await ownReach({ ...world, lost: ['back', 'again', 'returned', 'lost'] });
  return world;
}
const own = async ({ count }: { count: number }): Promise<OwnWorld[]> => {
  const made: OwnWorld[] = [];
  for (let i = 0; i < count; i += 1) made.push(await ownMade());
  return made;
};

/** Takes the records `lost` out of reach, puts `back` into it, and gives the role back to `role`. */
async function ownReach(
  input: OwnWorld & { lost?: string[]; back?: string[]; role?: string },
): Promise<void> {
  const { tenantId, users, names, lost = [], back = [] } = input;
  const db = getTenantDb(tenantId);
  const idsOf = (wanted: string[]) =>
    Object.keys(names).filter((id) => wanted.includes(names[id] as string));
  await setDeleted(db, idsOf(lost), true);
  await setDeleted(db, idsOf(back), false);
  if (input.role) await setUserRoles(db, actor, users[input.role] as string, [ROLE]);
}

/**
 * Gives the user `full` values on `records` records of real width, a tenth of them out of reach for
 * 40 days on day 35; what the database says of the width of a record.
 */
async function ownFull({ tenantId, base, users, records }: OwnWorld & { records: number }) {
  const db = getTenantDb(tenantId);
  const tables = await recordTablesOf(db);
  const userId = users.full as string;
  await seedUsers({ tenantId, db, member: '' }, [userId], { sweptAt: new Date(base) });
  const lostSince = new Date(base - 5 * DAY).toISOString();
  await asOwner(tenantId, async (run) => {
    const hashes = Array.from({ length: HASHES }, (_, i) => `md5(n || f || '${i}')`).join(' || ');
    await run(
      `insert into ${tables.records} (tenant_id, id, type_id, version, deleted_at, data)
       select $1::uuid, gen_random_uuid(), $2::uuid, 1, case when n % 10 = 0 then now() end, wide.data
         from generate_series(1, $3::int) n,
              lateral (select jsonb_object_agg(f, ${hashes}) as data
                         from unnest($4::text[]) f) wide`,
      [TYPE, records, fieldIds],
    );
    await run(
      `insert into tenant.personal_values
         (tenant_id, user_id, type_id, record_id, data, lost_since)
       select r.tenant_id, $2::uuid, r.type_id, r.id, jsonb_build_object(gen_random_uuid(), 'mine'),
              case when r.deleted_at is not null then $5::timestamptz end
         from ${tables.records} r
        where r.tenant_id = $1::uuid and r.type_id = $3::uuid and r.data ? $4`,
      [userId, TYPE, fieldIds[0], lostSince],
    );
  });
  // As the server's own upkeep does after so many new rows.
  await withConn('migrator', 'tenant', async (c) => {
    await c.query(`analyze ${tables.records}`);
    await c.query('analyze tenant.personal_values');
  });
  const [width] = await rowsOf<{ rows: string; stored: string; json: string }>(
    tenantId,
    `select count(*) as rows, avg(pg_column_size(r.*)) as stored,
            avg(octet_length(r.data::text)) as json
       from ${tables.records} r where r.tenant_id = $1::uuid and r.data ? $2`,
    [tenantId, fieldIds[0]],
  );
  return {
    records: Number(width?.rows),
    stored: Number(width?.stored),
    json: Number(width?.json),
  };
}

/** What the database holds of the user `full`: the values in reach and those out of it. */
async function ownFullState({ tenantId, users }: OwnWorld) {
  const { records } = await recordTablesOf(getTenantDb(tenantId));
  const [row] = await rowsOf<{ kept: string; lost: string }>(
    tenantId,
    `select count(*) filter (where r.deleted_at is null) as kept,
            count(*) filter (where r.deleted_at is not null) as lost
       from tenant.personal_values v
       join ${records} r
         on r.tenant_id = v.tenant_id and r.type_id = v.type_id and r.id = v.record_id
      where v.tenant_id = $1::uuid and v.user_id = $2::uuid`,
    [tenantId, users.full],
  );
  return { kept: Number(row?.kept), lost: Number(row?.lost) };
}

/**
 * What the database holds of every user but `full`, by name: each value with the fields in it and
 * the day it was noted, the fields, the mark; and how many changes the sweeps of it made.
 */
async function ownState({ tenantId, base, users, names }: OwnWorld) {
  const values = await rowsOf<{ user_id: string; record_id: string; under: string[]; at: Date }>(
    tenantId,
    `select user_id, record_id, lost_since as at,
            array(select jsonb_object_keys(data)) as under
       from tenant.personal_values where tenant_id = $1::uuid and user_id <> $2::uuid`,
    [tenantId, users.full],
  );
  const fields = await rowsOf<{ user_id: string; label: string }>(
    tenantId,
    'select user_id, label from tenant.personal_fields where tenant_id = $1::uuid order by label',
    [tenantId],
  );
  const marks = await rowsOf<{ user_id: string; has_fields: boolean }>(
    tenantId,
    'select user_id, has_fields from tenant.personal_users where tenant_id = $1::uuid',
    [tenantId],
  );
  const nameOf = (id: string) => names[id] ?? 'nobody known';
  const state = Object.entries(users)
    .filter(([name]) => name !== 'full')
    .map(([name, id]) => {
      const mine = values.filter((row) => row.user_id === id);
      const shown = mine.map((row) => {
        const since = row.at === null ? '' : `, lost on day ${(row.at.getTime() - base) / DAY}`;
        return `${nameOf(row.record_id)}: ${row.under.map(nameOf).sort().join(' and ')}${since}`;
      });
      return [
        name,
        {
          values: shown.sort(),
          fields: fields.filter((row) => row.user_id === id).map((row) => row.label),
          mark: marks.find((row) => row.user_id === id)?.has_fields ?? null,
        },
      ];
    });
  const commits = (await auditOf({ tenantId, db: getTenantDb(tenantId), member: '' })).length;
  return { state: Object.fromEntries(state), commits };
}

export const ownCommands = { own, ownReach, ownFull, ownFullState, ownState };
