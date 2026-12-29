// What of the tenant's access a restore changes, and what the staff member confirmed of it
// (docs/DECISIONS.md KR3-26, F12-1). One rule for everything that may give a right back: only what
// the preview showed comes back. A right can come back in four ways, each a list of the report:
// - `tenantRolesChanged`: users whose rows of `user_roles`, `user_group_members` or
//   `user_org_units` differ;
// - `roleDefinitionsChanged`: roles that come back otherwise, with what is bound to each (roles.ts);
// - `orgUnitsChanged`: org units that come back under another unit than now, or come back at all
//   (whoever holds a unit "and below" sees them again);
// - `configAccessChanged`: pages, menu items, views and data sources that come back open to other
//   roles, data sources that read something else, and fields whose link or formula changes what a
//   rule through them reaches.
// `review` names each change with a print of how it is NOW (`user:<id>:<print>`). The snapshot
// never changes, so the same entry in two reports means that exactly the same comes back; a role
// cut down once more after the preview has another print. The real run makes the list again when it
// has counted and once more in its swap, under the lock that holds every write of the tenant, and
// goes on only when the preview listed each entry (`unconfirmed`).
// The snapshot is read once, before the lock (`reviewPoint`). Ids, counts and prints only.
import { createHash } from 'node:crypto';
import {
  type EffectiveConfig,
  expandedRoleDef,
  type LiveObject,
  roleAppUnits,
  toSchemaView,
} from '@erp/config';
import { authDb, type Json, type JsonObject, type Row, type TenantDb } from '@erp/db';
import type { SchemaView } from '@erp/records/model';
import { boundIds, changedRoles, publishedObjects } from './roles.ts';

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

/** The tables whose rows name a user's access in the tenant. */
export const ACCESS_TABLES: readonly string[] = [
  'user_roles',
  'user_group_members',
  'user_org_units',
];

const md5 = (text: string): string => createHash('md5').update(text, 'utf8').digest('hex');

/** JSON with the members of every object in order, so equal values give equal text. */
function ordered(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(ordered).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${ordered(v)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const reading = <T>(db: TenantDb, fn: (q: Query) => Promise<T>): Promise<T> =>
  db.read((tx) => fn((text, params) => tx.query(text, params ?? [])));

/** The column names of `tenant.<table>`, or null when the table is not there. */
async function columnsOf(q: Query, table: string): Promise<string[] | null> {
  const rows = await q(
    `select a.attname::text as name
       from pg_catalog.pg_attribute a
      where a.attrelid = to_regclass(format('tenant.%I', $1::text))
        and a.attnum > 0 and not a.attisdropped
      order by a.attnum`,
    [table],
  );
  return rows.length === 0 ? null : rows.map((r) => String(r.name));
}

/** Per user, one hash of the user's rows of `table`, the columns in `leaveOut` left out. */
async function userPrints(
  q: Query,
  table: string,
  tenantId: string,
  leaveOut: readonly string[],
): Promise<Map<string, string>> {
  const rows = await q(
    `select s.user_id, md5(string_agg(s.r, '|' order by s.r collate "C")) as h
       from (select t.user_id::text as user_id, (to_jsonb(t) - $2::text[])::text as r
               from tenant.${table} t where t.tenant_id = $1::uuid) s
      group by s.user_id`,
    [tenantId, [...leaveOut]],
  );
  return new Map(rows.map((r) => [String(r.user_id), String(r.h)]));
}

/** Per org unit, one hash of the units above it; empty when the table is not there. */
async function unitPrints(q: Query, tenantId: string): Promise<Map<string, string>> {
  if ((await columnsOf(q, 'org_unit_closure')) === null) return new Map();
  const rows = await q(
    `select c.descendant_id::text as id,
            md5(string_agg(c.ancestor_id::text, '|' order by c.ancestor_id)) as h
       from tenant.org_unit_closure c where c.tenant_id = $1::uuid
      group by c.descendant_id`,
    [tenantId],
  );
  return new Map(rows.map((r) => [String(r.id), String(r.h)]));
}

/** The restore point's side of the review, read once. */
export interface ReviewPoint {
  users: Map<string, { columns: string[] | null; prints: Map<string, string> }>;
  units: Map<string, string>;
  config: EffectiveConfig | null;
}

export async function reviewPoint(snapshot: TenantDb): Promise<ReviewPoint> {
  const rows = await reading(snapshot, async (q) => {
    const users: ReviewPoint['users'] = new Map();
    for (const table of ACCESS_TABLES) {
      const columns = await columnsOf(q, table);
      const prints =
        columns === null
          ? new Map<string, string>()
          : await userPrints(q, table, snapshot.tenantId, []);
      users.set(table, { columns, prints });
    }
    return { users, units: await unitPrints(q, snapshot.tenantId) };
  });
  return { ...rows, config: await publishedObjects(snapshot) };
}

/** What of a configuration object decides who may see or reach something; null: nothing. */
function accessUnit(object: LiveObject): unknown {
  const body = object.body as unknown as Record<string, unknown>;
  const roles = Array.isArray(body.roles) ? [...body.roles].sort() : null;
  switch (object.kind) {
    case 'page':
      return { roles, feature: body.feature ?? null, ...roleAppUnits('page', body) };
    case 'nav_item':
    case 'view':
      return { roles };
    case 'data_source': {
      // Its columns and its query are what it lets out; its name and cache are not.
      const { name: _name, cacheSeconds: _cache, ...rest } = body;
      return { ...rest, roles };
    }
    case 'field': {
      const target = body.targetTypeId ?? null;
      const computed = body.computed ?? null;
      return target === null && computed === null ? null : { target, computed };
    }
    default:
      return null;
  }
}

/** Per object with a say in access: its kind and a print of that part. */
function accessUnits(side: EffectiveConfig): Map<string, { kind: string; print: string }> {
  const out = new Map<string, { kind: string; print: string }>();
  for (const object of side.objects) {
    const unit = accessUnit(object);
    if (unit !== null) out.set(object.id, { kind: object.kind, print: md5(ordered(unit)) });
  }
  return out;
}

/** The report's part a review fills. */
export interface AccessReview {
  tenantRolesChanged: string[];
  roleDefinitionsChanged: JsonObject[];
  orgUnitsChanged: string[];
  configAccessChanged: { kind: string; id: string }[];
  /** One entry per change, with a print of how it is now. */
  review: string[];
}

/** How a thing that is not there now is named in an entry. */
const GONE = 'gone';

/** What of the access rows and the configuration changes when `point` comes back over `live`. */
export async function accessReview(live: TenantDb, point: ReviewPoint): Promise<AccessReview> {
  const review: string[] = [];
  const tenantId = live.tenantId;

  const now = await reading(live, async (q) => {
    const users = new Map<string, Map<string, string>>();
    for (const table of ACCESS_TABLES) {
      const columns = await columnsOf(q, table);
      // Columns added since the restore point are left out: the snapshot's rows lack them.
      const known = new Set(point.users.get(table)?.columns ?? columns ?? []);
      users.set(
        table,
        columns === null
          ? new Map()
          : await userPrints(
              q,
              table,
              tenantId,
              columns.filter((c) => !known.has(c)),
            ),
      );
    }
    return { users, units: await unitPrints(q, tenantId) };
  });

  const changedUsers = new Set<string>();
  for (const table of ACCESS_TABLES) {
    const was = point.users.get(table)?.prints ?? new Map<string, string>();
    const is = now.users.get(table) ?? new Map<string, string>();
    for (const [user, print] of is) if (was.get(user) !== print) changedUsers.add(user);
    for (const user of was.keys()) if (!is.has(user)) changedUsers.add(user);
  }
  const tenantRolesChanged = [...changedUsers].sort();
  for (const user of tenantRolesChanged) {
    const rows = ACCESS_TABLES.map((table) => now.users.get(table)?.get(user) ?? GONE);
    review.push(`user:${user}:${md5(rows.join('|'))}`);
  }

  // A unit only live goes away and gives nothing back.
  const orgUnitsChanged = [...point.units]
    .filter(([id, print]) => now.units.get(id) !== print)
    .map(([id]) => id)
    .sort();
  for (const id of orgUnitsChanged) review.push(`unit:${id}:${now.units.get(id) ?? GONE}`);

  const config = await publishedObjects(live);
  const roleDefinitionsChanged = await changedRoles(live, config, point.config);
  let schema: SchemaView | undefined;
  const schemaOf = (side: EffectiveConfig) => () => {
    schema ??= toSchemaView(side);
    return schema;
  };
  const bound = await boundIds(
    live,
    roleDefinitionsChanged.map((role) => String(role.roleId)),
  );
  for (const role of roleDefinitionsChanged) {
    const id = String(role.roleId);
    const def = config === null ? undefined : expandedRoleDef(config, id, schemaOf(config));
    // What is bound to the role is part of what comes back: one more key gets the rights too.
    review.push(`role:${id}:${md5(ordered([def ?? GONE, role, bound.get(id) ?? '']))}`);
  }

  const configAccessChanged: { kind: string; id: string }[] = [];
  const isUnits = config === null ? new Map() : accessUnits(config);
  for (const [id, was] of point.config === null ? new Map() : accessUnits(point.config)) {
    const is = isUnits.get(id);
    if (is?.print === was.print) continue;
    // A field taken away since comes back with its data under the rules of the roles above.
    if (was.kind === 'field' && is === undefined) continue;
    configAccessChanged.push({ kind: was.kind, id });
    review.push(`${was.kind}:${id}:${is?.print ?? GONE}`);
  }
  configAccessChanged.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    tenantRolesChanged,
    roleDefinitionsChanged,
    orgUnitsChanged,
    configAccessChanged,
    review: review.sort(),
  };
}

const texts = (value: Json | undefined): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/**
 * What of a report's `access` somebody must confirm before a real run. A report made before
 * `review` existed names its users and roles without a print, which no later list repeats: a run
 * started from it is refused as soon as anything comes back.
 */
export function accessToReview(access: JsonObject): string[] {
  if (Array.isArray(access.review)) return texts(access.review);
  const roles = Array.isArray(access.roleDefinitionsChanged) ? access.roleDefinitionsChanged : [];
  return [
    ...texts(access.tenantRolesChanged).map((id) => `user:${id.toLowerCase()}`),
    ...roles.flatMap((entry) => {
      const id = (entry as { roleId?: unknown } | null)?.roleId;
      return typeof id === 'string' ? [`role:${id.toLowerCase()}`] : [];
    }),
  ];
}

/** What the person who started a real run had been shown and confirmed. */
export interface ConfirmedAccess {
  /** The entries of `review`; empty when the start did not confirm them. */
  review: ReadonlySet<string>;
  /** The memberships and roles the preview named as given back (`givenBack`). */
  giveBack: ReadonlySet<string>;
  /** The preview's part `deleted` (deleted.ts) and when it was asked for: `{ deleted, askedAt }`. */
  preview: JsonObject;
}

export async function confirmedAccess(run: {
  tenantId: string;
  previewId: string | null;
  options: JsonObject;
}): Promise<ConfirmedAccess> {
  let access: JsonObject = {};
  let preview: JsonObject = {};
  if (run.previewId !== null) {
    const [row] = await authDb('admin').query(
      `select report -> 'access' as access, report -> 'deleted' as deleted,
              created_at::text as asked_at from platform.tenant_restore_runs
        where id = $1::uuid and tenant_id = $2::uuid and dry_run`,
      [run.previewId, run.tenantId],
    );
    const value = (given: unknown): JsonObject => {
      const read = typeof given === 'string' ? JSON.parse(given) : given;
      return typeof read === 'object' && read !== null && !Array.isArray(read) ? read : {};
    };
    access = value(row?.access);
    preview = { deleted: value(row?.deleted) };
    if (row) preview.askedAt = String(row.asked_at);
  }
  return {
    review: new Set(run.options.confirmAccessChanges === true ? accessToReview(access) : []),
    giveBack: new Set(run.options.restoreRemovedAccess === true ? texts(access.giveBack) : []),
    preview,
  };
}

/** The entries of `now` that were not confirmed. */
export const unconfirmed = (now: readonly string[], confirmed: ReadonlySet<string>): string[] =>
  now.filter((entry) => !confirmed.has(entry));
