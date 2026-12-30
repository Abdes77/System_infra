// What staff see of the automations (TSI1S10, autobuild/archive/TSI1/steps/TSI1-contract.md section F), read as
// the admin role from the platform tables alone. `defs` is what this build knows: an automation
// may be in the code and not in the table (the tick has not run), or the other way round (another
// build brought it). The names of staff members are filled in here and nowhere else, because every
// one of these reads needs `automations.read`; the answers of the writes carry ids only. Null
// means that there is no such thing.
import type {
  AutomationDetail,
  AutomationEvent,
  AutomationPartValue,
  AutomationSummary,
  AutomationSwitch,
  AutomationVersion,
  AutomationVersionHead,
} from '@erp/api-contract-admin';
import { type AutomationDef, type Content, differences } from '@erp/automations';
import { authDb, type SqlRunner } from '@erp/db';
import { contentSha256 } from '@erp/server';
import { staffNames } from '../auth/names.ts';
import type { StoredSwitch } from './store.ts';

type Defs = readonly AutomationDef[];
type Names = ReadonlyMap<string, string>;
/** For the answers of the writes. */
const NO_NAMES: Names = new Map();

const iso = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const nameOf = (names: Names, id: string | null): string | null =>
  id === null ? null : (names.get(id) ?? null);
const namesOf = (ids: readonly (string | null | undefined)[]): Promise<Names> =>
  staffNames(ids.filter((id) => typeof id === 'string'));

// ---------- versions ----------

type Head = Omit<AutomationVersionHead, 'createdByName'>;
/** The members of a `Head` from the row `v` of `automation_versions`, as one JSON value. */
const headOf = (v: string) =>
  `case when ${v}.number is not null then jsonb_build_object(
     'number', ${v}.number, 'origin', ${v}.origin, 'state', ${v}.state, 'setAside', ${v}.set_aside,
     'parent', ${v}.parent, 'format', ${v}.format, 'sha256', ${v}.sha256,
     'createdBy', ${v}.created_by::text, 'createdAt', ${iso(`${v}.created_at`)}) end`;
const named = (head: Head, names: Names): AutomationVersionHead => ({
  ...head,
  createdByName: nameOf(names, head.createdBy),
});

/** One version without its content and without the name of who wrote it. */
export async function readHead(
  conn: SqlRunner,
  key: string,
  number: number,
): Promise<AutomationVersionHead | null> {
  const [row] = await conn.query<{ head: Head }>(
    `select ${headOf('v')} as head from platform.automation_versions v
      where v.key = $1 and v.number = $2::int`,
    [key, number],
  );
  return row ? named(row.head, NO_NAMES) : null;
}

type WithContent = { head: Head; content: Content };
/** The version `number`, or the newest one. */
async function readVersion(key: string, number: number | null): Promise<WithContent | null> {
  const [row] = await authDb('admin').query<WithContent>(
    `select ${headOf('v')} as head, v.content from platform.automation_versions v
      where v.key = $1 and ($2::int is null or v.number = $2::int)
      order by v.number desc limit 1`,
    [key, number],
  );
  return row ?? null;
}

/** Up to `limit` versions below number `below`, newest first, and whether there are more. */
export async function readVersions(
  key: string,
  { below, limit }: { below: number | null; limit: number },
): Promise<{ items: AutomationVersionHead[]; more: boolean }> {
  const rows = await authDb('admin').query<{ head: Head }>(
    `select ${headOf('v')} as head from platform.automation_versions v
      where v.key = $1 and ($2::int is null or v.number < $2::int)
      order by v.number desc limit $3::int`,
    [key, below, limit + 1],
  );
  const page = rows.slice(0, limit).map((r) => r.head);
  const names = await namesOf(page.map((h) => h.createdBy));
  return { items: page.map((h) => named(h, names)), more: rows.length > limit };
}

// ---------- switches ----------

type SwitchRow = StoredSwitch & { scope: string; key: string };
const SWITCH_COLUMNS = `scope, key, "freeze", base, rev, set_by::text as "setBy", ${iso('at')} as at`;

/** A switch as the API answers it; `row` undefined: nothing is stored, so it is off. */
export function switchOf(row: StoredSwitch | undefined, names: Names = NO_NAMES): AutomationSwitch {
  if (!row) return { freeze: false, base: false, rev: 0, setBy: null, setByName: null, at: null };
  const { freeze, base, rev, setBy, at } = row;
  return { freeze, base, rev, setBy, setByName: nameOf(names, setBy), at };
}

/** Every key of this build and of the table, in order. */
async function allKeys(defs: Defs): Promise<string[]> {
  const rows = await authDb('admin').query<{ key: string }>('select key from platform.automations');
  return [...new Set([...defs.map((d) => d.key), ...rows.map((r) => r.key)])].sort();
}

/** The switches of one active tenant: for everything (key '') and for each automation. */
export async function readTenantSwitches(
  defs: Defs,
  tenantId: string,
): Promise<{
  tenant: { id: string; name: string };
  items: (AutomationSwitch & { key: string })[];
} | null> {
  const db = authDb('admin');
  const [tenant] = await db.query<{ id: string; name: string }>(
    `select id::text as id, name from platform.tenants where id = $1::uuid and status = 'active'`,
    [tenantId],
  );
  if (!tenant) return null;
  const [keys, rows] = await Promise.all([
    allKeys(defs),
    db.query<SwitchRow>(
      `select ${SWITCH_COLUMNS} from platform.automation_switches
        where tenant_id = $1::uuid and scope = 'tenant'`,
      [tenantId],
    ),
  ]);
  const names = await namesOf(rows.map((r) => r.setBy));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return {
    tenant: { id: tenant.id, name: tenant.name },
    items: ['', ...keys].map((key) => ({ key, ...switchOf(byKey.get(key), names) })),
  };
}

// ---------- automations ----------

type SummaryRow = {
  key: string;
  registered: boolean;
  rev: number | null;
  replacedAt: string | null;
  inUse: Head | null;
  previous: Head | null;
  lastEvent: { event: string; number: number | null; at: string; staffId: string | null } | null;
};

async function readSummaries(
  defs: Defs,
  keys: readonly string[],
): Promise<{ all: AutomationSwitch; items: AutomationSummary[] }> {
  const db = authDb('admin');
  const [rows, switches] = await Promise.all([
    db.query<SummaryRow>(
      `select k.key, a.key is not null as registered, a.rev, ${iso('a.replaced_at')} as "replacedAt",
              ${headOf('u')} as "inUse", ${headOf('p')} as previous, e.last as "lastEvent"
         from unnest($1::text[]) with ordinality k (key, place)
         left join platform.automations a on a.key = k.key
         left join platform.automation_versions u on u.key = a.key and u.number = a.in_use
         left join platform.automation_versions p on p.key = a.key and p.number = a.previous
         left join lateral (
           select jsonb_build_object('event', event, 'number', number, 'at', ${iso('at')},
                                     'staffId', staff_id::text) as last
             from platform.automation_events
            where key = k.key order by at desc, id desc limit 1
         ) e on true
        order by k.place`,
      [keys],
    ),
    db.query<SwitchRow>(
      `select ${SWITCH_COLUMNS} from platform.automation_switches
        where scope = 'all' or (scope = 'automation' and key = any($1::text[]))`,
      [keys],
    ),
  ]);
  const names = await namesOf([
    ...rows.flatMap((r) => [r.inUse?.createdBy, r.previous?.createdBy, r.lastEvent?.staffId]),
    ...switches.map((s) => s.setBy),
  ]);
  const byKey = new Map(switches.map((s) => [s.key, s]));
  const all = switchOf(byKey.get(''), names);
  const items = rows.map((r): AutomationSummary => {
    const def = defs.find((d) => d.key === r.key);
    const own = switchOf(byKey.get(r.key), names);
    return {
      key: r.key,
      inCode: def !== undefined,
      registered: r.registered,
      inUse: r.inUse && named(r.inUse, names),
      previous: r.previous && named(r.previous, names),
      isBase:
        def !== undefined &&
        r.inUse?.format === def.format &&
        r.inUse.sha256 === contentSha256(def.base),
      freeze: all.freeze || own.freeze,
      base: all.base || own.base,
      switch: own,
      replacedAt: r.replacedAt,
      rev: r.rev ?? 0,
      lastEvent: r.lastEvent && {
        event: r.lastEvent.event,
        number: r.lastEvent.number,
        at: r.lastEvent.at,
        staffName: nameOf(names, r.lastEvent.staffId),
      },
    };
  });
  return { all, items };
}

export const readAll = async (defs: Defs) => readSummaries(defs, await allKeys(defs));

/** Whether this build or the table has the automation. */
export async function isKnown(defs: Defs, key: string): Promise<boolean> {
  if (defs.some((d) => d.key === key)) return true;
  const rows = await authDb('admin').query('select 1 from platform.automations where key = $1', [
    key,
  ]);
  return rows.length > 0;
}

/** One automation with the version `number`, else the one in use, else the newest. */
export async function readOne(
  defs: Defs,
  key: string,
  number: number | undefined,
): Promise<AutomationDetail | null> {
  if (!(await isKnown(defs, key))) return null;
  const [summary] = (await readSummaries(defs, [key])).items;
  if (summary === undefined) return null;
  const [found, [switched]] = await Promise.all([
    readVersion(key, number ?? summary.inUse?.number ?? null),
    authDb('admin').query<{ n: number }>(
      `select count(distinct tenant_id)::int as n from platform.automation_switches
        where scope = 'tenant' and key in ('', $1) and ("freeze" or base)`,
      [key],
    ),
  ]);
  if (found === null && number !== undefined) return null;
  const def = defs.find((d) => d.key === key);
  const names = await namesOf([found?.head.createdBy]);
  return {
    ...summary,
    unit: def?.unit ?? null,
    parts: def?.parts ?? [],
    limits: def?.limits ?? [],
    figures: def?.figures ?? [],
    acts: def?.acts ?? [],
    version: found && {
      ...named(found.head, names),
      content: found.content as AutomationVersion['content'],
    },
    tenantsSwitched: switched?.n ?? 0,
  };
}

export interface VersionDifferences {
  number: number;
  against: number;
  comparable: boolean;
  changes: { part: string; before: AutomationPartValue; after: AutomationPartValue }[];
}

/** What version `number` changes against `against`, by default the one in use. */
export async function readDifferences(
  defs: Defs,
  key: string,
  number: number,
  against: number | undefined,
): Promise<VersionDifferences | null> {
  const [row] = await authDb('admin').query<{ in_use: number | null }>(
    'select in_use from platform.automations where key = $1',
    [key],
  );
  const other = against ?? row?.in_use ?? null;
  if (!row || other === null) return null;
  const [after, before] = await Promise.all([readVersion(key, number), readVersion(key, other)]);
  if (after === null || before === null) return null;
  const answer = { number, against: other };
  // The same format means the same parts; when it does not, that is no reason to fail.
  const partsOf = (v: WithContent) => Object.keys(v.content).sort().join(' ');
  if (after.head.format !== before.head.format || partsOf(after) !== partsOf(before)) {
    return { ...answer, comparable: false, changes: [] };
  }
  // In the order of the parts of this build; the database does not keep the order they had.
  const parts = defs.find((d) => d.key === key)?.parts.map((p) => p.key) ?? [];
  const changes = differences(before.content, after.content).sort(
    (a, b) => parts.indexOf(a.part) - parts.indexOf(b.part),
  );
  return { ...answer, comparable: true, changes };
}

// ---------- events ----------

type EventRow = Omit<AutomationEvent, 'staffName'> & { sortKey: string };

/** Up to `limit` events after the cursor, newest first; `next` the cursor of the last one. */
export async function readEvents(o: {
  key: string | null;
  number: number | null;
  after: { c: string; i: string } | null;
  limit: number;
}): Promise<{ items: AutomationEvent[]; next: { c: string; i: string } | null }> {
  const where = ['true'];
  const params: unknown[] = [o.limit + 1];
  if (o.key !== null) where.push(`key = $${params.push(o.key)}`);
  if (o.number !== null) where.push(`number = $${params.push(o.number)}::int`);
  if (o.after !== null) {
    const [c, i] = [params.push(o.after.c), params.push(o.after.i)];
    where.push(`(at, id) < ($${c}::timestamptz, $${i}::uuid)`);
  }
  const rows = await authDb('admin').query<EventRow>(
    `select id::text as id, key, number, (detail ->> 'from')::int as "from", event, code,
            detail ->> 'reason' as reason, detail ->> 'scope' as scope, staff_id::text as "staffId",
            ${iso('at')} as at,
            to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "sortKey"
       from platform.automation_events e
      where ${where.join(' and ')}
      order by e.at desc, e.id desc limit $1::int`,
    params,
  );
  const page = rows.slice(0, o.limit);
  const last = page.at(-1);
  const names = await namesOf(page.map((e) => e.staffId));
  return {
    items: page.map(({ sortKey: _, ...e }) => ({ ...e, staffName: nameOf(names, e.staffId) })),
    next: rows.length > o.limit && last ? { c: last.sortKey, i: last.id } : null,
  };
}
